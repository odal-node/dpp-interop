// The verdict of a run, in the form the release workflow signs it: the predicate of an
// in-toto test-result attestation (VERDICT_TYPE in `record-rules.mjs`). Its subject is
// what the run judged, the image or the documents.
//
//   node scripts/verdict.mjs --out verdict.json --suite did \
//     --project dpp-core --version 0.26.0 --source-commit <40 hex> \
//     --suite-commit <40 hex> --run-url <https://github.com/.../actions/runs/N> \
//     --report report.json
//
//   node scripts/verdict.mjs --signed answer.json --result <folder>/result.json
//
// The first form writes the predicate. The second reads what `gh attestation verify
// --format json` accepted, and fails unless one of the signed verdicts is the verdict
// of that result and of the `report.json` beside it.
//
// Build provenance says where the subject came from. The verdict says what the suite
// answered: which release, which suite at which commit, each row that passed, and the
// sha256 of the suite's report. It is made from nothing but what a result records, so
// anybody can make it again from the result's folder and compare. The signature says
// that this repository's release workflow wrote it, and no more than that: the report
// comes from the job that runs the suite's code, as the recorded result does.
//
// Exit 0: written, or signed. Exit 1: it is not. Exit 2: wrong arguments.

import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {countRows, judgeOf, projectRepository, rowNames, suiteFolder, SUITES} from './record-rules.mjs';

// `configuration` names what decided the run: the suite, and the project's release,
// whose checkout holds the checker, the harness and the pin of the suite. A judge adds
// its rules and each of its programs, by their sha256. The format
// has no member for the report, and none for rows that were skipped, so
// `odalNodeReport` is an extension field, which the in-toto framework allows.
export function buildVerdict({project, version, sourceCommit, suite, suiteCommit, runUrl, report}) {
  if (SUITES[suite] === undefined) throw new Error(`${suite} is not a suite run here`);
  const parsed = JSON.parse(report.toString('utf8'));
  const rows = countRows(parsed, suite);
  if (rows.ran === 0) throw new Error('no row ran, so there is no verdict to sign');
  const {judge, planted} = judgeOf(parsed, suite) ?? {};
  if (rows.failed > 0) throw new Error(`${rows.failed} row(s) failed, and only a run in which none failed is recorded`);
  return {
    result: 'PASSED',
    configuration: [
      {name: suite, uri: SUITES[suite], digest: {gitCommit: suiteCommit}},
      {name: `${project} ${version}`, uri: projectRepository(project), digest: {gitCommit: sourceCommit}},
      ...(judge === undefined ? [] : [judge.rules, ...judge.programs].map(({name, version: release, sha256}) => ({name: `${name} ${release}`, digest: {sha256}}))),
    ],
    url: runUrl,
    passedTests: rowNames(parsed, suite).passed,
    warnedTests: [],
    failedTests: [],
    odalNodeReport: {name: 'report.json', digest: {sha256: createHash('sha256').update(report).digest('hex')}, rows, ...(planted === undefined ? {} : {planted})},
  };
}

// The verdict of a recorded result, from the result and the bytes of its report.
export const verdictOf = (result, report) =>
  buildVerdict({
    project: result.project,
    version: result.version,
    sourceCommit: result.source.commit,
    suite: suiteFolder(result.suite.repository),
    suiteCommit: result.suite.commit,
    runUrl: result.run.url,
    report,
  });

// Whether `answer`, the parsed JSON of `gh attestation verify`, holds `verdict`. One
// subject can carry several: a release that was run again signs one more.
export function isSigned(answer, verdict) {
  if (!Array.isArray(answer)) throw new Error('gh attestation verify returned no list of attestations');
  return answer.some((entry) => isDeepStrictEqual(entry?.verificationResult?.statement?.predicate, verdict));
}

const WRITE = ['out', 'suite', 'project', 'version', 'source-commit', 'suite-commit', 'run-url', 'report'];
const CHECK = ['signed', 'result'];

function main() {
  const options = {};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) options[args[i].replace(/^--/, '')] = args[i + 1];
  const given = Object.keys(options).sort();
  const names = [WRITE, CHECK].find((wanted) => isDeepStrictEqual([...wanted].sort(), given));
  if (names === undefined || Object.values(options).includes(undefined)) {
    for (const wanted of [WRITE, CHECK]) console.error(`usage: node scripts/verdict.mjs ${wanted.map((name) => `--${name} <value>`).join(' ')}`);
    process.exit(2);
  }
  try {
    if (names === CHECK) {
      const result = JSON.parse(readFileSync(options.result, 'utf8'));
      const verdict = verdictOf(result, readFileSync(join(dirname(options.result), 'report.json')));
      if (!isSigned(JSON.parse(readFileSync(options.signed, 'utf8')), verdict)) {
        throw new Error(`none of the signed verdicts is the one of ${options.result} and the report beside it`);
      }
      console.log(`verdict: the verdict of ${options.result} is signed`);
      return;
    }
    const verdict = buildVerdict({
      project: options.project,
      version: options.version,
      sourceCommit: options['source-commit'],
      suite: options.suite,
      suiteCommit: options['suite-commit'],
      runUrl: options['run-url'],
      report: readFileSync(options.report),
    });
    writeFileSync(options.out, `${JSON.stringify(verdict, null, 2)}\n`);
    console.log(`verdict: wrote ${options.out}`);
  } catch (error) {
    console.error(`verdict: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
