import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildResult, countRows, disclosuresFor} from './build-result.mjs';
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

test('counts rows from the suite report, and a skipped row did not run', () => {
  assert.deepEqual(countRows(report()), {ran: 3, passed: 3, failed: 0, skipped: 2});
  assert.deepEqual(countRows({passes: [row(1)], failures: [row(2)], pending: []}), {ran: 2, passed: 1, failed: 1, skipped: 0});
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
  assert.throws(() => buildResult(input({report: {passes: [], failures: [], pending: []}})), /no stats\.start/);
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
    script, '--out', join(dir, 'result.json'), '--project', 'dpp-core', '--version', '0.25.0',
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
