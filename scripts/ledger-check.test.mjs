import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkDocuments, checkVerdicts, compareVersions, evaluate} from './ledger-check.mjs';

const NOW = new Date('2026-12-31T00:00:00Z');
const day = (n) => new Date(NOW - n * 86_400_000).toISOString();
const digest = (c) => `sha256:${c.repeat(64)}`;
const path = (v) => `dpp-core/${v}/vc-jose-cose/result.json`;
const recorded = (v, d) => ({path: path(v), version: v, digest: d});
// A day old by default: inside the allowance, so a missing result is a note, not a problem.
const version = (d, tags, createdAt = day(1)) => ({digest: d, tags, createdAt});

// Every published digest verifies unless a test says otherwise.
const input = (overrides) => {
  const published = overrides.published ?? [];
  const attestations = new Map(published.map(({digest: d}) => [d, {ok: true, detail: ''}]));
  return {packageExists: true, published, coreTags: [], recorded: [], now: NOW, attestations, ...overrides};
};

test('while no package exists and nothing is recorded every check passes, and says why', () => {
  const {problems, notes} = evaluate(input({packageExists: false, coreTags: ['v0.25.0'], attestations: null}));
  assert.deepEqual(problems, []);
  assert.match(notes[0], /No image published yet/);
});

test('a recorded result with no package at all is drift', () => {
  const {problems} = evaluate(input({packageExists: false, recorded: [recorded('0.25.0', digest('a'))], attestations: null}));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /records .*@sha256:a+, and the package does not exist/);
});

test('versions compare as numbers, not text', () => {
  assert.ok(compareVersions('0.9.0', '0.10.0') < 0);
  assert.ok(compareVersions('1.0.0', '0.99.99') > 0);
});

test('an image with its result, latest on it and its attestation accepted is fine', () => {
  const {problems} = evaluate(input({
    published: [version(digest('a'), ['0.25.0', 'latest'])],
    coreTags: ['v0.25.0'],
    recorded: [recorded('0.25.0', digest('a'))],
  }));
  assert.deepEqual(problems, []);
});

test('an image with no result fails only after 7 days', () => {
  const young = evaluate(input({published: [version(digest('a'), ['0.25.0', 'latest'], day(6))], coreTags: ['v0.25.0']}));
  assert.deepEqual(young.problems, []);
  assert.match(young.notes.join(' '), /inside the 7-day allowance/);
  const old = evaluate(input({published: [version(digest('a'), ['0.25.0', 'latest'], day(8))], coreTags: ['v0.25.0']}));
  assert.equal(old.problems.length, 1);
  assert.match(old.problems[0], /Image 0\.25\.0 .* no result .* after 7 days/);
});

test('a release tag from v0.25.0 on with no image fails, an older one is not owed', () => {
  const {problems} = evaluate(input({published: [version(digest('a'), ['0.25.0', 'latest'], day(1))], coreTags: ['v0.24.0', 'v0.25.0', 'v0.25.1', 'v0.26.0-rc.1', 'nightly']}));
  assert.deepEqual(problems, ['dpp-core v0.25.1 is tagged and has no image ghcr.io/odal-node/vc-jose-cose-suite:0.25.1.']);
});

test('tags that are not versions are not read as releases', () => {
  const {problems} = evaluate(input({published: [version(digest('a'), ['sha-abc'], day(99))]}));
  assert.deepEqual(problems, []);
});

test('a version tag moved off the recorded digest is drift', () => {
  const {problems} = evaluate(input({
    published: [version(digest('b'), ['0.25.0', 'latest'])],
    recorded: [recorded('0.25.0', digest('a'))],
  }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /records .*@sha256:a+, and .*:0\.25\.0 is sha256:b+/);
});

test('a recorded version whose tag is gone is drift', () => {
  const {problems} = evaluate(input({
    published: [version(digest('a'), ['0.26.0', 'latest']), version(digest('b'), [])],
    recorded: [recorded('0.25.0', digest('b')), recorded('0.26.0', digest('a'))],
  }));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /records .*@sha256:b+, and the package has no tag 0\.25\.0/);
});

