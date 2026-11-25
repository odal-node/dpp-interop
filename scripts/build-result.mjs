// Builds the `result.json` of one run, and refuses to write one the schema rejects.
//
//   node scripts/build-result.mjs --out result.json \
//     --project dpp-core --version 0.25.0 --source-commit <40 hex> \
//     --image-name ghcr.io/odal-node/vc-jose-cose-suite --digest sha256:<64 hex> \
//     --suite-commit <40 hex> --run-url <https://github.com/.../actions/runs/N> \
//     --report report.json --manifest localConfig.cjs \
//     --verify-output verify.txt --verified true
//
// What it does not do is decide anything. The row counts are the suite's own report's:
// a row that passed, one that failed, one that was skipped. The date is the time the
// suite's run started, from that report. The disclosures say which features the
// project's manifest declares `false`, whose rows the suite therefore skipped. A
// result states no claim, so there is no flag here that would let one in.

import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkResult, loadSchema} from './validate-results.mjs';

// The register of each project, where its claims live and this repository makes none.
const REGISTERS = {
  'dpp-core': 'https://github.com/odal-node/dpp-core/blob/main/docs/architecture/STANDARDS.md',
};
const SUITE_REPOSITORY = 'https://github.com/w3c/vc-jose-cose-test-suite';

// The rows of a mocha JSON report: `ran` is the rows that ran, passed or failed.
export function countRows(report) {
  const passed = (report.passes ?? []).length;
  const failed = (report.failures ?? []).length;
  return {ran: passed + failed, passed, failed, skipped: (report.pending ?? []).length};
}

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

export function buildResult({project, version, sourceCommit, imageName, digest, suiteCommit, runUrl, report, manifest, verified, verifyOutput}) {
  if (!report.stats?.start) throw new Error('the report has no stats.start, so the run has no date');
  const date = new Date(report.stats.start);
  if (Number.isNaN(date.getTime())) throw new Error(`stats.start is not a date: ${report.stats.start}`);
  const rows = countRows(report);
  return {
    project,
    version,
    source: {repository: `https://github.com/odal-node/${project}`, commit: sourceCommit},
    image: {name: imageName, tag: version, digest},
    suite: {repository: SUITE_REPOSITORY, commit: suiteCommit},
    run: {url: runUrl, date: date.toISOString().replace(/\.\d+Z$/, 'Z')},
    rows,
    disclosures: disclosuresFor(manifest, rows.skipped),
    attestation: {verified, output: verifyOutput},
    register: REGISTERS[project],
  };
}

function main() {
  const options = {};
  const args = process.argv.slice(2);
  const names = ['out', 'project', 'version', 'source-commit', 'image-name', 'digest', 'suite-commit', 'run-url', 'report', 'manifest', 'verify-output', 'verified'];
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]?.replace(/^--/, '');
    if (!names.includes(name) || args[i + 1] === undefined) {
      console.error(`usage: node scripts/build-result.mjs ${names.map((n) => `--${n} <value>`).join(' ')}`);
      process.exit(2);
    }
    options[name] = args[i + 1];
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
      imageName: options['image-name'],
      digest: options.digest,
      suiteCommit: options['suite-commit'],
      runUrl: options['run-url'],
      report: JSON.parse(readFileSync(options.report, 'utf8')),
      manifest: createRequire(import.meta.url)(resolve(options.manifest)),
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
