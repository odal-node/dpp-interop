// Judges the battery documents with two programs and writes one report.
//
//   node scripts/battery-judge.mjs --configure <dir> --commission <dir> --version 1.0.0
//   node scripts/battery-judge.mjs --documents <dir> --planted <dir> --corpus <corpus.json> \
//     --validator <url> --java <results.json> --jars <jars.sha256> --rules <manifest> \
//     --version 1.0.0 --started <date-time> --out report.json
//   node scripts/battery-judge.mjs --image
//
// The first form writes the configuration of the Commission's validator: one check for
// each view, holding the Commission's own shapes and vocabularies for it. The second
// judges, once that validator answers at `--validator` and dpp-core's own judge has
// written `--java`. The third prints the validator's image, by digest.
// `scripts/battery-run.sh` runs all of it, in order.
//
// The two programs, over the same twelve documents:
//   the Commission's validator reads each document's triples and applies the shapes. Its
//   answer to a document that no rule is about is SUCCESS, so a document's type is
//   checked first, and it must refuse every mistake `battery-documents.mjs` planted;
//   dpp-core's judge applies the Commission's JSON Schemas and the same shapes with
//   other engines (`--jars` names them), and says how many nodes it judged, so a pass
//   over nothing is not a pass. It read `--corpus`, and the documents must be the ones
//   in there. Its own planted mistakes are counted here too, caught or not.
// They are not wholly independent of each other. Both read RDF with Apache Jena. What
// applies the shapes differs: TopBraid's engine in the Commission's validator, Jena's own
// in dpp-core's judge. Neither shares anything with dpp-core, which writes the documents.
//
// The report is written before the run is judged, so a run that fails keeps it.
// Exit 0: every row passed, and every planted mistake was caught, by the Commission's
// validator for the reason it was planted, or is in `KNOWN_GAPS` with its issue. Exit 1:
// not so. Exit 2: wrong arguments.

