// Builds the `result.json` of one run, and refuses to write one the schema rejects.
//
//   node scripts/build-result.mjs --out result.json --suite vc-jose-cose \
//     --project dpp-core --version 0.25.0 --source-commit <40 hex> \
//     --image-name ghcr.io/odal-node/vc-jose-cose-suite --digest sha256:<64 hex> \
//     --manifest localConfig.cjs \
//     --suite-commit <40 hex> --run-url <https://github.com/.../actions/runs/N> \
//     --report report.json --verify-output verify.txt --verified true
//
//   node scripts/build-result.mjs --out result.json --suite did \
//     --project dpp-core --version 0.26.0 --source-commit <40 hex> \
//     --documents implementation.json \
//     --suite-commit <40 hex> --run-url <https://github.com/.../actions/runs/N> \
//     --report report.json --verify-output verify.txt --verified true
//
//   node scripts/build-result.mjs --out result.json --suite battery \
//     ... as for `did`, with `--documents documents.json`
//
// The suite decides the subject (`SUBJECTS`): an image, named by its digest, or the
// documents the release produced, named by the file beside the result and its sha256.
//
// What it does not do is decide anything. The row counts are the suite's own report's:
// a row that passed, one that failed, one that was skipped. The date is the time the
// suite's run started, from that report. The disclosures say what the run left out:
// for the VC-JOSE-COSE suite, which features the project's manifest declares `false`,
// whose rows the suite therefore skipped; for the DID suite, that only its document
// suites ran; for the battery judge, which release of the rules was applied, that the
// batteries are made up, and each planted mistake a program let through. A result states no claim, so there is no flag here that would let one in.

