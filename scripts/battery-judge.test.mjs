import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {LEVELS, SUBGROUPS} from './battery-documents.mjs';
import {configuration, enginesOf, isPassport, judgeWithCore, judgeWithValidator, messageIds, problemsOf, shapesOf, withIssues} from './battery-judge.mjs';
import {KNOWN_GAPS, VALIDATOR} from './record-rules.mjs';

const TYPE = '_:b0 <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://repository.product-passport.ec.europa.eu/core/vocabs/core-vocabulary#DigitalProductPassport> .\n';
const accepts = {result: 'SUCCESS', counters: {nrOfErrors: 0}, reports: {}};
const refuses = (...ids) => ({result: 'FAILURE', counters: {nrOfErrors: ids.length}, reports: {error: ids.map((description) => ({description}))}});
const mistake = {view: 'ind.pub', mistake: 'm', expect: 'SEM-MSG-009', triples: 'bad'};

test('a document the validator accepts passes, and one it refuses does not', async () => {
  const documents = [{view: 'evb.pub', triples: TYPE}, {view: 'ind.pub', triples: `${TYPE}bad`}];
  const {rows} = await judgeWithValidator({documents, planted: [], ask: (view) => (view === 'evb.pub' ? accepts : refuses('SEM-MSG-001'))});
  assert.deepEqual(rows.map(({status}) => status), ['passed', 'failed']);
  assert.deepEqual(rows[1].messages, ['SEM-MSG-001']);
  assert.equal(problemsOf({rows, planted: []}, {}).length, 1);
});

// The validator says SUCCESS to a document that no shape is about.
test('a document that is no passport fails, and the validator is not asked', async () => {
  assert.equal(isPassport(TYPE.replace('DigitalProductPassport', 'Other')), false);
  const ask = () => {
    throw new Error('the validator must not be asked');
  };
  const {rows} = await judgeWithValidator({documents: [{view: 'evb.pub', triples: '_:b0 <p> "x" .\n'}], planted: [], ask});
  assert.equal(rows[0].status, 'failed');
  assert.equal(rows[0].answer, 'NOT A PASSPORT');
});

test('a planted mistake is caught only when it is refused for the reason it was planted', async () => {
  const judged = async (answer) => (await judgeWithValidator({documents: [], planted: [mistake], ask: () => answer})).planted;
  assert.equal((await judged(refuses('SEM-MSG-009', 'SEM-MSG-001')))[0].caught, true);
  for (const answer of [refuses('SEM-MSG-001'), accepts]) {
    const planted = await judged(answer);
    assert.equal(planted[0].caught, false);
    assert.match(problemsOf({rows: [], planted}, {}).join(), /SEM-MSG-009 was planted/);
  }
  assert.deepEqual(messageIds(refuses('SEM-BAT-MSG-046', 'SEM-BAT-MSG-046', 'SEM-MSG-009')), ['SEM-BAT-MSG-046', 'SEM-MSG-009']);
});

// What dpp-core's judge writes, for every view.
const observations = () => Object.fromEntries([
  ...SUBGROUPS.flatMap((s) => LEVELS.flatMap((l) => [
    [`v1/projection/${s}/${l}`, {verdict: 'VALID'}],
    [`v2/projection/${s}/${l}`, {verdict: 'CONFORMS', focusNodes: 1}],
  ])),
  ['v1/negative/a', {verdict: 'INVALID'}],
  ['v1/negative/b', {verdict: 'VALID'}],
  ['v2/negative/a', {verdict: 'VIOLATIONS'}],
  ['v3/negative/a', {verdict: 'CONFORMS'}],
]);

test("dpp-core's judge gives a row for each view and engine, and its planted mistakes are counted, caught or not", () => {
  const {rows, planted} = judgeWithCore(observations());
  assert.equal(rows.length, 24);
  assert.ok(rows.every(({status}) => status === 'passed'));
  assert.deepEqual(planted.map(({caught}) => caught), [true, false, true]);
  // One that gets through fails the run, until an issue tracks it.
  assert.match(problemsOf({rows, planted}, {}).join(), /json-schema-validator: b: VALID\. File an issue/);
  assert.deepEqual(problemsOf({rows, planted}, {'json-schema-validator: b': 'issue'}), []);
});

test('a gap is recorded with its issue, and an entry that is out of date fails the run', () => {
  const planted = [{name: 'x: a', caught: false, answer: 'VALID'}, {name: 'x: b', caught: true, answer: 'INVALID'}];
  assert.deepEqual(withIssues(planted, {'x: a': 'issue', 'x: b': 'other'}).map(({issue}) => issue), ['issue', undefined]);
  assert.match(problemsOf({rows: [], planted}, {'x: a': 'issue', 'x: b': 'other'}).join(), /x: b: is caught now.*see other/);
  assert.match(problemsOf({rows: [], planted}, {'x: a': 'issue', 'x: c': 'other'}).join(), /x: c: is in KNOWN_GAPS, and nobody planted it/);
  for (const issue of Object.values(KNOWN_GAPS)) assert.match(issue, /^https:\/\/github\.com\/odal-node\/[a-z.-]+\/issues\/\d+$/);
});

test("a pass of dpp-core's judge over no node is not a pass, and a view it left out is an error", () => {
  const nothing = {...observations(), 'v2/projection/lmt/res3': {verdict: 'CONFORMS', focusNodes: 0}};
  assert.equal(judgeWithCore(nothing).rows.filter(({status}) => status === 'failed').length, 1);
  const {'v1/projection/evb/pub': left, ...missing} = observations();
  assert.throws(() => judgeWithCore(missing), /made no v1 check of evb\.pub/);
  const {'v2/negative/a': gone, ...unproven} = observations();
  assert.throws(() => judgeWithCore(unproven), /planted no mistake for v2/);
});

test('the public view adds the core shapes, and every view is configured', () => {
  assert.equal(shapesOf('evb.pub', '1.0.0').length, 4);
  assert.ok(!shapesOf('evb.res1', '1.0.0').some((path) => path.includes('core-shapes')));
  const text = configuration('1.0.0', ['core/1.0.0/vocabs/a.ttl']);
  assert.equal(text.match(/^validator\.shaclFile\./gm).length, 12);
  assert.equal(text.match(/vocabs\/a\.ttl/g).length, 12);
});

test("the engines are named by the hashes dpp-core checks its jars against", () => {
  const jars = `${'a'.repeat(64)} *jena-shacl-6.3.0.jar\n${'b'.repeat(64)} *json-schema-validator-3.0.9.jar\n${'c'.repeat(64)} *jena-shacl-extra-1.jar\n`;
  assert.deepEqual(enginesOf(jars), [
    {name: 'json-schema-validator', version: '3.0.9', sha256: 'b'.repeat(64)},
    {name: 'jena-shacl', version: '6.3.0', sha256: 'a'.repeat(64)},
  ]);
  assert.throws(() => enginesOf(''), /names no json-schema-validator/);
});

test('the image is given by digest, never by tag', () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'battery-judge.mjs');
  const image = spawnSync(process.execPath, [script, '--image'], {encoding: 'utf8'});
  assert.equal(image.stdout, `${VALIDATOR.name}@${VALIDATOR.digest}\n`);
  assert.match(VALIDATOR.digest, /^sha256:[0-9a-f]{64}$/);
  assert.equal(spawnSync(process.execPath, [script, '--documents', 'x'], {encoding: 'utf8'}).status, 2);
});
