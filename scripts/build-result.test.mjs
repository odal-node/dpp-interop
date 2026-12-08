import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildResult, countRows, DID_DISCLOSURE, didDisclosures, disclosuresFor} from './build-result.mjs';
import {checkResult, loadSchema} from './validate-results.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'build-result.mjs');
const row = (n) => ({fullTitle: `row ${n}`});
const report = () => ({
  stats: {start: '2026-11-25T20:01:02.345Z'},
  passes: [row(1), row(2), row(3)],
  failures: [],
  pending: [row(4), row(5)],
});
const manifest = (features) => ({implementations: [{name: 'dpp-vc', 'jose-cose': {features}}]});

const input = (overrides = {}) => ({
  project: 'dpp-core',
  version: '0.25.0',
  sourceCommit: '0123456789abcdef0123456789abcdef01234567',
  imageName: 'ghcr.io/odal-node/vc-jose-cose-suite',
  digest: `sha256:${'b'.repeat(64)}`,
  suiteCommit: 'fedcba9876543210fedcba9876543210fedcba98',
  runUrl: 'https://github.com/odal-node/dpp-interop/actions/runs/42',
  report: report(),
  manifest: manifest({a: true, b: false}),
  verified: true,
  verifyOutput: 'ok\n',
  ...overrides,
});

// A jest report as the DID suite writes one: rows are assertions, grouped by file.
const jestReport = () => ({
  startTime: Date.parse('2026-12-08T17:43:02.345Z'),
  testResults: [
    {name: '/s/did-core-properties.spec.js', assertionResults: [{status: 'passed'}, {status: 'passed'}, {status: 'pending'}]},
    {name: '/s/did-production.spec.js', assertionResults: [{status: 'passed'}]},
  ],
});
const documents = () => ({file: 'implementation.json', bytes: Buffer.from('{"dids":[]}\n')});
const didInput = (overrides = {}) =>
  input({suite: 'did', imageName: undefined, digest: undefined, manifest: undefined, documents: documents(), report: jestReport(), ...overrides});

test('counts rows from the suite report, and a skipped row did not run', () => {
  assert.deepEqual(countRows(report(), 'vc-jose-cose'), {ran: 3, passed: 3, failed: 0, skipped: 2});
  assert.deepEqual(countRows({passes: [row(1)], failures: [row(2)], pending: []}, 'vc-jose-cose'), {ran: 2, passed: 1, failed: 1, skipped: 0});
});

test("counts the DID suite's jest assertions as rows, and any other status did not run", () => {
  assert.deepEqual(countRows(jestReport(), 'did'), {ran: 3, passed: 3, failed: 0, skipped: 1});
  const failing = {testResults: [{assertionResults: [{status: 'passed'}, {status: 'failed'}, {status: 'todo'}]}]};
  assert.deepEqual(countRows(failing, 'did'), {ran: 2, passed: 1, failed: 1, skipped: 1});
  assert.throws(() => countRows(report(), 'unknown'), /no row count for the suite unknown/);
});

test('a disclosure names each feature the manifest declares false', () => {
  assert.deepEqual(disclosuresFor(manifest({a: true, b: false, c: false}), 2).length, 2);
  assert.deepEqual(disclosuresFor(manifest({a: true}), 0), []);
  assert.match(disclosuresFor(manifest({a: true}), 3)[0], /skipped 3 row/);
});

test('the result it builds satisfies the schema, with the run date from the report', () => {
  const result = buildResult(input());
  assert.deepEqual(checkResult(loadSchema(), result), []);
  assert.equal(result.run.date, '2026-11-25T20:01:02Z');
  assert.equal(result.image.tag, '0.25.0');
  assert.equal(result.source.repository, 'https://github.com/odal-node/dpp-core');
  // The register as it stood at the release, under its tag, and not under main.
  assert.equal(result.register, 'https://github.com/odal-node/dpp-core/blob/v0.25.0/docs/architecture/STANDARDS.md');
});

test('a report with no start time cannot be recorded', () => {
  assert.throws(() => buildResult(input({report: {passes: [], failures: [], pending: []}})), /does not say when the run started/);
  assert.throws(() => buildResult(didInput({report: {testResults: []}})), /does not say when the run started/);
});