test('latest must name the highest version, compared as numbers', () => {
  const published = (latestOn) => [
    version(digest('a'), latestOn === '0.9.0' ? ['0.9.0', 'latest'] : ['0.9.0']),
    version(digest('b'), latestOn === '0.10.0' ? ['0.10.0', 'latest'] : ['0.10.0']),
  ];
  assert.deepEqual(evaluate(input({published: published('0.10.0')})).problems, []);
  const behind = evaluate(input({published: published('0.9.0')})).problems;
  assert.equal(behind.length, 1);
  assert.match(behind[0], /:latest is sha256:a+, and the highest release 0\.10\.0 is sha256:b+/);
  const none = evaluate(input({published: published(null)})).problems;
  assert.equal(none.length, 1);
  assert.match(none[0], /No version .* is tagged latest, and the highest release is 0\.10\.0/);
});

test('a version whose attestation is refused fails, by digest', () => {
  const published = [version(digest('a'), ['0.25.0', 'latest'])];
  const {problems} = evaluate(input({published, attestations: new Map([[digest('a'), {ok: false, detail: 'no attestations found'}]])}));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /did not accept .*@sha256:a+ \(0\.25\.0\) under the release policy: no attestations found/);
});

test('a version whose attestation was never asked about fails; not asking at all is a note', () => {
  const published = [version(digest('a'), ['0.25.0', 'latest'])];
  const missing = evaluate(input({published, attestations: new Map()}));
  assert.match(missing.problems[0], /attestation of .*:0\.25\.0 .* was not checked/);
  const skipped = evaluate(input({published, attestations: null}));
  assert.deepEqual(skipped.problems, []);
  assert.match(skipped.notes.join(' '), /attestations were not checked/);
});

test("a documents result's file must still carry the attestation, and an image result is not asked", () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-documents-'));
  const put = (path, value) => {
    mkdirSync(join(dir, path, '..'), {recursive: true});
    writeFileSync(join(dir, path), JSON.stringify(value));
  };
  put('dpp-core/0.26.0/did/result.json', {version: '0.26.0', documents: {file: 'implementation.json', sha256: 'f'.repeat(64)}});
  put('dpp-core/0.26.0/vc-jose-cose/result.json', {version: '0.26.0', image: {digest: `sha256:${'a'.repeat(64)}`}});
  const asked = [];
  assert.deepEqual(checkDocuments(dir, (path) => (asked.push(path), {ok: true, detail: ''})), []);
  assert.deepEqual(asked, [join(dir, 'dpp-core/0.26.0/did/implementation.json')]);
  const refused = checkDocuments(dir, () => ({ok: false, detail: 'gone'}));
  assert.deepEqual(refused, [`dpp-core/0.26.0/did/result.json: its documents (sha256:${'f'.repeat(64)}) no longer carry the release workflow's attestation: gone`]);
});

test('each result is asked for its signed verdict, and one that is not signed is a finding', () => {
  const results = join(dirname(fileURLToPath(import.meta.url)), '..', 'results');
  const asked = [];
  assert.deepEqual(checkVerdicts(results, (file, {version}) => (asked.push(version), {ok: true, detail: ''})), []);
  assert.ok(asked.includes('0.25.0'));
  const findings = checkVerdicts(results, () => ({ok: false, detail: 'none found'}));
  assert.equal(findings.length, asked.length);
  assert.ok(findings.includes('dpp-core/0.25.0/vc-jose-cose/result.json: its verdict is not signed by the release workflow: none found'));
  // One that cannot be checked is a finding, and the others are still looked at.
  const failing = checkVerdicts(results, () => {
    throw new Error('no such report');
  });
  assert.equal(failing.length, asked.length);
  assert.ok(failing.includes('dpp-core/0.25.0/vc-jose-cose/result.json: its verdict could not be checked: no such report'));
});
