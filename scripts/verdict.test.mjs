import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {VERDICT_TYPE} from './record-rules.mjs';
import {buildVerdict, isSigned, verdictOf} from './verdict.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'verdict.mjs');
const recorded = join(here, '..', 'results', 'dpp-core', '0.25.0', 'vc-jose-cose');
const RUN = 'https://github.com/odal-node/dpp-interop/actions/runs/1';

const jest = (...rows) => Buffer.from(JSON.stringify({testResults: [{assertionResults: rows.map(([status, fullName]) => ({status, fullName}))}]}));
const did = (report, over = {}) =>
  buildVerdict({project: 'dpp-core', version: '0.26.0', sourceCommit: 'a'.repeat(40), suite: 'did', suiteCommit: 'b'.repeat(40), runUrl: RUN, report, ...over});
// What `gh attestation verify --format json` returns for these predicates.
const answer = (...predicates) => predicates.map((predicate) => ({verificationResult: {statement: {predicateType: VERDICT_TYPE, predicate}}}));

test('a verdict names the suite, the release, each row that passed and the report', () => {
  const report = jest(['passed', 'one'], ['pending', 'two'], ['passed', 'three']);
  assert.deepEqual(did(report), {
    result: 'PASSED',
    configuration: [
      {name: 'did', uri: 'https://github.com/w3c/did-test-suite', digest: {gitCommit: 'b'.repeat(40)}},
      {name: 'dpp-core 0.26.0', uri: 'https://github.com/odal-node/dpp-core', digest: {gitCommit: 'a'.repeat(40)}},
    ],
    url: RUN,
    passedTests: ['one', 'three'],
    warnedTests: [],
    failedTests: [],
    odalNodeReport: {
      name: 'report.json',
      digest: {sha256: createHash('sha256').update(report).digest('hex')},
      rows: {ran: 2, passed: 2, failed: 0, skipped: 1},
    },
  });
});

test('no verdict is made of a run with a failed row, with no row, or with a row that has no name', () => {
  assert.throws(() => did(jest(['passed', 'one'], ['failed', 'two'])), /1 row\(s\) failed/);
  assert.throws(() => did(jest(['pending', 'one'])), /no row ran/);
  assert.throws(() => did(jest(['passed', undefined])), /has no fullName/);
  assert.throws(() => did(jest(['passed', 'one']), {suite: 'other'}), /not a suite run here/);
});

// The recorded result is a real mocha report, so this is also the check that its rows
// carry the names a verdict lists.
test('the recorded VC-JOSE-COSE report makes a verdict with as many names as rows', () => {
  const result = JSON.parse(readFileSync(join(recorded, 'result.json'), 'utf8'));
  const verdict = verdictOf(result, readFileSync(join(recorded, 'report.json')));
  assert.equal(verdict.passedTests.length, result.rows.passed);
  assert.deepEqual(verdict.odalNodeReport.rows, result.rows);
  assert.equal(verdict.configuration[0].digest.gitCommit, result.suite.commit);
  assert.equal(verdict.url, result.run.url);
});

test('a verdict is signed when one of the signed ones is the same, whatever the order of members', () => {
  const verdict = did(jest(['passed', 'one']));
  const reordered = Object.fromEntries(Object.entries(verdict).reverse());
  assert.equal(isSigned(answer({...verdict, url: `${RUN}2`}, reordered), verdict), true);
  assert.equal(isSigned(answer({...verdict, url: `${RUN}2`}), verdict), false);
  assert.equal(isSigned([], verdict), false);
  assert.throws(() => isSigned({}, verdict), /no list of attestations/);
});

test('the command writes the verdict of a run, and accepts only the signed one of a result', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verdict-'));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});
  const result = JSON.parse(readFileSync(join(recorded, 'result.json'), 'utf8'));
  const out = join(dir, 'verdict.json');
  const wrote = run('--out', out, '--suite', 'vc-jose-cose', '--project', result.project, '--version', result.version,
    '--source-commit', result.source.commit, '--suite-commit', result.suite.commit, '--run-url', result.run.url, '--report', join(recorded, 'report.json'));
  assert.equal(wrote.status, 0, wrote.stderr);

  // What is signed is what was written, and the result makes the same one again.
  const signed = join(dir, 'signed.json');
  writeFileSync(signed, JSON.stringify(answer(JSON.parse(readFileSync(out, 'utf8')))));
  const same = run('--signed', signed, '--result', join(recorded, 'result.json'));
  assert.equal(same.status, 0, same.stderr);

  // One byte more in the report beside the result, and it is no longer the signed one.
  writeFileSync(join(dir, 'result.json'), JSON.stringify(result));
  writeFileSync(join(dir, 'report.json'), `${readFileSync(join(recorded, 'report.json'), 'utf8')}\n`);
  const edited = run('--signed', signed, '--result', join(dir, 'result.json'));
  assert.equal(edited.status, 1);
  assert.match(edited.stderr, /none of the signed verdicts is the one of/);

  assert.equal(run('--signed', signed).status, 2);
  assert.equal(run('--out', out, '--signed', signed).status, 2);
});

test("a judge's verdict names its rules and each program by their sha256, and counts the planted mistakes", () => {
  const report = {
    startedAt: '2026-12-27T17:53:32Z',
    rules: {name: 'The model', publisher: 'P', version: '1.0.0', sha256: 'a'.repeat(64)},
    programs: [{name: 'one', version: '1.2', sha256: 'b'.repeat(64)}, {name: 'two', version: '3', sha256: 'c'.repeat(64)}],
    rows: [{name: 'one: evb.pub', status: 'passed'}],
    planted: [{name: 'one: m', caught: true}, {name: 'two: n', caught: false}],
  };
  const verdict = buildVerdict({
    project: 'dpp-core', version: '0.26.0', sourceCommit: 'd'.repeat(40), suite: 'battery', suiteCommit: 'e'.repeat(40),
    runUrl: 'https://github.com/odal-node/dpp-interop/actions/runs/1', report: Buffer.from(JSON.stringify(report)),
  });
  assert.deepEqual(verdict.configuration.slice(2), [
    {name: 'The model 1.0.0', digest: {sha256: 'a'.repeat(64)}},
    {name: 'one 1.2', digest: {sha256: 'b'.repeat(64)}},
    {name: 'two 3', digest: {sha256: 'c'.repeat(64)}},
  ]);
  assert.deepEqual(verdict.passedTests, ['one: evb.pub']);
  assert.deepEqual(verdict.odalNodeReport.planted, {tried: 2, caught: 1});
});