test('a DID result records the documents by their sha256, and names no image', () => {
  const result = buildResult(didInput());
  assert.deepEqual(checkResult(loadSchema(), result), []);
  assert.equal(result.image, undefined);
  const sha256 = createHash('sha256').update(documents().bytes).digest('hex');
  assert.deepEqual(result.documents, {file: 'implementation.json', sha256});
  assert.equal(result.suite.repository, 'https://github.com/w3c/did-test-suite');
  assert.equal(result.run.date, '2026-12-08T17:43:02Z');
  assert.deepEqual(result.disclosures, [DID_DISCLOSURE, 'The suite skipped 1 row(s).']);
  assert.deepEqual(didDisclosures(0), [DID_DISCLOSURE]);
});

test('a suite that is not run here cannot be recorded', () => {
  assert.throws(() => buildResult(input({suite: 'unknown'})), /unknown is not a suite run here/);
});

test('the command writes a valid file, and refuses to write one the schema rejects', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-result-'));
  const file = (name, content) => {
    writeFileSync(join(dir, name), content);
    return join(dir, name);
  };
  const reportFile = file('report.json', JSON.stringify(report()));
  const manifestFile = file('localConfig.cjs', 'module.exports = {implementations: []};\n');
  const verifyFile = file('verify.txt', 'verified\n');
  const args = (digest) => [
    script, '--out', join(dir, 'result.json'), '--suite', 'vc-jose-cose', '--project', 'dpp-core', '--version', '0.25.0',
    '--source-commit', '0123456789abcdef0123456789abcdef01234567', '--image-name', 'ghcr.io/odal-node/vc-jose-cose-suite',
    '--digest', digest, '--suite-commit', 'fedcba9876543210fedcba9876543210fedcba98',
    '--run-url', 'https://github.com/odal-node/dpp-interop/actions/runs/42',
    '--report', reportFile, '--manifest', manifestFile, '--verify-output', verifyFile, '--verified', 'true',
  ];
  const ok = spawnSync(process.execPath, args(`sha256:${'c'.repeat(64)}`), {encoding: 'utf8'});
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(checkResult(loadSchema(), JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'))), []);

  const bad = spawnSync(process.execPath, args('sha256:short'), {encoding: 'utf8'});
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /\/image\/digest/);
});

test('the command builds a DID result from the documents file, and refuses image options for it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-result-did-'));
  const file = (name, content) => {
    writeFileSync(join(dir, name), content);
    return join(dir, name);
  };
  const reportFile = file('report.json', JSON.stringify(jestReport()));
  const documentsFile = file('implementation.json', '{"dids":[]}\n');
  const verifyFile = file('verify.txt', 'verified\n');
  const args = (...extra) => [
    script, '--out', join(dir, 'result.json'), '--suite', 'did', '--project', 'dpp-core', '--version', '0.26.0',
    '--source-commit', '0123456789abcdef0123456789abcdef01234567', '--documents', documentsFile,
    '--suite-commit', 'fedcba9876543210fedcba9876543210fedcba98',
    '--run-url', 'https://github.com/odal-node/dpp-interop/actions/runs/42',
    '--report', reportFile, '--verify-output', verifyFile, '--verified', 'true', ...extra,
  ];
  const ok = spawnSync(process.execPath, args(), {encoding: 'utf8'});
  assert.equal(ok.status, 0, ok.stderr);
  const written = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
  assert.deepEqual(checkResult(loadSchema(), written), []);
  assert.equal(written.documents.file, 'implementation.json');

  const mixed = spawnSync(process.execPath, args('--digest', `sha256:${'c'.repeat(64)}`), {encoding: 'utf8'});
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /--digest is not used for the did suite/);
  const noSuite = spawnSync(process.execPath, args().filter((a, i, all) => a !== '--suite' && all[i - 1] !== '--suite'), {encoding: 'utf8'});
  assert.equal(noSuite.status, 2);
  assert.match(noSuite.stderr, /--suite is one of vc-jose-cose, did/);
});
