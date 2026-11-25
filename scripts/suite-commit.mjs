// Reads the commit of the W3C VC-JOSE-COSE test suite that a dpp-core checkout pins.
//
//   node scripts/suite-commit.mjs <dpp-core checkout>
//
// dpp-core names the suite commit in one place, the `SUITE_COMMIT` entry of the `env`
// block of its `vc-jose-cose-suite.yml` workflow. This repository reads that line at
// the commit being built and keeps no copy of it, so the commit a run uses is the one
// the release itself was held to. It prints the commit, and exits 1 with a reason when
// the file is missing, names the entry zero or several times, or names something that
// is not 40 lowercase hex digits.

import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const WORKFLOW = '.github/workflows/vc-jose-cose-suite.yml';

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
  const core = process.argv[2];
  if (!core) {
    console.error('usage: node scripts/suite-commit.mjs <dpp-core checkout>');
    process.exit(2);
  }
  const file = join(core, WORKFLOW);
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