import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {basename, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {countRows, judgeOf, KINDS, projectRepository, registerFor, runStart, SUBJECTS, SUITES} from './record-rules.mjs';
import {checkResult, loadSchema} from './validate-results.mjs';

export {countRows};

// One statement for each feature the manifest declares false, and one for skipped rows
// that no feature accounts for.
export function disclosuresFor(manifest, skipped) {
  const features = (manifest.implementations ?? []).flatMap((implementation) =>
    Object.entries(implementation['jose-cose']?.features ?? {})
      .filter(([, on]) => on === false)
      .map(([name]) => name),
  );
  const statements = features.map((name) => `Feature ${name} is declared false in the harness manifest, so the suite skipped its rows.`);
  if (skipped > 0 && features.length === 0) statements.push(`The suite skipped ${skipped} row(s), and no feature is declared false.`);
  return statements;
}

// The DID suite's own statement of what a run left out. dpp-core's checker runs the
// suite's two test suites about documents, over the documents the release produced.
export const DID_DISCLOSURE =
  "Only the suite's did-core-properties and did-production test suites ran, over the DID documents the release produced: no DID resolution and no DID method was tested.";

export function didDisclosures(skipped) {
  const statements = [DID_DISCLOSURE];
  if (skipped > 0) statements.push(`The suite skipped ${skipped} row(s).`);
  return statements;
}

// Releases of the Commission's battery model that were replaced, and what to say of a
// result judged against one. It is the first thing such a result says.
export const REPLACED = {
  '1.0.0': 'The European Commission replaced this release of its model with release 2.0.0 on 18 December 2026.',
};

// What a judge's result must say before anybody reads its rows as more than they are.
export function judgeDisclosures(report) {
  const {name, publisher, version} = report.rules;
  return [
    `The rules are the ${publisher}'s "${name}", release ${version}, which dpp-core pins.${REPLACED[version] === undefined ? '' : ` ${REPLACED[version]}`}`,
    'We chose the documents. They are of made-up batteries, one for each kind of battery and each access level.',
    ...report.planted.filter(({caught}) => !caught).map(({name, issue}) => `One planted mistake was not caught: ${name}.${issue === undefined ? '' : ` It is tracked in ${issue}`}`),
  ];
}

// `documents` is `{file, bytes}`: the file's name beside the result, and its bytes.
export function buildResult({project, version, sourceCommit, suite = 'vc-jose-cose', imageName, digest, documents, suiteCommit, runUrl, report, manifest, verified, verifyOutput}) {
  if (SUITES[suite] === undefined) throw new Error(`${suite} is not a suite run here`);
  const start = runStart(report, suite);
  if (!start) throw new Error('the report does not say when the run started, so the run has no date');
  const date = new Date(start);
  if (Number.isNaN(date.getTime())) throw new Error(`the run's start is not a date: ${start}`);
  const rows = countRows(report, suite);
  const disclosures = () => {
    if (KINDS[suite] === 'judge') return judgeDisclosures(report);
    return suite === 'did' ? didDisclosures(rows.skipped) : disclosuresFor(manifest, rows.skipped);
  };
  const subject =
    SUBJECTS[suite] === 'image'
      ? {image: {name: imageName, tag: version, digest}}
      : {documents: {file: documents.file, sha256: createHash('sha256').update(documents.bytes).digest('hex')}};
  return {
    project,
    version,
    source: {repository: projectRepository(project), commit: sourceCommit},
    ...subject,
    suite: {repository: SUITES[suite], commit: suiteCommit},
    run: {url: runUrl, date: date.toISOString().replace(/\.\d+Z$/, 'Z')},
    rows,
    ...judgeOf(report, suite),
    disclosures: disclosures(),
    attestation: {verified, output: verifyOutput},
    register: registerFor(project, version),
  };
}

function main() {
  const options = {};
  const args = process.argv.slice(2);
  const common = ['out', 'suite', 'project', 'version', 'source-commit', 'suite-commit', 'run-url', 'report', 'verify-output', 'verified'];
  const bySubject = {image: ['image-name', 'digest', 'manifest'], documents: ['documents']};
  const all = [...common, ...bySubject.image, ...bySubject.documents];
  const usage = () => {
    console.error(`usage: node scripts/build-result.mjs ${common.map((n) => `--${n} <value>`).join(' ')} (${Object.values(bySubject).map((names) => names.map((n) => `--${n} <value>`).join(' ')).join(' | ')})`);
    process.exit(2);
  };
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]?.replace(/^--/, '');
    if (!all.includes(name) || args[i + 1] === undefined) usage();
    options[name] = args[i + 1];
  }
  const subject = SUBJECTS[options.suite];
  if (subject === undefined) {
    console.error(`build-result: --suite is one of ${Object.keys(SUBJECTS).join(', ')}`);
    process.exit(2);
  }
  const names = [...common, ...bySubject[subject]];
  for (const name of all) {
    if (options[name] !== undefined && !names.includes(name)) {
      console.error(`build-result: --${name} is not used for the ${options.suite} suite`);
      process.exit(2);
    }
  }
  for (const name of names) {
    if (options[name] === undefined) {
      console.error(`build-result: --${name} is required`);
      process.exit(2);
    }
  }
  if (!['true', 'false'].includes(options.verified)) {
    console.error('build-result: --verified is true or false');
    process.exit(2);
  }
  try {
    const result = buildResult({
      project: options.project,
      version: options.version,
      sourceCommit: options['source-commit'],
      suite: options.suite,
      imageName: options['image-name'],
      digest: options.digest,
      documents: subject === 'documents' ? {file: basename(options.documents), bytes: readFileSync(options.documents)} : undefined,
      suiteCommit: options['suite-commit'],
      runUrl: options['run-url'],
      report: JSON.parse(readFileSync(options.report, 'utf8')),
      manifest: subject === 'image' ? createRequire(import.meta.url)(resolve(options.manifest)) : undefined,
      verified: options.verified === 'true',
      verifyOutput: readFileSync(options['verify-output'], 'utf8'),
    });
    const problems = checkResult(loadSchema(), result);
    if (problems.length > 0) {
      for (const problem of problems) console.error(`build-result: ${problem}`);
      process.exit(1);
    }
    writeFileSync(options.out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`build-result: wrote ${options.out}`);
  } catch (error) {
    console.error(`build-result: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
