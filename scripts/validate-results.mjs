// Validates recorded results against `schemas/result.schema.json`.
//
//   node scripts/validate-results.mjs [path ...]
//
// A path is a `result.json` file or a directory searched for files of that name.
// With no path it searches `results/`. A directory with no result in it passes and
// says so: the ledger starts empty. A named file that does not exist, or any result
// that does not hold, exits 1 with every problem.
//
// The schema says what a result looks like. These rules it cannot say are checked
// here as well:
//   - `rows.ran` is `rows.passed` plus `rows.failed`;
//   - `image.tag` is `version`, since the image is tagged with the release;
//   - the result names this repository's image, a run of this repository's
//     workflows, the project's own repository, a suite run here, and the project's
//     register under the release's tag (`record-rules.mjs` holds each of them once);
//   - its attestation output is not empty;
//   - a file at `results/<project>/<version>/<suite>/result.json` records that
//     project, that version and that suite, so a result cannot sit in another
//     release's folder;
//   - the files beside it agree with it: the rows `report.json` counts are its rows,
//     and `verify.txt` is its attestation output, byte for byte. Under `results/`
//     both must be there. Elsewhere, as in the folder the release workflow writes,
//     each is checked when it is there.
// A result recorded before one of these rules existed is named with that rule in
// `PREDATES`, in `record-rules.mjs`, and is not held to it.

import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {dirname, join, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  countRows,
  IMAGE_NAME,
  predates,
  projectRepository,
  registerFor,
  RUN_URL,
  SUITES,
} from './record-rules.mjs';
import {validate} from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = join(here, '..', 'schemas', 'result.schema.json');

export function loadSchema() {
  return JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
}

// Where `file` sits in the ledger: `{project, version, suite}` for
// `results/<project>/<version>/<suite>/result.json`, and null for any other path.
export function ledgerPlace(file) {
  if (file === '') return null;
  const parts = resolve(file).split(sep);
  const at = parts.lastIndexOf('results');
  if (at < 0 || parts.length !== at + 5 || parts[at + 4] !== 'result.json') return null;
  const [project, version, suite] = parts.slice(at + 1, at + 4);
  return {project, version, suite};
}

// Problems with `result`, from the schema and from the rules above that need only the
// result. `file` is the path it was read from, used only to find where under
// `results/` it sits.
export function checkResult(schema, result, file = '') {
  const problems = validate(schema, result);
  if (problems.length > 0) return problems;
  if (result.rows.ran !== result.rows.passed + result.rows.failed) {
    problems.push('/rows: ran is not passed plus failed');
  }
  if (result.image.tag !== result.version) {
    problems.push('/image/tag: is not the version of the release');
  }
  if (result.image.name !== IMAGE_NAME) {
    problems.push(`/image/name: is ${result.image.name}, and a result records ${IMAGE_NAME}`);
  }
  if (!RUN_URL.test(result.run.url)) {
    problems.push(`/run/url: ${result.run.url} is not a run of this repository's workflows`);
  }
  const repository = projectRepository(result.project);
  if (result.source.repository !== repository) {
    problems.push(`/source/repository: is ${result.source.repository}, and ${result.project} is ${repository}`);
  }
  if (!Object.values(SUITES).includes(result.suite.repository)) {
    problems.push(`/suite/repository: ${result.suite.repository} is not a suite run here`);
  }
  const register = registerFor(result.project, result.version);
  if (result.register !== register && !predates(result, 'register')) {
    problems.push(`/register: is ${result.register}, and the register at the release's tag is ${register}`);
  }
  if (result.attestation.output === '' && !predates(result, 'attestation-output')) {
    problems.push('/attestation/output: is empty, and the check of the digest says what it accepted');
  }
  const place = ledgerPlace(file);
  if (place !== null) {
    if (result.project !== place.project) problems.push(`/project: is ${result.project}, and the file is under ${place.project}`);
    if (result.version !== place.version) problems.push(`/version: is ${result.version}, and the file is under ${place.version}`);
    const suite = SUITES[place.suite];
    if (suite === undefined) {
      problems.push(`the file is under ${place.suite}, which is not a suite run here`);
    } else if (result.suite.repository !== suite) {
      problems.push(`/suite/repository: is ${result.suite.repository}, and the file is under ${place.suite}, which is ${suite}`);
    }
  }
  return problems;
}

// Problems with the files beside a result. `beside` holds `report`, the parsed
// `report.json`, and `verify`, the text of `verify.txt`, each undefined when the file
// is not there. `required` says whether both must be.
export function checkBeside(result, beside, required) {
  const problems = [];
  if (beside.report === undefined) {
    if (required) problems.push('report.json: is not beside it');
  } else {
    const counted = countRows(beside.report);
    for (const key of ['ran', 'passed', 'failed', 'skipped']) {
      if (counted[key] !== result.rows[key]) {
        problems.push(`/rows/${key}: is ${result.rows[key]}, and report.json beside it counts ${counted[key]}`);
      }
    }
  }
  if (beside.verify === undefined) {
    if (required) problems.push('verify.txt: is not beside it');
  } else if (beside.verify !== result.attestation.output) {
    problems.push('/attestation/output: is not verify.txt beside it, byte for byte');
  }
  return problems;
}

function readBeside(file) {
  const path = (name) => join(dirname(file), name);
  let report;
  if (existsSync(path('report.json'))) {
    try {
      report = JSON.parse(readFileSync(path('report.json'), 'utf8'));
    } catch (error) {
      throw new Error(`report.json beside it: ${error.message}`);
    }
  }
  const verify = existsSync(path('verify.txt')) ? readFileSync(path('verify.txt'), 'utf8') : undefined;
  return {report, verify};
}

export function findResults(path) {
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
        const result = JSON.parse(readFileSync(file, 'utf8'));
        problems = checkResult(schema, result, file);
        if (problems.length === 0) problems = checkBeside(result, readBeside(file), ledgerPlace(file) !== null);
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
