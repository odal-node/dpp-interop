import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KINDS, SUBJECTS, SUITES} from './record-rules.mjs';
import {checkSegments, loadSegments} from './segments.mjs';

const segment = (over = {}) => ({question: 'Q?', shows: 's', doesNotShow: 'd', checks: ['a'], ...over});

test("the repository's segments hold every check run here, once", () => {
  assert.deepEqual(loadSegments().flatMap(({checks}) => checks).sort(), Object.keys(SUITES).sort());
});

test('a check under no question, under two, or unknown is refused', () => {
  assert.deepEqual(checkSegments([segment()], ['a']), []);
  assert.match(checkSegments([segment()], ['a', 'b']).join(), /b is under no question/);
  assert.match(checkSegments([segment(), segment({question: 'R?'})], ['a']).join(), /a is already under \/0/);
  assert.match(checkSegments([segment({checks: ['a', 'z']})], ['a']).join(), /z is not a check run here/);
});

test('a question with no check, asked twice, or without what a pass does not show is refused', () => {
  assert.match(checkSegments([segment(), segment({question: 'R?', checks: []})], ['a']).join(), /names no check/);
  assert.match(checkSegments([segment(), segment({checks: ['b']})], ['a', 'b']).join(), /is asked twice/);
  assert.match(checkSegments([segment({doesNotShow: ''})], ['a']).join(), /\/0\/doesNotShow: required/);
  assert.match(checkSegments([segment({badge: 'x'})], ['a']).join(), /\/0\/badge: not a member/);
});

test('a question with a judge says how to check it without us, and only such a one', () => {
  const kinds = {a: 'judge', b: 'suite'};
  assert.match(checkSegments([segment()], ['a'], kinds).join(), /\/0\/checkItYourself: required/);
  assert.deepEqual(checkSegments([segment({checkItYourself: 'there'})], ['a'], kinds), []);
  assert.match(checkSegments([segment({checks: ['b'], checkItYourself: 'there'})], ['b'], kinds).join(), /is for a judge, and none is here/);
});

test('every check has a kind and a subject, and a judge runs over documents', () => {
  assert.deepEqual(Object.keys(KINDS).sort(), Object.keys(SUITES).sort());
  assert.deepEqual(Object.keys(SUBJECTS).sort(), Object.keys(SUITES).sort());
  for (const [check, kind] of Object.entries(KINDS)) {
    assert.ok(['suite', 'judge'].includes(kind), `${check} is a ${kind}`);
    if (kind === 'judge') assert.equal(SUBJECTS[check], 'documents');
  }
});
