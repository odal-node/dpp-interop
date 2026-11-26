import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkTitle} from './pr-title.mjs';

const FORBIDDEN = ['interop', 'dpp-interop'];
const SCRIPT = fileURLToPath(new URL('./pr-title.mjs', import.meta.url));

test('a conventional title passes, with and without a scope', () => {
  assert.deepEqual(checkTitle('ci: pin the suite', FORBIDDEN).errors, []);
  assert.deepEqual(checkTitle('fix(release): refuse a moved tag', FORBIDDEN).errors, []);
  assert.deepEqual(checkTitle('test(scripts,schema): cover the ledger', FORBIDDEN).errors, []);
  assert.deepEqual(checkTitle('feat(image)!: build from the root workspace', FORBIDDEN).errors, []);
});

test('a title that is not a conventional commit fails', () => {
  assert.equal(checkTitle('Pin the suite', FORBIDDEN).errors.length, 1);
  assert.equal(checkTitle('build: pin the suite', FORBIDDEN).errors.length, 1);
  assert.equal(checkTitle('ci(Release): pin the suite', FORBIDDEN).errors.length, 1);
  assert.equal(checkTitle('ci:pin the suite', FORBIDDEN).errors.length, 1);
});

test('the repository name is refused as a scope, alone or inside a comma list', () => {
  assert.equal(checkTitle('ci(interop): pin the suite', FORBIDDEN).errors.length, 1);
  assert.equal(checkTitle('test(scripts,interop): cover it', FORBIDDEN).errors.length, 1);
  assert.equal(checkTitle('test(dpp-interop,scripts): cover it', FORBIDDEN).errors.length, 1);
  assert.equal(checkTitle('test(scripts,,schema): cover it', FORBIDDEN).errors.length, 1);
});

test('a long title warns and still passes', () => {
  const result = checkTitle('docs: say in more words than fifty characters what changed', FORBIDDEN);
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
});

test('the check refuses to run without its inputs, instead of passing', () => {
  assert.throws(() => checkTitle('ci: pin the suite', []), /no forbidden scopes/);
  assert.throws(() => checkTitle('', FORBIDDEN), /no title/);
  const unset = spawnSync(process.execPath, [SCRIPT], {env: {TITLE: 'ci(interop): x'}, encoding: 'utf8'});
  assert.equal(unset.status, 2);
  const bad = spawnSync(process.execPath, [SCRIPT], {env: {TITLE: 'ci(interop): x', FORBIDDEN_SCOPES: 'interop|dpp-interop'}, encoding: 'utf8'});
  assert.equal(bad.status, 1);
  const good = spawnSync(process.execPath, [SCRIPT], {env: {TITLE: 'ci: pin the suite', FORBIDDEN_SCOPES: 'interop|dpp-interop'}, encoding: 'utf8'});
  assert.equal(good.status, 0);
});
