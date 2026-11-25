import {test} from 'node:test';
import assert from 'node:assert/strict';
import {releaseIssueBody} from './release-issue-body.mjs';

test('the checklist names the folder, the verify command and the first-publish step', () => {
  const body = releaseIssueBody({project: 'dpp-core', version: '0.25.0', digest: 'sha256:x', runUrl: 'https://example.test/run', artifact: 'result-dpp-core-0.25.0'});
  assert.match(body, /results\/dpp-core\/0\.25\.0\/vc-jose-cose\//);
  assert.match(body, /gh attestation verify oci:\/\/ghcr\.io\/odal-node\/vc-jose-cose-suite:0\.25\.0 -R odal-node\/dpp-interop/);
  assert.match(body, /On the first publish only: make the GHCR package public/);
  assert.match(body, /update `submissions\/`/);
  assert.equal(body.match(/^- \[ \]/gm).length, 4);
});
