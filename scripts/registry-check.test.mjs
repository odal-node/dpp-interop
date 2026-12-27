import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ATTESTATION_POLICY, IMAGE_NAME, PREDATES, RECORDED_BEFORE_VERDICTS, SUBJECTS, VERDICT_POLICY, VERDICT_TYPE} from './record-rules.mjs';
import {checkImage, checkRecorded, verifyArgs, verifyAttestation, verifyFileArgs, verifyVerdict, verifyVerdictArgs} from './registry-check.mjs';
import {verdictOf} from './verdict.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIGEST = `sha256:${'d'.repeat(64)}`;
const OTHER = `sha256:${'e'.repeat(64)}`;
const entry = (version = '0.26.0', digest = DIGEST) => ({file: 'r.json', result: {version, image: {digest}}});
const present = (digest) => () => ({status: 'present', digest});
const accepted = () => ({ok: true, detail: ''});

test('a result whose tag names its digest and whose attestation verifies passes', () => {
  const asked = [];
  const problems = checkRecorded([entry()], {
    verdict: accepted,
    lookup: (reference) => (asked.push(reference), {status: 'present', digest: DIGEST}),
    verify: (reference) => (asked.push(reference), {ok: true, detail: ''}),
  });
  assert.deepEqual(problems, []);
  // The tag is looked up by the result's version, and the attestation by digest.
  assert.deepEqual(asked, [`${IMAGE_NAME}:0.26.0`, `${IMAGE_NAME}@${DIGEST}`]);
});

test('a tag that names other bytes is refused', () => {
  const problems = checkRecorded([entry()], {verdict: accepted, lookup: present(OTHER), verify: accepted});
  assert.equal(problems.length, 1);
  assert.match(problems[0], /records sha256:d+, and .*:0\.26\.0 is sha256:e+/);
});

test('a tag the registry does not have is refused', () => {
  const problems = checkRecorded([entry()], {verdict: accepted, lookup: () => ({status: 'absent'}), verify: accepted});
  assert.match(problems[0], /the registry has no .*:0\.26\.0/);
});

test('an attestation the policy refuses is refused', () => {
  const problems = checkRecorded([entry()], {verdict: accepted, lookup: present(DIGEST), verify: () => ({ok: false, detail: 'signer workflow did not match'})});
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not one the release workflow made from main: signer workflow did not match/);
});

test('a registry that cannot be asked stops the check rather than passing it', () => {
  const lookup = () => {
    throw new Error('dial tcp: i/o timeout');
  };
  assert.throws(() => checkRecorded([entry()], {verdict: accepted, lookup, verify: accepted}), /i\/o timeout/);
});

test('gh is asked with every flag of the policy, and its exit status decides', () => {
  let args;
  const ok = verifyAttestation(`${IMAGE_NAME}@${DIGEST}`, (command, given) => ((args = given), {status: 0, stdout: 'ok\n', stderr: ''}));
  assert.equal(ok.ok, true);
  assert.deepEqual(args, ['attestation', 'verify', `oci://${IMAGE_NAME}@${DIGEST}`, ...ATTESTATION_POLICY.flat()]);
  const refused = verifyAttestation('x', () => ({status: 1, stdout: '', stderr: 'line 1\nno matching attestations\n'}));
  assert.deepEqual(refused, {ok: false, detail: 'line 1 / no matching attestations'});
  assert.throws(() => verifyAttestation('x', () => ({error: new Error('ENOENT')})), /cannot run gh/);
});

// The flags of each `gh attestation verify` command in a file, with this repository's
// name written out where the workflow takes it from the environment.
function verifyCommands(file) {
  const text = readFileSync(join(root, file), 'utf8')
    .replaceAll('"${GITHUB_REPOSITORY}', '"odal-node/dpp-interop')
    .replaceAll('"$GITHUB_REPOSITORY"', 'odal-node/dpp-interop');
  return [...text.matchAll(/^[ \t]*gh attestation verify (?:[^\n]*\\\n)*[^\n]*/gm)].map(([command]) =>
    command.replace(/\\\n/g, ' ').replaceAll('"', '').split(/\s+/).filter(Boolean));
}

const carries = (words, [flag, value]) => {
  const at = words.indexOf(flag);
  return at >= 0 && (value === undefined || words[at + 1] === value);
};

