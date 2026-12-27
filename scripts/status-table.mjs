// Generates the recorded results that README.md shows under "## Results": for each
// question in `results/segments.json`, a table of the results that answer it.
//
//   node scripts/status-table.mjs                       print the tables
//   node scripts/status-table.mjs --check README.md     exit 1 unless the README holds them
//   node scripts/status-table.mjs --write README.md     put the tables in the README
//   options: --results <dir>   the results directory (default `results`)
//
// They sit between two comment markers in the README. Each result is read from
// `<project>/<version>/<suite>/result.json` under the results directory and must pass the
// checks of validate-results.mjs, so no table shows a row the validator refuses.
// Rows are ordered by project, then newest version first, then suite.

import {existsSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compareVersions} from './ledger-check.mjs';
import {KINDS, SUITES} from './record-rules.mjs';
import {loadSegments} from './segments.mjs';
import {checkResult, loadSchema} from './validate-results.mjs';

export const START = '<!-- results:start -->';
export const END = '<!-- results:end -->';

const SUITE_FOLDER = /^[a-z0-9-]+$/;

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const directories = (path) =>
  readdirSync(path, {withFileTypes: true})
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort(byText);

// Every result under `resultsDir`, read and checked, in the order a table lists them.
// A missing directory is an empty ledger. A result that is unreadable or that the
// validator refuses stops the run, so no table is written from bad data.
export function collect(resultsDir) {
  if (!existsSync(resultsDir)) return [];
  const schema = loadSchema();
  const rows = [];
  for (const project of directories(resultsDir)) {
    for (const version of directories(join(resultsDir, project))) {
      for (const suite of directories(join(resultsDir, project, version))) {
        const file = join(resultsDir, project, version, suite, 'result.json');
        if (!existsSync(file)) continue;
        if (!SUITE_FOLDER.test(suite)) throw new Error(`${file}: the suite folder name is not lowercase words and hyphens`);
        let result;
        try {
          result = JSON.parse(readFileSync(file, 'utf8'));
        } catch (error) {
          throw new Error(`${file}: not readable as JSON: ${error.message}`);
        }
        const problems = checkResult(schema, result, file);
        if (problems.length > 0) throw new Error(problems.map((problem) => `${file}: ${problem}`).join('\n'));
        rows.push({project, version, suite, result});
      }
    }
  }
  return rows.sort(
    (a, b) => byText(a.project, b.project) || compareVersions(b.version, a.version) || byText(a.suite, b.suite),
  );
}

const short = (hex) => hex.slice(0, 12);
const day = (iso) => new Date(iso).toISOString().slice(0, 10);

// What a pass means, by the kind of check, and the column that kind's table names it in.
const KIND_TEXT = {
  suite: {column: 'Suite', says: 'Their tests, our release: someone else wrote each row and the verdict it expects.'},
  judge: {column: 'Judge', says: 'Their program accepted our documents. We chose the documents.'},
};

// One table of results of one kind. A judge's says which rules were applied, and how
// many planted mistakes were caught.
function table(kind, rows) {
  const judge = kind === 'judge';
  const columns = ['Project', 'Version', KIND_TEXT[kind].column, ...(judge ? ['Rules'] : []), 'Rows', ...(judge ? ['Planted mistakes caught'] : []), 'Artifact', 'Run date', 'Folder'];
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [
    line(columns),
    line(columns.map(() => '---')),
    ...rows.map(({project, version, suite, result}) => {
      const folder = `results/${project}/${version}/${suite}`;
      const {ran, passed, skipped} = result.rows;
      // The attested subject: the image by its digest, or the documents by their sha256.
      const artifact =
        result.image !== undefined
          ? `image \`sha256:${short(result.image.digest.replace(/^sha256:/, ''))}\``
          : `documents \`sha256:${short(result.documents.sha256)}\``;
      return line([
        project,
        version,
        `${suite} (\`${short(result.suite.commit)}\`)`,
        ...(judge ? [`release ${result.judge.rules.version}`] : []),
        `${passed}/${ran} (skipped ${skipped})`,
        ...(judge ? [`${result.planted.caught}/${result.planted.tried}`] : []),
        artifact,
        day(result.run.date),
        `[${folder}](${folder}/)`,
      ]);
    }),
  ].join('\n');
}

// The Markdown that goes between the markers: each question, what a pass shows and does
// not show, and its results, one table for each kind of check. A check with no result
// yet is named, so an empty answer is not mistaken for a missing one.
export function renderSegments(rows, segments = loadSegments(), kinds = KINDS) {
  return segments
    .flatMap(({question, shows, doesNotShow, checkItYourself, checks}) => {
      const blocks = [`### ${question}`, `**A pass shows:** ${shows}`, `**It does not show:** ${doesNotShow}`];
      for (const kind of Object.keys(KIND_TEXT)) {
        const ofKind = checks.filter((check) => kinds[check] === kind);
        if (ofKind.length === 0) continue;
        blocks.push(KIND_TEXT[kind].says);
        const recorded = rows.filter(({suite}) => ofKind.includes(suite));
        if (recorded.length > 0) blocks.push(table(kind, recorded));
        const waiting = ofKind.filter((check) => !recorded.some(({suite}) => suite === check));
        if (waiting.length > 0) blocks.push(`No result yet: ${waiting.map((check) => `[${check}](${SUITES[check]})`).join(', ')}.`);
      }
      if (checkItYourself !== undefined) blocks.push(`**Check it yourself:** ${checkItYourself}`);
      return blocks;
    })
    .join('\n\n');
}

const count = (text, marker) => text.split(marker).length - 1;

// The README with the text between its markers replaced by `body`. The markers must each
// be there exactly once, start before end.
export function splice(readme, body) {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (count(readme, START) !== 1 || count(readme, END) !== 1 || end < start) {
    throw new Error(`the README must hold ${START} and then ${END}, once each`);
  }
  return `${readme.slice(0, start + START.length)}\n${body}\n${readme.slice(end)}`;
}

const USAGE = 'usage: node scripts/status-table.mjs [--results <dir>] [--check <README> | --write <README>]';

function main(args) {
  const options = {results: 'results', check: null, write: null};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    if (!['--results', '--check', '--write'].includes(name) || args[i + 1] === undefined) {
      console.error(USAGE);
      process.exit(2);
    }
    options[name.slice(2)] = args[i + 1];
  }
  if (options.check !== null && options.write !== null) {
    console.error(USAGE);
    process.exit(2);
  }

  let body;
  try {
    body = renderSegments(collect(options.results));
  } catch (error) {
    console.error(`status-table: ${error.message}`);
    process.exit(1);
  }

  const readmePath = options.check ?? options.write;
  if (readmePath === null) {
    console.log(body);
    return;
  }

  let readme;
  let updated;
  try {
    readme = readFileSync(readmePath, 'utf8');
    updated = splice(readme, body);
  } catch (error) {
    console.error(`status-table: ${readmePath}: ${error.message}`);
    process.exit(1);
  }

  if (options.write !== null) {
    writeFileSync(readmePath, updated);
    console.log(`status-table: ${readmePath} now holds the table of the results in ${options.results}`);
    return;
  }
  if (updated !== readme) {
    console.error(
      `status-table: ${readmePath}: the results table between the markers is out of date with ${options.results}/. ` +
        `Run node scripts/status-table.mjs --write ${readmePath}`,
    );
    process.exit(1);
  }
  console.log(`status-table: the results table in ${readmePath} matches ${options.results}/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