import {createHash} from 'node:crypto';
import {cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {documentsByView, LEVELS, SUBGROUPS, viewOf} from './battery-documents.mjs';
import {checkListed} from './listed-files.mjs';
import {KNOWN_GAPS, VALIDATOR} from './record-rules.mjs';

export const DOMAIN = 'battery';
const PASSPORT = '<http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://repository.product-passport.ec.europa.eu/core/vocabs/core-vocabulary#DigitalProductPassport>';
const VIEWS = SUBGROUPS.flatMap((subgroup) => LEVELS.map((level) => viewOf({subgroup, level})));

// The shapes of a view, as paths in the Commission's release. A restricted view is
// judged by its own shapes and the common ones, since such a document is a fragment that
// carries no core data; the public view adds the core shapes.
export function shapesOf(view, version) {
  const [subgroup, level] = view.split('.');
  return [
    ...(level === 'pub' ? [`core/${version}/shapes/core-shapes.ttl`] : []),
    `core/${version}/shapes/common-shapes.ttl`,
    `product/batteries/${version}/shapes/${level}-batteries-shapes.ttl`,
    `product/batteries/subgroup/${subgroup}/${version}/shapes/${level}-${subgroup}-shapes.ttl`,
  ];
}

// The validator's configuration file. The shapes check values against the Commission's
// code lists, so its vocabularies are loaded with them.
export const configuration = (version, vocabularies) =>
  [
    `validator.type = ${VIEWS.join(', ')}`,
    'validator.channels = rest_api',
    ...VIEWS.flatMap((view) => [
      `validator.typeLabel.${view} = European Commission, release ${version}, ${view}`,
      `validator.shaclFile.${view} = ${[...shapesOf(view, version), ...vocabularies].join(', ')}`,
    ]),
    '',
  ].join('\n');

function configure(dir, commission, version) {
  const files = readdirSync(commission, {recursive: true, withFileTypes: true})
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ttl'))
    .map((entry) => relative(commission, join(entry.parentPath, entry.name)))
    .sort();
  const vocabularies = files.filter((file) => file.includes('/vocabs/'));
  if (vocabularies.length === 0) throw new Error(`no vocabulary under ${commission}`);
  for (const file of new Set([...VIEWS.flatMap((view) => shapesOf(view, version)), ...vocabularies])) {
    mkdirSync(dirname(join(dir, DOMAIN, file)), {recursive: true});
    cpSync(join(commission, file), join(dir, DOMAIN, file));
  }
  writeFileSync(join(dir, DOMAIN, 'config.properties'), configuration(version, vocabularies));
}

// The message ids of the Commission's shapes in an answer of its validator.
export const messageIds = (answer) =>
  [...new Set(JSON.stringify(answer.reports ?? {}).match(/SEM-(?:BAT-)?MSG-[0-9]+/g) ?? [])].sort();

// Whether a document in N-Triples is a passport at all. The shapes are only about one.
export const isPassport = (triples) => triples.includes(PASSPORT);

// The validator's rows and planted mistakes. `ask(view, triples)` returns its answer.
export async function judgeWithValidator({documents, planted, ask}) {
  const rows = [];
  for (const {view, triples} of documents) {
    const answer = isPassport(triples) ? await ask(view, triples) : {result: 'NOT A PASSPORT'};
    rows.push({
      name: `${VALIDATOR.name}: ${view}`,
      status: answer.result === 'SUCCESS' && answer.counters?.nrOfErrors === 0 ? 'passed' : 'failed',
      answer: answer.result,
      messages: messageIds(answer),
    });
  }
  const mistakes = [];
  for (const {view, mistake, expect, triples} of planted) {
    const answer = await ask(view, triples);
    const messages = messageIds(answer);
    mistakes.push({name: `${VALIDATOR.name}: ${mistake} in ${view}`, caught: answer.result === 'FAILURE' && messages.includes(expect), expect, answer: answer.result, messages});
  }
  return {rows, planted: mistakes};
}

// dpp-core's judge writes one observation for each check it made, by id. `v1` is the
// JSON Schemas and `v2` the shapes; `projection` is these documents, and `negative` its
// own planted mistakes. What else it observes is not about these documents.
const JAVA = {
  v1: {program: 'json-schema-validator', passes: ({verdict}) => verdict === 'VALID', catches: ({verdict}) => verdict === 'INVALID'},
  v2: {program: 'jena-shacl', passes: ({verdict, focusNodes}) => verdict === 'CONFORMS' && focusNodes > 0, catches: ({verdict}) => verdict === 'VIOLATIONS'},
};
export function judgeWithCore(observations) {
  const rows = [];
  const planted = [];
  for (const [gate, {program, passes, catches}] of Object.entries(JAVA)) {
    for (const view of VIEWS) {
      const observed = observations[`${gate}/projection/${view.replace('.', '/')}`];
      if (observed === undefined) throw new Error(`dpp-core's judge made no ${gate} check of ${view}`);
      rows.push({name: `${program}: ${view}`, status: passes(observed) ? 'passed' : 'failed', answer: observed.verdict, ...(observed.focusNodes === undefined ? {} : {judgedNodes: observed.focusNodes})});
    }
    const mistakes = Object.entries(observations).filter(([id]) => id.startsWith(`${gate}/negative/`));
    if (mistakes.length === 0) throw new Error(`dpp-core's judge planted no mistake for ${gate}`);
    for (const [id, observed] of mistakes) {
      planted.push({name: `${program}: ${id.slice(`${gate}/negative/`.length)}`, caught: catches(observed), answer: observed.verdict});
    }
  }
  return {rows, planted};
}

// The engines of dpp-core's judge, by the sha256 of each jar it checked before it ran.
export function enginesOf(jars) {
  return Object.values(JAVA).map(({program}) => {
    const match = jars.match(new RegExp(`^([0-9a-f]{64}) \\*${program}-([0-9.]+)\\.jar$`, 'm'));
    if (match === null) throw new Error(`dpp-core's list of jars names no ${program}`);
    return {name: program, version: match[2], sha256: match[1]};
  });
}

// The planted mistakes, each one that got through with the issue that tracks it.
export const withIssues = (planted, gaps = KNOWN_GAPS) =>
  planted.map((mistake) => (mistake.caught || gaps[mistake.name] === undefined ? mistake : {...mistake, issue: gaps[mistake.name]}));

// What is wrong with a finished report: a row that did not pass, a planted mistake that
// got through with no issue to track it, and an entry of `KNOWN_GAPS` that is out of date.
export function problemsOf({rows, planted}, gaps = KNOWN_GAPS) {
  const problems = rows
    .filter(({status}) => status !== 'passed')
    .map(({name, answer, messages = []}) => `${name}: ${answer} ${messages.join(' ')}`.trim());
  for (const {name, caught, answer, expect} of planted) {
    if (!caught && gaps[name] === undefined) {
      problems.push(`${name}: ${answer}${expect === undefined ? '' : `, and ${expect} was planted`}. File an issue and name it in KNOWN_GAPS`);
    }
    if (caught && gaps[name] !== undefined) problems.push(`${name}: is caught now. Take it out of KNOWN_GAPS, and see ${gaps[name]}`);
  }
  for (const [name, issue] of Object.entries(gaps)) {
    if (!planted.some((mistake) => mistake.name === name)) problems.push(`${name}: is in KNOWN_GAPS, and nobody planted it. See ${issue}`);
  }
  return problems;
}

function readDocuments(dir, corpus) {
  const listed = checkListed(dir, 'documents.json');
  if (listed.length > 0) throw new Error(listed.join('; '));
  const manifest = JSON.parse(readFileSync(join(dir, 'documents.json'), 'utf8'));
  const inCorpus = documentsByView(corpus);
  return manifest.documents.map(({view, files}) => {
    const read = (kind) => readFileSync(join(dir, files.find(({file}) => file.endsWith(`.${kind}`)).file), 'utf8');
    if (!isDeepStrictEqual(JSON.parse(read('json')), inCorpus.get(view))) {
      throw new Error(`the document of ${view} is not the one in the corpus dpp-core's judge read`);
    }
    return {view, triples: read('nt')};
  });
}

const asker = (url) => async (view, triples) => {
  const response = await fetch(`${url}/shacl/${DOMAIN}/api/validate`, {
    method: 'POST',
    headers: {'content-type': 'application/json', accept: 'application/json'},
    body: JSON.stringify({
      contentToValidate: Buffer.from(triples).toString('base64'),
      embeddingMethod: 'BASE64',
      validationType: view,
      contentSyntax: 'application/n-triples',
      reportSyntax: 'application/json',
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`the validator answered ${response.status} for ${view}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
};

const FORMS = {
  configure: ['configure', 'commission', 'version'],
  judge: ['documents', 'planted', 'corpus', 'validator', 'java', 'jars', 'rules', 'version', 'started', 'out'],
};

async function judge(options) {
  const text = (path) => readFileSync(path, 'utf8');
  const documents = readDocuments(options.documents, JSON.parse(text(options.corpus)));
  const planted = JSON.parse(text(join(options.planted, 'planted.json'))).map((entry) => ({...entry, triples: text(join(options.planted, entry.file))}));
  const theirs = await judgeWithValidator({documents, planted, ask: asker(options.validator)});
  const cores = judgeWithCore(JSON.parse(text(options.java)).observations);
  const report = {
    startedAt: options.started,
    rules: {
      name: 'DPP Registry - Semantic Data Artifacts',
      publisher: 'European Commission',
      version: options.version,
      sha256: createHash('sha256').update(readFileSync(options.rules)).digest('hex'),
    },
    programs: [
      {name: VALIDATOR.name, version: VALIDATOR.version, sha256: VALIDATOR.digest.replace('sha256:', '')},
      ...enginesOf(text(options.jars)),
    ],
    rows: [...theirs.rows, ...cores.rows],
    planted: withIssues([...theirs.planted, ...cores.planted]),
  };
  writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
  const caught = report.planted.filter((mistake) => mistake.caught).length;
  console.log(`battery-judge: ${report.rows.filter(({status}) => status === 'passed').length} of ${report.rows.length} rows passed, and ${caught} of ${report.planted.length} planted mistakes were caught`);
  for (const {name, issue} of report.planted.filter((mistake) => !mistake.caught)) console.log(`battery-judge: not caught: ${name} (${issue ?? 'no issue'})`);
  const problems = problemsOf(report);
  for (const problem of problems) console.error(`battery-judge: ${problem}`);
  return problems.length === 0;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--image') {
    console.log(`${VALIDATOR.name}@${VALIDATOR.digest}`);
    return;
  }
  const options = {};
  for (let i = 0; i < args.length; i += 2) options[args[i].replace(/^--/, '')] = args[i + 1];
  const form = Object.keys(FORMS).find((name) => isDeepStrictEqual([...FORMS[name]].sort(), Object.keys(options).sort()));
  if (form === undefined || Object.values(options).includes(undefined)) {
    console.error('usage: node scripts/battery-judge.mjs --image');
    for (const names of Object.values(FORMS)) console.error(`       node scripts/battery-judge.mjs ${names.map((name) => `--${name} <value>`).join(' ')}`);
    process.exit(2);
  }
  try {
    if (form === 'configure') configure(options.configure, options.commission, options.version);
    else if (!(await judge(options))) process.exit(1);
  } catch (error) {
    console.error(`battery-judge: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
