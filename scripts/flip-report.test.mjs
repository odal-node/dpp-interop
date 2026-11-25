import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flip} from './flip-report.mjs';

const row = (n) => ({title: `row ${n}`, fullTitle: `Suite impl row ${n}`});
const report = () => ({
  stats: {tests: 3, passes: 2, pending: 1, failures: 0},
  tests: [row(1), row(2), row(3)],
  passes: [row(1), row(2)],
  pending: [row(3)],
  failures: [],
});

test('moves the first passing row to the failures, and leaves the input alone', () => {
  const input = report();
  const {report: flipped, title} = flip(input);
  assert.equal(title, 'Suite impl row 1');
  assert.deepEqual(flipped.passes.map((t) => t.fullTitle), ['Suite impl row 2']);
  assert.deepEqual(flipped.failures.map((t) => t.fullTitle), ['Suite impl row 1']);
  assert.equal(flipped.stats.passes, 1);
  assert.equal(flipped.stats.failures, 1);
  assert.equal(flipped.tests.length, 3);
  assert.deepEqual(input, report());
});

test('a report with no passing row cannot be flipped', () => {
  assert.throws(() => flip({passes: [], failures: [], pending: []}), /no passing row/);
});
