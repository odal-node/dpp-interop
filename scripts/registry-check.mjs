// Whether the registry still serves what a result records, and whether what it serves
// carries the attestation the release workflow made.
//
//   node scripts/registry-check.mjs <result.json | directory>...
//
// For each image result: the image's version tag resolves to the digest the result
// records, and `gh attestation verify` accepts that digest under ATTESTATION_POLICY
// (`record-rules.mjs`). A version tag on GHCR can be moved, so a result whose tag now
// names other bytes is drift, whoever moved it. A documents result has no registry: its
// documents file, beside it, must carry the attestation the release workflow made, by
// the sha256 the result records.
//
// Exit status:  0  every result agrees with the registry;
//               1  one does not, and what differs is printed;
//               2  the registry or GitHub could not be asked, which is not agreement.
//
// The pull request workflow runs it on the results a change adds or edits, and the
// weekly ledger check uses its attestation check on every published version.

import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ATTESTATION_POLICY, IMAGE_NAME} from './record-rules.mjs';
import {lookup as registryLookup} from './registry-digest.mjs';
import {findResults} from './validate-results.mjs';

// The `gh` arguments that verify `reference`, an image by digest, under the policy.
export const verifyArgs = (reference) => ['attestation', 'verify', `oci://${reference}`, ...ATTESTATION_POLICY.flat()];

// The same for a file, verified by the sha256 of its bytes.
export const verifyFileArgs = (path) => ['attestation', 'verify', path, ...ATTESTATION_POLICY.flat()];

// Returns {ok, detail}. A refusal and a failure to ask look alike to `gh` (both exit 1),
// so both are a refusal here: a check that could not be made does not pass. `args` are
// the arguments for `reference`, an image's by default.
export function verifyAttestation(reference, run = spawnSync, args = verifyArgs) {
  const result = run('gh', args(reference), {encoding: 'utf8'});
  if (result.error) throw new Error(`cannot run gh: ${result.error.message}`);
  const detail = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n').slice(-5).join(' / ');
  return {ok: result.status === 0, detail};
}

// `results` is `[{file, result}]`. `lookup(reference)` answers as registry-digest's does,
// `verify(reference)` as verifyAttestation does, and `verifyFile(path)` the same for a
// file. Returns the problems, one per line.
export function checkRecorded(results, {lookup, verify, verifyFile}) {
  const problems = [];
  for (const {file, result} of results) {
    if (result.documents !== undefined) {
      const documents = join(dirname(file), result.documents.file);
      const attested = verifyFile(documents);
      if (!attested.ok) {
        problems.push(`${file}: the attestation of ${result.documents.file} (sha256:${result.documents.sha256}) is not one the release workflow made from main: ${attested.detail}`);
      }
      continue;
    }
    const recorded = result.image.digest;
    const tagged = `${IMAGE_NAME}:${result.version}`;
    const found = lookup(tagged);
    if (found.status === 'absent') {
      problems.push(`${file}: records ${recorded}, and the registry has no ${tagged}`);
    } else if (found.digest !== recorded) {
      problems.push(`${file}: records ${recorded}, and ${tagged} is ${found.digest}`);
    }
    const attested = verify(`${IMAGE_NAME}@${recorded}`);
    if (!attested.ok) {
      problems.push(`${file}: the attestation of ${recorded} is not one the release workflow made from main: ${attested.detail}`);
    }
  }
  return problems;
}

function main() {
  const targets = process.argv.slice(2);
  if (targets.length === 0) {
    console.error('usage: node scripts/registry-check.mjs <result.json | directory>...');
    process.exit(2);
  }
  let problems;
  let count = 0;
  try {
    const results = targets.flatMap((target) => {
      const files = findResults(target);
      if (files === null) throw new Error(`${target} does not exist`);
      return files.map((file) => ({file, result: JSON.parse(readFileSync(file, 'utf8'))}));
    });
    count = results.length;
    problems = checkRecorded(results, {
      lookup: registryLookup,
      verify: verifyAttestation,
      verifyFile: (path) => verifyAttestation(path, spawnSync, verifyFileArgs),
    });
  } catch (error) {
    console.error(`registry-check: ${error.message}`);
    process.exit(2);
  }
  for (const problem of problems) console.error(`ERROR: ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`registry-check: ${count} result(s) match the registry and carry the release attestation`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
