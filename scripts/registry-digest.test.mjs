import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lookup} from './registry-digest.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'registry-digest.mjs');
const DIGEST = `sha256:${'d'.repeat(64)}`;
const answer = (status, stdout = '', stderr = '') => () => ({status, stdout, stderr});

test('a digest the registry prints is returned', () => {
  assert.deepEqual(lookup('r', answer(0, `${DIGEST}\n`)), {status: 'present', digest: DIGEST});
});

test('the registry saying not found is absence', () => {
  assert.deepEqual(lookup('r', answer(1, '', 'ERROR: ghcr.io/x/y:1: not found')), {status: 'absent'});
  assert.deepEqual(lookup('r', answer(1, '', 'MANIFEST_UNKNOWN: manifest unknown')), {status: 'absent'});
});

test('any other failure is an error, not absence', () => {
  assert.throws(() => lookup('r', answer(1, '', 'denied: permission_denied')), /other than absence/);
  assert.throws(() => lookup('r', answer(1, '', 'dial tcp: i/o timeout')), /other than absence/);
});

test('output that is not a digest is an error', () => {
  assert.throws(() => lookup('r', answer(0, 'latest\n')), /not a digest/);
});

// The command, with a stand-in `docker` first on the PATH.
function withDocker(body) {
  const dir = mkdtempSync(join(tmpdir(), 'registry-digest-'));
  writeFileSync(join(dir, 'docker'), `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, 'docker'), 0o755);
  return spawnSync(process.execPath, [script, 'ghcr.io/x/y:1'], {
    encoding: 'utf8',
    env: {...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`},
  });
}

test('exit status 0 with the digest, 3 for absence, 1 for anything else', () => {
  const present = withDocker(`echo ${DIGEST}`);
  assert.equal(present.status, 0);
  assert.equal(present.stdout.trim(), DIGEST);
  assert.equal(withDocker('echo "not found" >&2; exit 1').status, 3);
  assert.equal(withDocker('echo "unauthorized" >&2; exit 1').status, 1);
});
