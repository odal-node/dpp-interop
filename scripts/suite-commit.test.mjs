import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readSuiteCommit, WORKFLOW, WORKFLOWS} from './suite-commit.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'suite-commit.mjs');
const COMMIT = 'cf4c93ddf7e1bfef5a3e5db4b9a798b02ea778a9';

const workflow = (line) => `env:\n  # a comment\n${line}\njobs: {}\n`;

test('reads the commit from the env block', () => {
  assert.equal(readSuiteCommit(workflow(`  SUITE_COMMIT: ${COMMIT}`)), COMMIT);
  assert.equal(readSuiteCommit(workflow(`  SUITE_COMMIT: ${COMMIT} # a note`)), COMMIT);
});

test('refuses an absent entry', () => {
  assert.throws(() => readSuiteCommit('env: {}\n'), /no SUITE_COMMIT/);
});

test('refuses a value that is not 40 lowercase hex digits', () => {
  for (const value of ['', 'main', COMMIT.slice(1), COMMIT.toUpperCase(), `${COMMIT}0`]) {
    assert.throws(() => readSuiteCommit(workflow(`  SUITE_COMMIT: ${value}`)), /not 40 lowercase hex/, value);
  }
});

test('refuses an entry named twice', () => {
  const text = `${workflow(`  SUITE_COMMIT: ${COMMIT}`)}${workflow(`  SUITE_COMMIT: ${COMMIT}`)}`;
  assert.throws(() => readSuiteCommit(text), /named 2 times/);
});

function checkout(content) {
  const root = mkdtempSync(join(tmpdir(), 'suite-commit-'));
  if (content !== null) {
    mkdirSync(join(root, dirname(WORKFLOW)), {recursive: true});
    writeFileSync(join(root, WORKFLOW), content);
  }
  return root;
}

test('the command prints the commit, and fails loudly on a checkout without one', () => {
  const good = spawnSync(process.execPath, [script, checkout(workflow(`  SUITE_COMMIT: ${COMMIT}`))], {encoding: 'utf8'});
  assert.equal(good.status, 0);
  assert.equal(good.stdout.trim(), COMMIT);

  const missing = spawnSync(process.execPath, [script, checkout(null)], {encoding: 'utf8'});
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read/);

  const bad = spawnSync(process.execPath, [script, checkout(workflow('  SUITE_COMMIT: nope'))], {encoding: 'utf8'});
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /not 40 lowercase hex/);
});

test('the DID suite is read from the workflow that runs it, and an unknown suite is refused', () => {
  const root = mkdtempSync(join(tmpdir(), 'suite-commit-did-'));
  mkdirSync(join(root, dirname(WORKFLOWS.did)), {recursive: true});
  writeFileSync(join(root, WORKFLOWS.did), workflow(`  SUITE_COMMIT: ${'a'.repeat(40)}`));
  const did = spawnSync(process.execPath, [script, root, 'did'], {encoding: 'utf8'});
  assert.equal(did.status, 0, did.stderr);
  assert.equal(did.stdout.trim(), 'a'.repeat(40));
  const jose = spawnSync(process.execPath, [script, root], {encoding: 'utf8'});
  assert.equal(jose.status, 1, 'with no suite named, the VC-JOSE-COSE workflow is read, and this checkout has none');
  const unknown = spawnSync(process.execPath, [script, root, 'other'], {encoding: 'utf8'});
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /vc-jose-cose \| did/);
});