// Four commands: the image's, by digest, and the DID documents', by file, each for its
// provenance and then for its verdict. All are held to the same flags, since every one
// of these attestations is this workflow's.
test('the release workflow verifies with exactly the policies, the image and the documents alike', () => {
  const commands = verifyCommands('.github/workflows/release.yml');
  assert.equal(commands.length, 4);
  for (const command of commands.slice(0, 2)) assert.match(command[3], /^oci:\/\//);
  for (const command of commands.slice(2)) assert.match(command[3], /\/documents\/\$\{FILE\}$/);
  for (const [index, command] of commands.entries()) {
    const policy = index % 2 === 0 ? ATTESTATION_POLICY : VERDICT_POLICY;
    for (const pair of policy) assert.ok(carries(command, pair), `release.yml lacks ${pair.join(' ')}`);
    const flags = command.filter((word) => word.startsWith('--') && word !== '--format');
    assert.deepEqual(flags.sort(), policy.map(([flag]) => flag).sort());
  }
});

// One set of jobs serves every suite whose subject is documents, and names the file that
// is attested once. The same name is what the attestation step and the verify step use.
test('the release workflow attests and verifies one file, named by the suite', () => {
  const text = readFileSync(join(root, '.github/workflows/release.yml'), 'utf8');
  assert.equal(text.match(/^ +file: \$\{\{ inputs\.suite == 'did' && 'implementation\.json' \|\| 'documents\.json' \}\}$/gm)?.length, 1);
  assert.equal(text.match(/^ +subject-path: \$\{\{ runner\.temp \}\}\/documents\/\$\{\{ needs\.documents-build\.outputs\.file \}\}$/gm)?.length, 2);
  const offered = [...text.match(/^ +options:\n((?: +- .*\n)+) +default: vc-jose-cose/m)?.[1].matchAll(/- (.*)/g) ?? []].map(([, name]) => name);
  assert.deepEqual(offered, Object.keys(SUBJECTS));
  const served = text.match(/^    if: (inputs\.suite == 'did'.*)$/m)[1].match(/'[^']+'/g).map((name) => name.slice(1, -1));
  assert.deepEqual(served, Object.keys(SUBJECTS).filter((suite) => SUBJECTS[suite] === 'documents'));
});

// The type is written out in the workflow, where it is signed as well as verified.
test('the release workflow signs a verdict of the type it verifies, for the image and for the documents', () => {
  const text = readFileSync(join(root, '.github/workflows/release.yml'), 'utf8');
  assert.deepEqual([...text.matchAll(/^ +predicate-type: (.*)$/gm)].map(([, type]) => type), [VERDICT_TYPE, VERDICT_TYPE]);
});

// For the provenance the READMEs leave out `--predicate-type`, whose default in `gh` is
// SLSA provenance v1, the value the policy names, so that a reader's command is as short
// as it can be. For the verdict they must name it.
test('both READMEs tell a reader to verify by digest with the policy', () => {
  for (const file of ['README.md', 'images/vc-jose-cose/README.md']) {
    const commands = verifyCommands(file);
    assert.ok(commands.length > 0, `${file} has no verify command`);
    for (const words of commands) {
      assert.match(words[3], /^oci:\/\/ghcr\.io\/odal-node\/vc-jose-cose-suite@/, `${file} verifies a tag, not a digest`);
      for (const pair of ATTESTATION_POLICY.filter(([flag]) => flag !== '--predicate-type')) {
        assert.ok(carries(words, pair), `${file} lacks ${pair.join(' ')}`);
      }
      if (words.includes('--predicate-type')) assert.ok(carries(words, ['--predicate-type', VERDICT_TYPE]), `${file} asks for another type`);
    }
  }
});

test('a documents result is verified by its file beside it, and the registry is not asked', () => {
  const documents = {
    file: 'results/dpp-core/0.26.0/did/result.json',
    result: {version: '0.26.0', documents: {file: 'implementation.json', sha256: 'e'.repeat(64)}},
  };
  const asked = [];
  const lookup = () => {
    throw new Error('the registry must not be asked about a documents result');
  };
  const accepted = checkRecorded([documents], {verdict: () => ({ok: true, detail: ''}), lookup, verify: () => ({ok: true}), verifyFile: (path) => (asked.push(path), {ok: true, detail: ''})});
  assert.deepEqual(accepted, []);
  assert.deepEqual(asked, ['results/dpp-core/0.26.0/did/implementation.json']);
  const refused = checkRecorded([documents], {verdict: () => ({ok: true, detail: ''}), lookup, verify: () => ({ok: true}), verifyFile: () => ({ok: false, detail: 'no attestation'})});
  assert.match(refused.join('\n'), /the attestation of implementation\.json \(sha256:e{64}\) is not one the release workflow made from main: no attestation/);
});

test('a file is verified with every flag of the policy', () => {
  assert.deepEqual(verifyFileArgs('x/implementation.json'), ['attestation', 'verify', 'x/implementation.json', ...ATTESTATION_POLICY.flat()]);
});

// A result's folder, with the report its verdict is made from.
function folder(name) {
  const dir = mkdtempSync(join(tmpdir(), 'registry-check-'));
  const result = JSON.parse(readFileSync(join(root, 'scripts', 'fixtures', name), 'utf8'));
  const report = result.documents === undefined
    ? {passes: [{fullTitle: 'a row'}]}
    : {testResults: [{assertionResults: [{status: 'passed', fullName: 'a row'}]}]};
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
  return {file: join(dir, 'result.json'), dir, result, verdict: verdictOf(result, readFileSync(join(dir, 'report.json')))};
}
const signing = (predicate) => ({status: 0, stdout: JSON.stringify([{verificationResult: {statement: {predicate}}}]), stderr: ''});

test("a result's verdict is asked for by its image or its documents, under the verdict's policy", () => {
  for (const name of ['result.good.json', 'result.good-documents.json']) {
    const {file, dir, result, verdict} = folder(name);
    let args;
    assert.deepEqual(verifyVerdict(file, result, (_, given) => ((args = given), signing(verdict))), {ok: true, detail: ''});
    const subject = result.documents === undefined ? `oci://${IMAGE_NAME}@${result.image.digest}` : join(dir, 'implementation.json');
    assert.deepEqual(args, ['attestation', 'verify', subject, ...VERDICT_POLICY.flat(), '--format', 'json']);
  }
});

test('a result with another verdict signed, or none, is refused, and says which', () => {
  const {file, result, verdict} = folder('result.good.json');
  const other = verifyVerdict(file, result, () => signing({...verdict, passedTests: ['another row']}));
  assert.equal(other.ok, false);
  assert.match(other.detail, /not the one this result and its report make/);
  const none = verifyVerdict(file, result, () => ({status: 1, stdout: '', stderr: 'HTTP 404: Not Found\n'}));
  assert.deepEqual(none, {ok: false, detail: 'HTTP 404: Not Found'});
  assert.throws(() => verifyVerdict(file, result, () => ({error: new Error('ENOENT')})), /cannot run gh/);
  const problems = checkRecorded([{file, result}], {lookup: present(result.image.digest), verify: accepted, verdict: () => none});
  assert.deepEqual(problems, [`${file}: its verdict is not signed by the release workflow: HTTP 404: Not Found`]);
});

test('a result recorded before verdicts were signed is asked for none', () => {
  const file = join(root, 'results/dpp-core/0.25.0/vc-jose-cose/result.json');
  const never = () => {
    throw new Error('gh must not be asked');
  };
  assert.deepEqual(verifyVerdict(file, JSON.parse(readFileSync(file, 'utf8')), never), {ok: true, detail: ''});
});

test('a result recorded before verdicts were signed is excused only as it was recorded', () => {
  const recorded = join(root, 'results/dpp-core/0.25.0/vc-jose-cose');
  for (const edited of ['result.json', 'report.json']) {
    const dir = mkdtempSync(join(tmpdir(), 'edited-'));
    for (const name of ['result.json', 'report.json']) {
      const text = readFileSync(join(recorded, name), 'utf8');
      writeFileSync(join(dir, name), name === edited ? `${text} ` : text);
    }
    const file = join(dir, 'result.json');
    const result = JSON.parse(readFileSync(file, 'utf8'));
    // It is asked for its verdict like any other result: without one it is refused, and
    // with the one that it and its report make it passes.
    assert.equal(verifyVerdict(file, result, () => ({status: 1, stdout: '', stderr: 'none'})).ok, false);
    assert.equal(verifyVerdict(file, result, () => signing({})).ok, false);
    const own = verdictOf(result, readFileSync(join(dir, 'report.json')));
    assert.equal(verifyVerdict(file, result, () => signing(own)).ok, true);
  }
  assert.deepEqual(Object.keys(RECORDED_BEFORE_VERDICTS), Object.keys(PREDATES).filter((release) => PREDATES[release].verdict !== undefined));
});

test('the image that is to be named latest needs both attestations, and says which it lacks', () => {
  const digest = `sha256:${'1'.repeat(64)}`;
  const reference = `${IMAGE_NAME}@${digest}`;
  const asked = [];
  const lacking = (type) => (_, args) => (asked.push(args), {status: args.includes(type) ? 1 : 0, stdout: '', stderr: 'none'});
  assert.deepEqual(checkImage('dpp-core/0.26.0', digest, lacking('nothing')), []);
  assert.deepEqual(asked, [verifyArgs(reference), verifyVerdictArgs(reference)]);
  assert.match(checkImage('dpp-core/0.26.0', digest, lacking(VERDICT_TYPE)).join(), /has no signed verdict: none/);
  assert.match(checkImage('dpp-core/0.26.0', digest, lacking('https://slsa.dev/provenance/v1')).join(), /has no build provenance/);
  // The image from before verdicts were signed is excused, and another under its version is not.
  const before = RECORDED_BEFORE_VERDICTS['dpp-core/0.25.0'].image;
  assert.deepEqual(checkImage('dpp-core/0.25.0', before, lacking(VERDICT_TYPE)), []);
  assert.equal(checkImage('dpp-core/0.25.0', digest, lacking(VERDICT_TYPE)).length, 1);
});
