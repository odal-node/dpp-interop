import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildResult} from './build-result.mjs';
import {checkBeside, checkJudge, checkResult, loadSchema} from './validate-results.mjs';
import {validate} from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'validate-results.mjs');
const fixture = (name) => join(here, 'fixtures', name);
const good = () => JSON.parse(readFileSync(fixture('result.good.json'), 'utf8'));
const schema = loadSchema();

const run = (...args) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});

test('the good fixture validates', () => {
  assert.deepEqual(checkResult(schema, good()), []);
  assert.equal(run(fixture('result.good.json')).status, 0);
});

test('the static bad fixtures fail, and say where', () => {
  const digest = run(fixture('result.bad-digest.json'));
  assert.equal(digest.status, 1);
  assert.match(digest.stderr, /\/image\/digest/);
  const extra = run(fixture('result.bad-extra-member.json'));
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /\/extra: not a member/);
});

// Each mutation breaks one rule, and the check must name the member that breaks it.
const MUTATIONS = {
  'a missing required member': [(r) => delete r.register, /\/register: required/],
  'an extra member at the top': [(r) => (r.extra = true), /\/extra: not a member/],
  'an extra member in a nested object': [(r) => (r.run.extra = 1), /\/run\/extra: not a member/],
  'a commit that is not 40 hex digits': [(r) => (r.source.commit = 'abc123'), /\/source\/commit/],
  'an uppercase suite commit': [(r) => (r.suite.commit = r.suite.commit.toUpperCase()), /\/suite\/commit/],
  'a digest without the algorithm': [(r) => (r.image.digest = r.image.digest.slice(7)), /\/image\/digest/],
  'a date that is not a date-time': [(r) => (r.run.date = '2026-01-02'), /\/run\/date/],
  'a date that is not a day': [(r) => (r.run.date = '2026-02-30T00:00:00Z'), /\/run\/date/],
  'a negative row count': [(r) => (r.rows.skipped = -1), /\/rows\/skipped: -1 is below 0/],
  'a fractional row count': [(r) => (r.rows.passed = 1.5), /\/rows\/passed: expected integer/],
  'a verified flag that is a string': [(r) => (r.attestation.verified = 'yes'), /\/attestation\/verified: expected boolean/],
  'disclosures that are not strings': [(r) => (r.disclosures = [1]), /\/disclosures\/0: expected string/],
  'a project that is not run here': [(r) => (r.project = 'dpp-engine'), /\/project/],
  'a register that is not a register URL': [(r) => (r.register = 'dpp-core'), /\/register/],
  'ran that is not passed plus failed': [(r) => (r.rows.ran = 9), /ran is not passed plus failed/],
  'an image tag that is not the version': [(r) => (r.image.tag = '0.25.1'), /image\/tag/],
  'an attestation that was not accepted': [(r) => (r.attestation.verified = false), /\/attestation\/verified: false is not one of \[true\]/],
  'a row that failed': [(r) => Object.assign(r.rows, {failed: 1, ran: 6}), /\/rows\/failed: 1 is not one of \[0\]/],
  'a run in which no row ran': [(r) => Object.assign(r.rows, {passed: 0, ran: 0}), /\/rows\/ran: 0 is below 1/],
  "an image that is not this repository's": [(r) => (r.image.name = 'ghcr.io/example/vc-jose-cose-suite'), /\/image\/name: is ghcr\.io\/example/],
  'a run of another repository': [(r) => (r.run.url = 'https://github.com/example/dpp-interop/actions/runs/1'), /\/run\/url: .* is not a run of this repository/],
  "a source that is not the project's repository": [(r) => (r.source.repository = 'https://github.com/example/dpp-core'), /\/source\/repository: is https:\/\/github\.com\/example\/dpp-core/],
  'a suite that is not run here': [(r) => (r.suite.repository = 'https://github.com/example/suite'), /\/suite\/repository: .* is not a suite run here/],
  'a register under main': [(r) => (r.register = r.register.replace('/blob/v0.26.0/', '/blob/main/')), /\/register: .*blob\/main.* the register at the release's tag is .*blob\/v0\.26\.0/],
  'planted mistakes in the result of a suite': [(r) => (r.planted = {tried: 3, caught: 3}), /\/planted: is a judge's, and this check is a suite/],
  'a judge that caught no planted mistake': [(r) => (r.planted = {tried: 3, caught: 0}), /\/planted\/caught: 0 is below 1/],
  'an empty attestation output': [(r) => (r.attestation.output = ''), /\/attestation\/output: is empty/],
};
for (const [name, [mutate, message]] of Object.entries(MUTATIONS)) {
  test(`fails on ${name}`, () => {
    const result = good();
    mutate(result);
    const problems = checkResult(schema, result);
    assert.ok(problems.length > 0, 'a mutated result must not validate');
    assert.match(problems.join('\n'), message);
  });
}

test('empty disclosures are valid', () => {
  const result = good();
  result.disclosures = [];
  assert.deepEqual(checkResult(schema, result), []);
});

test('the validator refuses a keyword it does not enforce', () => {
  assert.throws(() => validate({oneOf: []}, 1), /does not support the schema keyword 'oneOf'/);
});

test('every schema keyword in use is one the validator enforces', () => {
  // `validate` throws on an unknown keyword while it walks the schema, so one pass over
  // a valid value that reaches every member is enough.
  assert.doesNotThrow(() => validate(schema, good()));
});

function ledger(files) {
  const root = mkdtempSync(join(tmpdir(), 'ledger-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), {recursive: true});
    writeFileSync(join(root, path), content);
  }
  return root;
}

test('an empty or absent ledger passes', () => {
  const root = ledger({'results/README.md': 'x'});
  const empty = run(join(root, 'results'));
  assert.equal(empty.status, 0, empty.stderr);
  assert.match(empty.stdout, /no results yet/);
  assert.equal(run(join(root, 'nothing-here')).status, 1, 'a named path that does not exist fails');
});

// A report that counts the good fixture's rows: 5 that passed and 2 that were skipped.
const reportOf = ({passed, failed, skipped}) => ({
  passes: Array.from({length: passed}, (_, i) => ({title: `p${i}`})),
  failures: Array.from({length: failed}, (_, i) => ({title: `f${i}`})),
  pending: Array.from({length: skipped}, (_, i) => ({title: `s${i}`})),
});

// A result in the ledger at `folder`, with the report and verify.txt that agree with it.
const recorded = (folder, result = good()) => ({
  [`${folder}/result.json`]: JSON.stringify(result),
  [`${folder}/report.json`]: JSON.stringify(reportOf(result.rows)),
  [`${folder}/verify.txt`]: result.attestation.output,
});

test('a result under its own release folder passes, and under another one fails', () => {
  const root = ledger({
    ...recorded('results/dpp-core/0.26.0/vc-jose-cose'),
    ...recorded('results/dpp-core/0.27.0/vc-jose-cose'),
  });
  const own = run(join(root, 'results/dpp-core/0.26.0'));
  assert.equal(own.status, 0, own.stderr);
  const other = run(join(root, 'results/dpp-core/0.27.0'));
  assert.equal(other.status, 1);
  assert.match(other.stderr, /\/version: is 0\.26\.0, and the file is under 0\.27\.0/);
});

test('a result under a folder that is not a suite run here fails', () => {
  const root = ledger(recorded('results/dpp-core/0.26.0/another-suite'));
  const result = run(join(root, 'results'));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /under another-suite, which is not a suite run here/);
});

test('in the ledger, the report and verify.txt must be beside a result', () => {
  const folder = 'results/dpp-core/0.26.0/vc-jose-cose';
  for (const missing of ['report.json', 'verify.txt']) {
    const files = recorded(folder);
    delete files[`${folder}/${missing}`];
    const result = run(join(ledger(files), 'results'));
    assert.equal(result.status, 1, `a result without ${missing} must fail`);
    assert.match(result.stderr, new RegExp(`${missing.replace('.', '\\.')}: is not beside it`));
  }
});

test('the rows are the ones the report beside the result counts', () => {
  const result = good();
  assert.deepEqual(checkBeside(result, {report: reportOf(result.rows), verify: result.attestation.output}, true), []);
  const started = (start) => checkBeside(result, {report: {...reportOf(result.rows), stats: {start}}, verify: result.attestation.output}, true);
  assert.deepEqual(started(result.run.date.replace('Z', '.686Z')), []);
  assert.match(started('2020-01-01T00:00:00.000Z').join(), /\/run\/date: is .*, and report\.json beside it says the run started at 2020-01-01/);
  const problems = checkBeside(result, {report: reportOf({passed: 6, failed: 0, skipped: 1}), verify: result.attestation.output}, true);
  assert.match(problems.join('\n'), /\/rows\/passed: is 5, and report\.json beside it counts 6/);
  assert.match(problems.join('\n'), /\/rows\/skipped: is 2, and report\.json beside it counts 1/);
});

test('the attestation output is verify.txt beside the result, byte for byte', () => {
  const result = good();
  const problems = checkBeside(result, {report: reportOf(result.rows), verify: `${result.attestation.output}\n`}, true);
  assert.match(problems.join('\n'), /\/attestation\/output: is not verify\.txt beside it/);
});

test('outside the ledger, a file beside a result is checked when it is there', () => {
  const result = good();
  assert.deepEqual(checkBeside(result, {report: undefined, verify: undefined}, false), []);
  const root = ledger({
    'out/result.json': JSON.stringify(result),
    'out/report.json': JSON.stringify(reportOf({passed: 4, failed: 0, skipped: 2})),
  });
  const checked = run(join(root, 'out/result.json'));
  assert.equal(checked.status, 1);
  assert.match(checked.stderr, /\/rows\/passed: is 5, and report\.json beside it counts 4/);
});

// 0.25.0 was recorded before the register was pinned to the tag and before the
// attestation output was kept. It is not edited, and it is the only result excused.
test('the result recorded before the two rules is excused from them, and no other', () => {
  const before = good();
  Object.assign(before, {version: '0.25.0'});
  before.image.tag = '0.25.0';
  before.register = 'https://github.com/odal-node/dpp-core/blob/main/docs/architecture/STANDARDS.md';
  before.attestation.output = '';
  assert.deepEqual(checkResult(schema, before), []);

  const after = structuredClone(before);
  after.version = '0.25.1';
  after.image.tag = '0.25.1';
  const problems = checkResult(schema, after).join('\n');
  assert.match(problems, /\/register:/);
  assert.match(problems, /\/attestation\/output: is empty/);
});

test('a file that is not JSON fails', () => {
  const root = ledger({'results/dpp-core/0.25.0/vc-jose-cose/result.json': '{'});
  const result = run(join(root, 'results'));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not readable as JSON/);
});

// A DID result: the good fixture with the documents the DID suite judged in place of
// the image. Its sha256 is that of DOCUMENTS.
const DOCUMENTS = Buffer.from('{"dids":["did:web:example.com"]}\n');
const goodDocuments = () => JSON.parse(readFileSync(fixture('result.good-documents.json'), 'utf8'));
const jestReportOf = ({passed, failed, skipped}) => ({
  testResults: [
    {
      assertionResults: [
        ...Array.from({length: passed}, () => ({status: 'passed'})),
        ...Array.from({length: failed}, () => ({status: 'failed'})),
        ...Array.from({length: skipped}, () => ({status: 'pending'})),
      ],
    },
  ],
});

test('the documents fixture validates, and every keyword of its subject is enforced', () => {
  assert.deepEqual(checkResult(schema, goodDocuments()), []);
  assert.doesNotThrow(() => validate(schema, goodDocuments()));
});

const SUBJECT_MUTATIONS = {
  'a result with both subjects': [goodDocuments, (r) => (r.image = good().image), /records both/],
  'a result with neither subject': [goodDocuments, (r) => delete r.documents, /records neither/],
  'an image for the DID suite': [
    goodDocuments,
    (r) => {
      delete r.documents;
      r.image = good().image;
    },
    /\/documents: required, since the did suite runs over documents/,
  ],
  'documents for the VC-JOSE-COSE suite': [
    good,
    (r) => {
      delete r.image;
      r.documents = goodDocuments().documents;
    },
    /\/image: required, since the vc-jose-cose suite runs over an image/,
  ],
  'a documents sha256 that is not 64 hex digits': [goodDocuments, (r) => (r.documents.sha256 = 'abc'), /\/documents\/sha256/],
  'a documents file that is a path': [goodDocuments, (r) => (r.documents.file = '../implementation.json'), /\/documents\/file/],
};
for (const [name, [start, mutate, message]] of Object.entries(SUBJECT_MUTATIONS)) {
  test(`fails on ${name}`, () => {
    const result = start();
    mutate(result);
    const problems = checkResult(schema, result);
    assert.ok(problems.length > 0, 'a mutated result must not validate');
    assert.match(problems.join('\n'), message);
  });
}

test('the documents beside a DID result have the sha256 it records, and its rows are jest assertions', () => {
  const result = goodDocuments();
  const beside = {report: jestReportOf(result.rows), verify: result.attestation.output, documents: DOCUMENTS};
  assert.deepEqual(checkBeside(result, beside, true), []);
  const changed = checkBeside(result, {...beside, documents: Buffer.from('{"dids":[]}\n')}, true).join('\n');
  assert.match(changed, /\/documents\/sha256: is [0-9a-f]{64}, and implementation\.json beside it is [0-9a-f]{64}/);
  const recount = checkBeside(result, {...beside, report: jestReportOf({passed: 4, failed: 0, skipped: 3})}, true).join('\n');
  assert.match(recount, /\/rows\/passed: is 5, and report\.json beside it counts 4/);
  assert.deepEqual(checkBeside(result, {report: undefined, verify: undefined, documents: undefined}, false), []);
});

test('in the ledger, a DID result passes with its documents beside it, and fails without them', () => {
  const folder = 'results/dpp-core/0.26.0/did';
  const result = goodDocuments();
  const files = {
    [`${folder}/result.json`]: JSON.stringify(result),
    [`${folder}/report.json`]: JSON.stringify(jestReportOf(result.rows)),
    [`${folder}/verify.txt`]: result.attestation.output,
    [`${folder}/implementation.json`]: DOCUMENTS,
  };
  const whole = run(join(ledger(files), 'results'));
  assert.equal(whole.status, 0, whole.stderr);
  delete files[`${folder}/implementation.json`];
  const without = run(join(ledger(files), 'results'));
  assert.equal(without.status, 1);
  assert.match(without.stderr, /implementation\.json: is not beside it/);
});

test("a judge's result names its rules and programs, and says how many planted mistakes they caught", () => {
  const judge = {rules: {}, programs: [{}]};
  assert.deepEqual(checkJudge('judge', {judge, planted: {tried: 9, caught: 8}}), []);
  assert.match(checkJudge('judge', {judge}).join(), /\/planted: required/);
  assert.match(checkJudge('judge', {planted: {tried: 1, caught: 1}}).join(), /\/judge: required/);
  assert.match(checkJudge('judge', {judge: {rules: {}, programs: []}, planted: {tried: 1, caught: 1}}).join(), /names no program/);
  assert.match(checkJudge('judge', {judge, planted: {tried: 3, caught: 4}}).join(), /more were caught than were tried/);
  assert.deepEqual(checkJudge('suite', {}), []);
  assert.match(checkJudge('suite', {judge}).join(), /\/judge: is a judge's/);
});

// A battery result's folder: the list, the files it names and the report.
function batteryFolder(change = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'battery-result-'));
  const dir = join(root, 'results', 'dpp-core', '0.26.0', 'battery');
  mkdirSync(join(dir, 'documents'), {recursive: true});
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  const list = `${JSON.stringify({documents: [{view: 'evb.pub', files: [{file: 'documents/evb-pub.nt', sha256: sha('a triple\n')}]}]})}\n`;
  const report = {
    startedAt: '2026-01-02T03:04:05Z',
    rules: {name: 'r', publisher: 'p', version: '1.0.0', sha256: 'a'.repeat(64)},
    programs: [{name: 'x', version: '1', sha256: 'b'.repeat(64)}],
    rows: [{name: 'x: evb.pub', status: 'passed'}],
    planted: [{name: 'x: m', caught: true}, {name: 'x: n', caught: false}],
  };
  const files = {'documents/evb-pub.nt': 'a triple\n', 'documents.json': list, 'report.json': JSON.stringify(report), 'verify.txt': 'ok\n'};
  const result = buildResult({
    project: 'dpp-core', version: '0.26.0', suite: 'battery', sourceCommit: 'c'.repeat(40), suiteCommit: 'd'.repeat(40),
    runUrl: 'https://github.com/odal-node/dpp-interop/actions/runs/1', report, documents: {file: 'documents.json', bytes: Buffer.from(list)},
    verified: true, verifyOutput: 'ok\n',
  });
  change({files, result});
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, 'result.json'), JSON.stringify(result));
  return run(join(dir, 'result.json'));
}

test('in the ledger, a battery result holds with every file its list names', () => {
  const good = batteryFolder();
  assert.equal(good.status, 0, good.stderr);
});

test('a battery result with a file edited, added or taken away, or that says more than its report, is refused', () => {
  const refused = (change, reason) => {
    const outcome = batteryFolder(change);
    assert.equal(outcome.status, 1);
    assert.match(outcome.stderr, reason);
  };
  refused(({files}) => (files['documents/evb-pub.nt'] = 'another triple\n'), /evb-pub\.nt: does not have the sha256/);
  refused(({files}) => (files['documents/extra.nt'] = 'x'), /extra\.nt: is not named in documents\.json/);
  refused(({files}) => delete files['documents/evb-pub.nt'], /evb-pub\.nt: is not beside documents\.json/);
  refused(({result}) => (result.planted.caught = 2), /\/planted: is not what report\.json beside it says/);
  refused(({result}) => (result.judge.rules.version = '2.0.0'), /\/judge: is not what report\.json beside it says/);
  refused(({result}) => delete result.judge, /\/judge: required/);
});
