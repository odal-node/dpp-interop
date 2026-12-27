import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {documentsByView, frame, LEVELS, MISTAKES, parseExact, produce, readContext, SUBGROUPS} from './battery-documents.mjs';

// A corpus with every view, each document with the members the mistakes are made in.
const documentOf = (view) => `{"view": "${view}", "contentSpecificationIds": ["x"], "weight": 100.0, "selfDischargingRateSet": [1], "wasteBatteryPreventionManagementInfo": {"a": "1", "b": "2"}}`;
const corpusText = (views = SUBGROUPS.flatMap((s) => LEVELS.map((l) => [s, l]))) =>
  `{"projections": [${views.map(([subgroup, level]) => `{"subgroup": "${subgroup}", "level": "${level}", "document": ${documentOf(`${subgroup}.${level}`)}}`).join(',')}]}`;
const make = (text = corpusText()) =>
  produce({corpusText: text, version: '1.0.0', contextOf: (subgroup) => ({context: {of: subgroup}, type: 'T'}), toTriples: (document) => `${JSON.stringify(document)}\n`});

test('each view is written as it was and as triples, and one list names every file by its sha256', () => {
  const {documents} = make();
  const list = JSON.parse(documents['documents.json']);
  assert.equal(list.documents.length, 12);
  assert.equal(Object.keys(documents).length, 25);
  for (const {view, testBed, files} of list.documents) {
    assert.equal(testBed, `x.eu-dpp-1.0.0.${view}`);
    for (const {file, sha256} of files) assert.equal(createHash('sha256').update(documents[file]).digest('hex'), sha256);
  }
  // A number keeps the digits it was written with, in the copy of the document.
  assert.match(documents['documents/evb-pub.json'], /"weight": 100\.0,/);
  assert.equal(documents['documents/evb-pub.json'], make().documents['documents/evb-pub.json']);
});

test("the Commission's context is used and never written out as a document", () => {
  const {documents} = make();
  assert.match(documents['documents/ind-pub.nt'], /"of":"ind"/);
  for (const [name, text] of Object.entries(documents)) if (name.endsWith('.json')) assert.ok(!text.includes('@context'), name);
});

test('each planted mistake is made in the documents it names, and changes them', () => {
  const {documents, planted} = make();
  const mistakes = JSON.parse(planted['planted.json']);
  assert.equal(mistakes.length, MISTAKES.reduce((sum, {views}) => sum + views.length, 0));
  for (const {file, view, expect} of mistakes) {
    assert.match(expect, /^SEM-(BAT-)?MSG-\d+$/);
    assert.notEqual(planted[file], documents[`documents/${view.replace('.', '-')}.nt`], file);
  }
  assert.ok(!planted['evb-pub-no-content-specification-ids.nt'].includes('contentSpecificationIds'));
  assert.match(planted['ind-pub-waste-information-one-item.nt'], /"wasteBatteryPreventionManagementInfo":\{"a":"1"\}/);
});

test('a mistake that cannot be made is an error, not a document that looks sound', () => {
  assert.throws(() => make(corpusText().replaceAll('contentSpecificationIds', 'other')), /has no contentSpecificationIds to remove/);
  assert.throws(() => make(corpusText().replaceAll('wasteBattery', 'other')), /has no wasteBattery/);
});

test('a corpus with a view missing, twice or unknown is refused', () => {
  const all = SUBGROUPS.flatMap((s) => LEVELS.map((l) => [s, l]));
  assert.throws(() => documentsByView(JSON.parse(corpusText(all.slice(1)))), /missing evb\.pub/);
  assert.throws(() => documentsByView(JSON.parse(corpusText([...all, all[0]]))), /two documents for evb\.pub/);
  assert.throws(() => documentsByView(JSON.parse(corpusText([...all, ['sli', 'pub']]))), /unknown sli\.pub/);
  assert.throws(() => documentsByView({}), /missing/);
});

test('an imported context gives way to the one that imports it, and the type is the outer one', () => {
  const files = {
    '/c/a/a.jsonld': {'@context': {'@import': '../b/b.jsonld', x: 'a', y: 'a'}, '@type': 'A'},
    '/c/b/b.jsonld': {'@context': {'@import': 'c.jsonld', y: 'b', z: 'b'}, '@type': 'B'},
    '/c/b/c.jsonld': {'@context': {z: 'c', w: 'c'}},
  };
  assert.deepEqual(readContext('/c/a/a.jsonld', (path) => structuredClone(files[path])), {context: {x: 'a', y: 'a', z: 'b', w: 'c'}, type: 'A'});
  assert.deepEqual(frame({context: {x: 1}, type: 'A'}, {'@context': 'theirs', m: 2}), {'@context': {x: 1}, '@type': 'A', m: 2});
});

test('numbers are kept as written', () => {
  assert.equal(JSON.stringify(parseExact('{"a": 100.0, "b": [1e3, 12.50]}')), '{"a":100.0,"b":[1e3,12.50]}');
});
