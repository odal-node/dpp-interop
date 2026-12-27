// The segments of `results/segments.json`: the question each group of checks answers,
// what a pass shows, what it does not show, and the checks under it, by their folder.
// One with a judge also says how to repeat the judgement without us (`checkItYourself`).
// `status-table.mjs` makes the README's results from them.

import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {KINDS, SUITES} from './record-rules.mjs';

export const SEGMENTS_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'results', 'segments.json');

const TEXTS = ['question', 'shows', 'doesNotShow'];

// Problems with `segments`. Every check run here is under exactly one question, so no
// result is left out of the table and none is shown twice. A question none of whose
// checks runs here is not listed: it would promise a result.
export function checkSegments(segments, checks = Object.keys(SUITES), kinds = KINDS) {
  const problems = [];
  const questions = new Set();
  const placed = new Map();
  for (const [index, segment] of segments.entries()) {
    for (const key of Object.keys(segment)) {
      if (![...TEXTS, 'checkItYourself', 'checks'].includes(key)) problems.push(`/${index}/${key}: not a member`);
    }
    for (const key of TEXTS) {
      if (typeof segment[key] !== 'string' || segment[key] === '') problems.push(`/${index}/${key}: required, as text`);
    }
    if (questions.has(segment.question)) problems.push(`/${index}/question: is asked twice`);
    questions.add(segment.question);
    if (!Array.isArray(segment.checks) || segment.checks.length === 0) {
      problems.push(`/${index}/checks: names no check`);
      continue;
    }
    const judged = segment.checks.some((check) => kinds[check] === 'judge');
    if (judged && !segment.checkItYourself) problems.push(`/${index}/checkItYourself: required, since a judge is here and we chose its documents`);
    if (!judged && segment.checkItYourself !== undefined) problems.push(`/${index}/checkItYourself: is for a judge, and none is here`);
    for (const check of segment.checks) {
      if (!checks.includes(check)) problems.push(`/${index}/checks: ${check} is not a check run here`);
      if (placed.has(check)) problems.push(`/${index}/checks: ${check} is already under /${placed.get(check)}`);
      placed.set(check, index);
    }
  }
  for (const check of checks) {
    if (!placed.has(check)) problems.push(`${check} is under no question`);
  }
  return problems;
}

export function loadSegments(path = SEGMENTS_PATH) {
  const segments = JSON.parse(readFileSync(path, 'utf8'));
  const problems = checkSegments(segments);
  if (problems.length > 0) throw new Error(problems.map((problem) => `${path}: ${problem}`).join('\n'));
  return segments;
}
