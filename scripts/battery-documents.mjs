// Writes the battery documents a dpp-core release produces, and the planted mistakes the
// judges must catch.
//
//   node scripts/battery-documents.mjs --corpus <corpus.json> --commission <dir> \
//     --version 1.0.0 --triples <program> --documents <dir> --planted <dir>
//
// `--corpus` is the file dpp-core's `jsonld_oracle_corpus` test writes. Its `projections`
// are the documents: for each kind of battery the Commission's model names, one for the
// public view and one for each restricted view. `--commission` is the Commission's release
// as dpp-core's `fetch-inputs.sh` fetched it, held to dpp-core's own list of hashes, and
// `--version` is the release that list is of. `--triples` is the program `tools/triples`
// builds, which reads one JSON-LD document and writes it as N-Triples.
//
// Written under `--documents`:
//   documents.json      names every file below with its sha256, so that one attestation
//                       of this file covers them all (`listed-files.mjs` checks it);
//   documents/*.json    the document as dpp-core wrote it, numbers as they were written;
//   documents/*.nt      the same as N-Triples, which a validator reads as it is.
// The N-Triples are made with the Commission's own context. That context is EUPL-1.2 and
// this repository is Apache-2.0, so it is read here and never written out: the triples
// carry none of it.
//
// Under `--planted`, each mistake as N-Triples, and `planted.json`, which says what was
// done to which document and which of the Commission's message ids must come back.

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, normalize} from 'node:path';
import {pathToFileURL} from 'node:url';

export const SUBGROUPS = ['evb', 'ind', 'lmt'];
export const LEVELS = ['pub', 'res1', 'res2', 'res3'];

// The view a document is judged as, and the name of its check on the EU's
// Interoperability Test Bed. The Test Bed holds release 1.0.0 only: when dpp-core moves to
// a later release, look there before the README sends anybody to it.
export const viewOf = ({subgroup, level}) => `${subgroup}.${level}`;
export const testBedCheck = (view, version) => `x.eu-dpp-${version}.${view}`;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// JSON text with each number as it was written: `100.0` stays `100.0`.
export const parseExact = (text) =>
  JSON.parse(text, (key, value, {source}) => (typeof value === 'number' ? JSON.rawJSON(source) : value));

// The context of a file and every one it imports, as one object, and the type the file
// gives a passport. As JSON-LD 1.1 defines `@import`, the importing context's terms win.
export function readContext(file, read = (path) => JSON.parse(readFileSync(path, 'utf8'))) {
  const {'@context': context, '@type': type} = read(file);
  const {'@import': imported, ...own} = context;
  if (imported === undefined) return {context: own, type};
  return {context: {...readContext(normalize(join(dirname(file), imported)), read).context, ...own}, type};
}

export const contextFile = (commission, version, subgroup) =>
  join(commission, 'product', 'batteries', 'subgroup', subgroup, version, 'contexts', `${subgroup}-context.jsonld`);

// A plain document as JSON-LD: the Commission's context and type, then the document.
export function frame({context, type}, document) {
  const {'@context': ignored, ...members} = document;
  return {'@context': context, '@type': type, ...members};
}

const WASTE = 'wasteBatteryPreventionManagementInfo';
const without = (member) => (document) => {
  if (document[member] === undefined) throw new Error(`the document has no ${member} to remove`);
  const {[member]: removed, ...rest} = document;
  return rest;
};
const wasteAs = (change) => (document) => {
  if (typeof document[WASTE] !== 'object') throw new Error(`the document has no ${WASTE}`);
  return {...document, [WASTE]: change(document[WASTE])};
};

// Each mistake: the documents it is made in, what it does, and the message id the
// Commission's shapes give for it. dpp-core's own judge plants the same ones.
export const MISTAKES = [
  {name: 'no-content-specification-ids', views: SUBGROUPS.map((s) => `${s}.pub`), change: without('contentSpecificationIds'), expect: 'SEM-MSG-009'},
  {name: 'no-content-specification-ids', views: ['ind.res1'], change: without('contentSpecificationIds'), expect: 'SEM-MSG-009'},
  {name: 'waste-information-one-item', views: SUBGROUPS.map((s) => `${s}.pub`), change: wasteAs((items) => Object.fromEntries(Object.entries(items).slice(0, 1))), expect: 'SEM-BAT-MSG-046'},
  {name: 'waste-information-as-text', views: ['ind.pub'], change: wasteAs(() => 'one text'), expect: 'SEM-BAT-MSG-046'},
  {name: 'no-self-discharging-rate', views: ['lmt.res3'], change: without('selfDischargingRateSet'), expect: 'SEM-BAT-MSG-078'},
];

