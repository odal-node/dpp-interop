// Validates recorded results against `schemas/result.schema.json`.
//
//   node scripts/validate-results.mjs [path ...]
//
// A path is a `result.json` file or a directory searched for files of that name.
// With no path it searches `results/`. A directory with no result in it passes and
// says so: the ledger starts empty. A named file that does not exist, or any result
// that does not hold, exits 1 with every problem.
//
// The schema says what a result looks like. Three rules it cannot say are checked
// here as well:
//   - `rows.ran` is `rows.passed` plus `rows.failed`;
//   - `image.tag` is `version`, since the image is tagged with the release;
//   - a file at `results/<project>/<version>/<suite>/result.json` records that
//     project and that version, so a result cannot sit in another release's folder.

import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {dirname, join, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {validate} from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = join(here, '..', 'schemas', 'result.schema.json');

export function loadSchema() {
  return JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
}

// Problems with `result`, from the schema and from the three rules above. `file` is the
// path it was read from, used only to find where under `results/` it sits.
export function checkResult(schema, result, file = '') {
  const problems = validate(schema, result);
  if (problems.length > 0) return problems;
  if (result.rows.ran !== result.rows.passed + result.rows.failed) {
    problems.push('/rows: ran is not passed plus failed');
  }
  if (result.image.tag !== result.version) {
    problems.push('/image/tag: is not the version of the release');
  }
  const parts = resolve(file).split(sep);
  const at = parts.lastIndexOf('results');
  if (file !== '' && at >= 0 && parts.length === at + 5 && parts[at + 4] === 'result.json') {
    const [project, version] = parts.slice(at + 1, at + 3);
    if (result.project !== project) problems.push(`/project: is ${result.project}, and the file is under ${project}`);
    if (result.version !== version) problems.push(`/version: is ${result.version}, and the file is under ${version}`);
  }
  return problems;
}

function findResults(path) {
  if (!existsSync(path)) return null;
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, {withFileTypes: true}).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return findResults(full);
    return entry.name === 'result.json' ? [full] : [];
  });
}

function main() {
  const paths = process.argv.slice(2);
  const targets = paths.length > 0 ? paths : ['results'];
  const schema = loadSchema();
  let failed = false;
  let count = 0;
  for (const target of targets) {
    const files = findResults(target);
    if (files === null) {
      if (paths.length === 0) continue; // no results/ directory at all is an empty ledger
      console.error(`validate-results: ${target} does not exist`);
      failed = true;
      continue;
    }
    for (const file of files) {
      count += 1;
      let problems;
      try {
        problems = checkResult(schema, JSON.parse(readFileSync(file, 'utf8')), file);
      } catch (error) {
        problems = [`not readable as JSON: ${error.message}`];
      }
      for (const problem of problems) console.error(`${file}: ${problem}`);
      if (problems.length > 0) failed = true;
    }
  }
  if (failed) process.exit(1);
  console.log(count === 0 ? 'validate-results: no results yet, nothing to validate' : `validate-results: ${count} result(s) valid`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
