import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {summarise} from './attestation-summary.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'attestation-summary.mjs');
const fixture = join(here, 'fixtures', 'attestation-verify.good.json');
const IMAGE = 'ghcr.io/odal-node/vc-jose-cose-suite';
const DIGEST = 'sha256:d0e7f453fe00d21aaf6a5578e2029dd544f67b87e744d409211e089690cfc5f5';
const good = () => JSON.parse(readFileSync(fixture, 'utf8'));

test('a verified attestation of the pushed digest is summarised', () => {
  const text = summarise(good(), IMAGE, DIGEST);
  assert.match(text, new RegExp(`^gh attestation verify accepted 1 attestation\\(s\\) for ${IMAGE}@${DIGEST}\\n`));
  assert.match(text, /predicate type: +https:\/\/slsa\.dev\/provenance\/v1\n/);
  assert.match(text, /signed by: +https:\/\/github\.com\/odal-node\/dpp-interop\/\.github\/workflows\/release\.yml@refs\/heads\/main\n/);
  assert.match(text, /certificate issuer: +https:\/\/token\.actions\.githubusercontent\.com\n/);
  assert.match(text, /timestamp \(Tlog\): +2026-12-07T22:50:22\+01:00\n$/);
});

test('an empty answer is refused, so silence is never recorded as a verification', () => {
  assert.throws(() => summarise([], IMAGE, DIGEST), /no verified attestation names/);
  assert.throws(() => summarise({}, IMAGE, DIGEST), /no list of attestations/);
});

test('an attestation of another digest is refused', () => {
  const other = `sha256:${'e'.repeat(64)}`;
  assert.throws(() => summarise(good(), IMAGE, other), /no verified attestation names/);
});

test('an attestation of another image with the same digest is refused', () => {
  assert.throws(() => summarise(good(), 'ghcr.io/example/vc-jose-cose-suite', DIGEST), /no verified attestation names/);
});

test('a digest that is not sha256 is refused', () => {
  assert.throws(() => summarise(good(), IMAGE, 'latest'), /not a sha256 digest/);
});

test('an attestation missing what the summary states is refused, not printed as undefined', () => {
  const answer = good();
  delete answer[0].verificationResult.signature.certificate.issuer;
  assert.throws(() => summarise(answer, IMAGE, DIGEST), /no certificate issuer/);
});

test('the command prints the summary, and fails on an answer that is not JSON', () => {
  const ok = spawnSync(process.execPath, [script, fixture, IMAGE, DIGEST], {encoding: 'utf8'});
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, summarise(good(), IMAGE, DIGEST));

  const dir = mkdtempSync(join(tmpdir(), 'attestation-summary-'));
  const empty = join(dir, 'verify.json');
  writeFileSync(empty, '');
  const bad = spawnSync(process.execPath, [script, empty, IMAGE, DIGEST], {encoding: 'utf8'});
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');

  const usage = spawnSync(process.execPath, [script, fixture, IMAGE], {encoding: 'utf8'});
  assert.equal(usage.status, 2);
});