// The twelve documents of the corpus by view, refused unless each view is there once.
export function documentsByView(corpus) {
  const found = new Map();
  for (const projection of corpus.projections ?? []) {
    const view = viewOf(projection);
    if (found.has(view)) throw new Error(`the corpus has two documents for ${view}`);
    found.set(view, projection.document);
  }
  const wanted = SUBGROUPS.flatMap((subgroup) => LEVELS.map((level) => viewOf({subgroup, level})));
  const missing = wanted.filter((view) => !found.has(view));
  const extra = [...found.keys()].filter((view) => !wanted.includes(view));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`the corpus must hold one document for each view: missing ${missing.join(', ') || 'none'}, unknown ${extra.join(', ') || 'none'}`);
  }
  return new Map(wanted.map((view) => [view, found.get(view)]));
}

// Everything to write, as `{documents, planted}`, each a map from a path to its text.
// `toTriples(jsonld)` turns one JSON-LD document into N-Triples.
export function produce({corpusText, version, contextOf, toTriples}) {
  const exact = documentsByView(parseExact(corpusText));
  const plain = documentsByView(JSON.parse(corpusText));
  const triples = (view, document) => toTriples(frame(contextOf(view.split('.')[0]), document));

  const documents = {};
  const listed = [];
  for (const view of plain.keys()) {
    const name = `documents/${view.replace('.', '-')}`;
    documents[`${name}.json`] = `${JSON.stringify(exact.get(view), null, 2)}\n`;
    documents[`${name}.nt`] = triples(view, plain.get(view));
    listed.push({
      view,
      testBed: testBedCheck(view, version),
      files: ['json', 'nt'].map((kind) => ({file: `${name}.${kind}`, sha256: sha256(documents[`${name}.${kind}`])})),
    });
  }
  documents['documents.json'] = `${JSON.stringify({model: {name: 'DPP Registry - Semantic Data Artifacts', publisher: 'European Commission', version}, documents: listed}, null, 2)}\n`;

  const planted = {};
  const mistakes = [];
  for (const {name, views, change, expect} of MISTAKES) {
    for (const view of views) {
      const file = `${view.replace('.', '-')}-${name}.nt`;
      planted[file] = triples(view, change(plain.get(view)));
      mistakes.push({file, view, mistake: name, expect});
    }
  }
  planted['planted.json'] = `${JSON.stringify(mistakes, null, 2)}\n`;
  return {documents, planted};
}

// N-Triples of a document through `program`, which fetches nothing.
const converter = (program) => (document) => {
  const result = spawnSync(program, {input: JSON.stringify(document), encoding: 'utf8'});
  if (result.error) throw new Error(`cannot run ${program}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return result.stdout;
};

function write(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), {recursive: true});
    writeFileSync(join(dir, path), text);
  }
}

const NAMES = ['corpus', 'commission', 'version', 'triples', 'documents', 'planted'];

function main() {
  const options = {};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) options[args[i].replace(/^--/, '')] = args[i + 1];
  if (NAMES.some((name) => !options[name]) || Object.keys(options).length !== NAMES.length) {
    console.error(`usage: node scripts/battery-documents.mjs ${NAMES.map((name) => `--${name} <value>`).join(' ')}`);
    process.exit(2);
  }
  try {
    const {documents, planted} = produce({
      corpusText: readFileSync(options.corpus, 'utf8'),
      version: options.version,
      contextOf: (subgroup) => readContext(contextFile(options.commission, options.version, subgroup)),
      toTriples: converter(options.triples),
    });
    write(options.documents, documents);
    write(options.planted, planted);
    console.log(`battery-documents: wrote ${Object.keys(documents).length} files and ${Object.keys(planted).length - 1} planted mistakes, for the Commission's release ${options.version}`);
  } catch (error) {
    console.error(`battery-documents: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
