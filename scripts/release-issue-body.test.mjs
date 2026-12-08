import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ATTESTATION_POLICY} from './record-rules.mjs';
import {releaseIssueBody, verifyFileCommand} from './release-issue-body.mjs';

const DIGEST = `sha256:${'d'.repeat(64)}`;

test('the checklist names the folder, the verify command and the first-publish step', () => {
  const body = releaseIssueBody({project: 'dpp-core', version: '0.25.0', digest: DIGEST, runUrl: 'https://example.test/run', artifact: 'result-dpp-core-0.25.0'});
  assert.match(body, /results\/dpp-core\/0\.25\.0\/vc-jose-cose\//);
  assert.ok(body.includes(`gh attestation verify oci://ghcr.io/odal-node/vc-jose-cose-suite@${DIGEST} `), 'the command names the pushed digest');
  assert.match(body, /On the first publish only: make the GHCR package public/);
  assert.match(body, /update `submissions\/`/);
  assert.equal(body.match(/^- \[ \]/gm).length, 4);
});

// The person recording a result runs this command, so it is held to the same policy as
// the release workflow's own check: by digest, since a tag can be moved, and with every
// flag, since `--repo` alone accepts an attestation from any workflow and any branch.
test('the verify command checks the pushed digest under the release policy', () => {
  const body = releaseIssueBody({project: 'dpp-core', version: '0.26.0', digest: DIGEST, runUrl: 'u', artifact: 'a'});
  const command = body.match(/`(gh attestation verify [^`]*)`/)[1].split(' ');
  assert.equal(command[3], `oci://ghcr.io/odal-node/vc-jose-cose-suite@${DIGEST}`);
  for (const [flag, value] of ATTESTATION_POLICY) {
    const at = command.indexOf(flag);
    assert.ok(at > 0, `the command lacks ${flag}`);
    if (value !== undefined) assert.equal(command[at + 1], value, `${flag} is not ${value}`);
  }
  assert.ok(!command.includes('-R'), 'the command uses the short --repo form');
  assert.ok(!body.includes('vc-jose-cose-suite:0.26.0'), 'the command verifies a tag');
});

test('a DID release asks for the documents to be recorded and verified by file, under the policy', () => {
  const body = releaseIssueBody({suite: 'did', project: 'dpp-core', version: '0.26.0', digest: DIGEST, runUrl: 'u', artifact: 'result-dpp-core-0.26.0-did'});
  assert.match(body, /results\/dpp-core\/0\.26\.0\/did\//);
  assert.match(body, /attested them as `sha256:d{64}`/);
  assert.ok(!body.includes('oci://'), 'documents are verified by file, not as an image');
  assert.ok(!body.includes('GHCR'), 'a DID release publishes no package');
  const command = body.match(/`(gh attestation verify [^`]*)`/)[1];
  assert.equal(command, verifyFileCommand('implementation.json'));
  for (const [flag, value] of ATTESTATION_POLICY) {
    const words = command.split(' ');
    const at = words.indexOf(flag);
    assert.ok(at > 0, `the command lacks ${flag}`);
    if (value !== undefined) assert.equal(words[at + 1], value);
  }
});
