// Writes a copy of a mocha JSON report in which one row that passed has failed.
//
//   node scripts/flip-report.mjs <report.json> <flipped.json>
//
// The negative control of a run. `check-run.mjs`, in dpp-core, is what holds a run of
// the suite to what dpp-core declares, and a checker that never fails proves nothing.
// This makes a report the checker must refuse, and the workflow asserts that it does.
// The original is not touched.

import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// Returns the flipped report and the title of the row that was flipped.
export function flip(report) {
  const passes = report.passes ?? [];
  if (passes.length === 0) throw new Error('the report has no passing row to flip');
  const [row, ...rest] = passes;
  const copy = structuredClone(report);
  copy.passes = rest;
  copy.failures = [...(report.failures ?? []), {...structuredClone(row), err: {message: 'flipped by the negative control'}}];
  if (copy.stats) {
    copy.stats.passes = rest.length;
    copy.stats.failures = copy.failures.length;
  }
  return {report: copy, title: row.fullTitle};
}

function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) {
    console.error('usage: node scripts/flip-report.mjs <report.json> <flipped.json>');
    process.exit(2);
  }
  try {
    const {report, title} = flip(JSON.parse(readFileSync(input, 'utf8')));
    writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`flipped: ${title}`);
  } catch (error) {
    console.error(`flip-report: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
