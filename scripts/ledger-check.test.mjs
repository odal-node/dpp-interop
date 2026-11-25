import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareVersions, evaluate} from './ledger-check.mjs';

const NOW = new Date('2026-12-31T00:00:00Z');
const day = (n) => new Date(NOW - n * 86_400_000).toISOString();
const result = (v) => `dpp-core/${v}/vc-jose-cose/result.json`;
const input = (overrides) => ({packageExists: true, published: [], coreTags: [], resultPaths: new Set(), now: NOW, latest: {ok: true, detail: ''}, ...overrides});

test('while no package exists every check passes, and says why', () => {
  const {problems, notes} = evaluate(input({packageExists: false, coreTags: ['v0.25.0'], latest: null}));
  assert.deepEqual(problems, []);
  assert.match(notes[0], /No image published yet/);
});

test('versions compare as numbers, not text', () => {
  assert.ok(compareVersions('0.9.0', '0.10.0') < 0);
  assert.ok(compareVersions('1.0.0', '0.99.99') > 0);
});

test('an image with its result is fine', () => {
  const {problems} = evaluate(input({published: [{tags: ['0.25.0', 'latest'], createdAt: day(30)}], coreTags: ['v0.25.0'], resultPaths: new Set([result('0.25.0')])}));
  assert.deepEqual(problems, []);
});

test('an image with no result fails only after 7 days', () => {
  const young = evaluate(input({published: [{tags: ['0.25.0'], createdAt: day(6)}], coreTags: ['v0.25.0']}));
  assert.deepEqual(young.problems, []);
  assert.match(young.notes.join(' '), /inside the 7-day allowance/);
  const old = evaluate(input({published: [{tags: ['0.25.0'], createdAt: day(8)}], coreTags: ['v0.25.0']}));
  assert.equal(old.problems.length, 1);
  assert.match(old.problems[0], /Image 0\.25\.0 .* no result .* after 7 days/);
});

test('a release tag from v0.25.0 on with no image fails, an older one is not owed', () => {
  const {problems} = evaluate(input({published: [{tags: ['0.25.0'], createdAt: day(1)}], coreTags: ['v0.24.0', 'v0.25.0', 'v0.25.1', 'v0.26.0-rc.1', 'nightly']}));
  assert.deepEqual(problems, ['dpp-core v0.25.1 is tagged and has no image ghcr.io/odal-node/vc-jose-cose-suite:0.25.1.']);
});

test('tags that are not versions are not read as releases', () => {
  const {problems} = evaluate(input({published: [{tags: ['latest', 'sha-abc'], createdAt: day(99)}]}));
  assert.deepEqual(problems, []);
});

test('a :latest that does not verify fails', () => {
  const {problems} = evaluate(input({latest: {ok: false, detail: 'no attestations found'}}));
  assert.match(problems[0], /did not accept .*:latest: no attestations found/);
});
