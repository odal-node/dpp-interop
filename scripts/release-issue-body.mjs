// The body of the issue that a release run opens so that its result is recorded.
//
//   node scripts/release-issue-body.mjs --project dpp-core --version 0.25.0 \
//     --digest sha256:<64 hex> --run-url <url> --artifact <name> [--suite did | battery]
//
// For the VC-JOSE-COSE suite, `--digest` is the image's. For the others it is the
// sha256 of the documents the run attested, which a person verifies by file.
//
// Nothing writes a result into this repository from a workflow: no job holds
// `contents: write`. A person adds it through a pull request, and this is that
// person's checklist.

import {pathToFileURL} from 'node:url';
import {ATTESTATION_POLICY, IMAGE_NAME} from './record-rules.mjs';

// The command a person runs to check the attestation: by the digest that was pushed,
// since a tag on GHCR can be moved, and under the release policy, since `--repo` alone
// accepts an attestation that any workflow of this repository made, from any branch.
export const verifyCommand = (digest) =>
  ['gh attestation verify', `oci://${IMAGE_NAME}@${digest}`, ...ATTESTATION_POLICY.flat()].join(' ');

// The same for the documents of a DID result, verified by the sha256 of the file.
export const verifyFileCommand = (file) => ['gh attestation verify', file, ...ATTESTATION_POLICY.flat()].join(' ');

export function didIssueBody({project, version, digest, runUrl, artifact}) {
  return `The release run for ${project} ${version} ran the W3C DID test suite over the DID documents the release produced, and attested them as \`${digest}\`.

Run: ${runUrl}
Artifact: \`${artifact}\` (the result, the documents, the suite's raw report and the attestation check)

- [ ] Add the artifact's files through a pull request, to \`results/${project}/${version}/did/\`.
- [ ] Verify the attestation, from that folder: \`${verifyFileCommand('implementation.json')}\`.
`;
}

export function batteryIssueBody({project, version, digest, runUrl, artifact}) {
  return `The release run for ${project} ${version} had its battery documents judged by the European Commission's validator and by dpp-core's own judge, and attested the list of them as \`${digest}\`.

Run: ${runUrl}
Artifact: \`${artifact}\` (the result, the documents, the report of both programs and the attestation check)

- [ ] Add the artifact's files through a pull request, to \`results/${project}/${version}/battery/\`.
- [ ] Verify the attestation, from that folder: \`${verifyFileCommand('documents.json')}\`.
- [ ] Follow "Check it yourself" in the README with one of the files, before the result is merged.
`;
}

export function releaseIssueBody({project, version, digest, runUrl, artifact, suite = 'vc-jose-cose'}) {
  if (suite === 'battery') return batteryIssueBody({project, version, digest, runUrl, artifact});
  if (suite === 'did') return didIssueBody({project, version, digest, runUrl, artifact});
  return `The release run for ${project} ${version} pushed \`${digest}\`.

Run: ${runUrl}
Artifact: \`${artifact}\` (the result, the suite's raw report and the attestation check)

- [ ] Add the artifact's files through a pull request, to \`results/${project}/${version}/vc-jose-cose/\`.
- [ ] Verify the attestation: \`${verifyCommand(digest)}\`.
- [ ] On the first publish only: make the GHCR package public in its package settings.
- [ ] If the features the harness implements changed, update \`submissions/\`.
`;
}

function main() {
  const options = {};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]?.replace(/^--/, '');
    if (!['project', 'version', 'digest', 'run-url', 'artifact', 'suite'].includes(name) || args[i + 1] === undefined) {
      console.error('usage: node scripts/release-issue-body.mjs --project P --version V --digest D --run-url U --artifact A [--suite vc-jose-cose | did | battery]');
      process.exit(2);
    }
    options[name] = args[i + 1];
  }
  if (['project', 'version', 'digest', 'run-url', 'artifact'].some((name) => options[name] === undefined)) {
    console.error('release-issue-body: --project, --version, --digest, --run-url and --artifact are required');
    process.exit(2);
  }
  if (options.suite !== undefined && !['vc-jose-cose', 'did', 'battery'].includes(options.suite)) {
    console.error('release-issue-body: --suite is vc-jose-cose, did or battery');
    process.exit(2);
  }
  process.stdout.write(releaseIssueBody({...options, runUrl: options['run-url']}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
