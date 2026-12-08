import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ATTESTATION_POLICY, IMAGE_NAME} from './record-rules.mjs';
import {checkRecorded, verifyArgs, verifyAttestation, verifyFileArgs} from './registry-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIGEST = `sha256:${'d'.repeat(64)}`;
const OTHER = `sha256:${'e'.repeat(64)}`;
const entry = (version = '0.26.0', digest = DIGEST) => ({file: 'r.json', result: {version, image: {digest}}});
const present = (digest) => () => ({status: 'present', digest});
const accepted = () => ({ok: true, detail: ''});

test('a result whose tag names its digest and whose attestation verifies passes', () => {
  const asked = [];
  const problems = checkRecorded([entry()], {
    lookup: (reference) => (asked.push(reference), {status: 'present', digest: DIGEST}),
    verify: (reference) => (asked.push(reference), {ok: true, detail: ''}),
  });
  assert.deepEqual(problems, []);
  // The tag is looked up by the result's version, and the attestation by digest.
  assert.deepEqual(asked, [`${IMAGE_NAME}:0.26.0`, `${IMAGE_NAME}@${DIGEST}`]);
});

test('a tag that names other bytes is refused', () => {
  const problems = checkRecorded([entry()], {lookup: present(OTHER), verify: accepted});
  assert.equal(problems.length, 1);
  assert.match(problems[0], /records sha256:d+, and .*:0\.26\.0 is sha256:e+/);
});

test('a tag the registry does not have is refused', () => {
  const problems = checkRecorded([entry()], {lookup: () => ({status: 'absent'}), verify: accepted});
  assert.match(problems[0], /the registry has no .*:0\.26\.0/);
});

test('an attestation the policy refuses is refused', () => {
  const problems = checkRecorded([entry()], {lookup: present(DIGEST), verify: () => ({ok: false, detail: 'signer workflow did not match'})});
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not one the release workflow made from main: signer workflow did not match/);
});

test('a registry that cannot be asked stops the check rather than passing it', () => {
  const lookup = () => {
    throw new Error('dial tcp: i/o timeout');
  };
  assert.throws(() => checkRecorded([entry()], {lookup, verify: accepted}), /i\/o timeout/);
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

// Two commands: the image's, by digest, and the DID documents', by file. Both are held
// to the one policy, since both attestations are this workflow's.
test('the release workflow verifies with exactly the policy, the image and the documents alike', () => {
  const commands = verifyCommands('.github/workflows/release.yml');
  assert.equal(commands.length, 2);
  assert.match(commands[0][3], /^oci:\/\//);
  assert.match(commands[1][3], /implementation\.json$/);
  for (const command of commands) {
    for (const pair of ATTESTATION_POLICY) assert.ok(carries(command, pair), `release.yml lacks ${pair.join(' ')}`);
    const flags = command.filter((word) => word.startsWith('--') && word !== '--format');
    assert.deepEqual(flags.sort(), ATTESTATION_POLICY.map(([flag]) => flag).sort());
  }
});

// The READMEs leave out `--predicate-type`, whose default in `gh` is SLSA provenance v1,
// the value the policy names, so that a reader's command is as short as it can be.
test('both READMEs tell a reader to verify by digest with the policy', () => {
  for (const file of ['README.md', 'images/vc-jose-cose/README.md']) {
    const commands = verifyCommands(file);
    assert.ok(commands.length > 0, `${file} has no verify command`);
    for (const words of commands) {
      assert.match(words[3], /^oci:\/\/ghcr\.io\/odal-node\/vc-jose-cose-suite@/, `${file} verifies a tag, not a digest`);
      for (const pair of ATTESTATION_POLICY.filter(([flag]) => flag !== '--predicate-type')) {
        assert.ok(carries(words, pair), `${file} lacks ${pair.join(' ')}`);
      }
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
  const accepted = checkRecorded([documents], {lookup, verify: () => ({ok: true}), verifyFile: (path) => (asked.push(path), {ok: true, detail: ''})});
  assert.deepEqual(accepted, []);
  assert.deepEqual(asked, ['results/dpp-core/0.26.0/did/implementation.json']);
  const refused = checkRecorded([documents], {lookup, verify: () => ({ok: true}), verifyFile: () => ({ok: false, detail: 'no attestation'})});
  assert.match(refused.join('\n'), /the attestation of implementation\.json \(sha256:e{64}\) is not one the release workflow made from main: no attestation/);
});

test('a file is verified with every flag of the policy', () => {
  assert.deepEqual(verifyFileArgs('x/implementation.json'), ['attestation', 'verify', 'x/implementation.json', ...ATTESTATION_POLICY.flat()]);
});
