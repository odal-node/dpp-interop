// Reads the commit of a W3C test suite that a dpp-core checkout pins.
//
//   node scripts/suite-commit.mjs <dpp-core checkout> [vc-jose-cose | did | battery]
//
// dpp-core names each suite's commit in one place, the `SUITE_COMMIT` entry of the
// `env` block of the workflow that runs it (`WORKFLOWS`; the VC-JOSE-COSE suite when no
// suite is named). This repository reads that line at
// the commit being built and keeps no copy of it, so the commit a run uses is the one
// the release itself was held to. It prints the commit, and exits 1 with a reason when
// the file is missing, names the entry zero or several times, or names something that
// is not 40 lowercase hex digits. The program that judges the battery documents is the
// exception: dpp-core does not run it, so its commit is pinned here (`VALIDATOR`).

import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {VALIDATOR} from './record-rules.mjs';

export const WORKFLOWS = {
  'vc-jose-cose': '.github/workflows/vc-jose-cose-suite.yml',
  did: '.github/workflows/did-oracle.yml',
};
export const WORKFLOW = WORKFLOWS['vc-jose-cose'];

// Returns the commit, or throws an Error whose message says what is wrong.
export function readSuiteCommit(text) {
  const entries = [...text.matchAll(/^[ \t]+SUITE_COMMIT:[ \t]*(\S*)[ \t]*(?:#.*)?$/gm)];
  if (entries.length === 0) throw new Error('no SUITE_COMMIT entry');
  if (entries.length > 1) throw new Error(`SUITE_COMMIT is named ${entries.length} times, and must be named once`);
  const value = entries[0][1];
  if (!/^[0-9a-f]{40}$/.test(value)) throw new Error(`SUITE_COMMIT is not 40 lowercase hex digits: '${value}'`);
  return value;
}

function main() {
  const [core, suite = 'vc-jose-cose', ...rest] = process.argv.slice(2);
  if (!core || (WORKFLOWS[suite] === undefined && suite !== 'battery') || rest.length > 0) {
    console.error(`usage: node scripts/suite-commit.mjs <dpp-core checkout> [${[...Object.keys(WORKFLOWS), 'battery'].join(' | ')}]`);
    process.exit(2);
  }
  if (suite === 'battery') {
    console.log(VALIDATOR.commit);
    return;
  }
  const file = join(core, WORKFLOWS[suite]);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    console.error(`cannot read ${file}: ${error.message}`);
    process.exit(1);
  }
  try {
    console.log(readSuiteCommit(text));
  } catch (error) {
    console.error(`${file}: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
