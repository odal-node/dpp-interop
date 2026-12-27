// Whether the registry still serves what a result records, and whether what it serves
// carries the attestation the release workflow made.
//
//   node scripts/registry-check.mjs <result.json | directory>...
//   node scripts/registry-check.mjs --image <project>/<version> <sha256:digest>
//
// For each image result: the image's version tag resolves to the digest the result
// records, and `gh attestation verify` accepts that digest under ATTESTATION_POLICY
// (`record-rules.mjs`). A version tag on GHCR can be moved, so a result whose tag now
// names other bytes is drift, whoever moved it. A documents result has no registry: its
// documents file, beside it, must carry the attestation the release workflow made, by
// the sha256 the result records.
//
// Each result's image or documents must also carry the signed verdict of that result:
// the one `verdict.mjs` makes from the result and the report beside it.
//
// The second form asks only whether one image carries both attestations, the build
// provenance and a signed verdict. The release workflow runs it on the image it is about
// to call `latest`, which need not be the one that run published.
//
// Exit status:  0  every result agrees with the registry;
//               1  one does not, and what differs is printed;
//               2  the registry or GitHub could not be asked, which is not agreement.
//
// The pull request workflow runs it on the results a change adds or edits, and the
// weekly ledger check uses its attestation check on every published version, and its
// verdict check on every result.

import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ATTESTATION_POLICY, IMAGE_NAME, predates, RECORDED_BEFORE_VERDICTS, VERDICT_POLICY} from './record-rules.mjs';
import {lookup as registryLookup} from './registry-digest.mjs';
import {findResults} from './validate-results.mjs';
import {isSigned, verdictOf} from './verdict.mjs';

// The `gh` arguments that verify `reference`, an image by digest, under the policy.
export const verifyArgs = (reference) => ['attestation', 'verify', `oci://${reference}`, ...ATTESTATION_POLICY.flat()];

// The same under the policy of the signed verdict.
export const verifyVerdictArgs = (reference) => ['attestation', 'verify', `oci://${reference}`, ...VERDICT_POLICY.flat()];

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

// Whether `result`, read from `file`, was recorded before verdicts were signed and is
// still, byte for byte, what was recorded then. Only such a result has no verdict to ask
// for. An edited one is asked for its verdict, as any other is.
export function isFromBeforeVerdicts(file, result) {
  if (!predates(result, 'verdict')) return false;
  const {files} = RECORDED_BEFORE_VERDICTS[`${result.project}/${result.version}`];
  const sha256 = (name) => createHash('sha256').update(readFileSync(join(dirname(file), name))).digest('hex');
  return Object.keys(files).every((name) => sha256(name) === files[name]);
}

// Whether what `result` records, read from `file`, carries that result's signed verdict.
// Returns {ok, detail}, as verifyAttestation does.
export function verifyVerdict(file, result, run = spawnSync) {
  if (isFromBeforeVerdicts(file, result)) return {ok: true, detail: ''};
  const verdict = verdictOf(result, readFileSync(join(dirname(file), 'report.json')));
  const subject = result.documents === undefined ? `oci://${IMAGE_NAME}@${result.image.digest}` : join(dirname(file), result.documents.file);
  const answer = run('gh', ['attestation', 'verify', subject, ...VERDICT_POLICY.flat(), '--format', 'json'], {encoding: 'utf8'});
  if (answer.error) throw new Error(`cannot run gh: ${answer.error.message}`);
  if (answer.status !== 0) return {ok: false, detail: (answer.stderr ?? '').trim().split('\n').slice(-5).join(' / ')};
  return isSigned(JSON.parse(answer.stdout), verdict)
    ? {ok: true, detail: ''}
    : {ok: false, detail: 'a verdict is signed, and it is not the one this result and its report make'};
}

// Problems with the attestations of one image: its provenance and its signed verdict. The
// image of a release recorded before verdicts were signed is excused from the second.
export function checkImage(release, digest, run = spawnSync) {
  const reference = `${IMAGE_NAME}@${digest}`;
  const provenance = verifyAttestation(reference, run);
  const problems = provenance.ok ? [] : [`${release}: ${digest} has no build provenance from the release workflow: ${provenance.detail}`];
  if (RECORDED_BEFORE_VERDICTS[release]?.image === digest) return problems;
  const verdict = verifyAttestation(reference, run, verifyVerdictArgs);
  return verdict.ok ? problems : [...problems, `${release}: ${digest} has no signed verdict: ${verdict.detail}`];
}

// `results` is `[{file, result}]`. `lookup(reference)` answers as registry-digest's does,
// `verify(reference)` as verifyAttestation does, `verifyFile(path)` the same for a file,
// and `verdict(file, result)` as verifyVerdict does. Returns the problems, one per line.
export function checkRecorded(results, {lookup, verify, verifyFile, verdict}) {
  const problems = [];
  for (const {file, result} of results) {
    const signed = verdict(file, result);
    if (!signed.ok) problems.push(`${file}: its verdict is not signed by the release workflow: ${signed.detail}`);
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
  const ofImage = targets[0] === '--image';
  if (targets.length === 0 || (ofImage && !(targets.length === 3 && /^sha256:[0-9a-f]{64}$/.test(targets[2])))) {
    console.error('usage: node scripts/registry-check.mjs <result.json | directory>...');
    console.error('       node scripts/registry-check.mjs --image <project>/<version> <sha256:digest>');
    process.exit(2);
  }
  if (ofImage) {
    const problems = checkImage(targets[1], targets[2]);
    for (const problem of problems) console.error(`ERROR: ${problem}`);
    process.exit(problems.length > 0 ? 1 : 0);
  }
  let problems;
  let count = 0;
  let excused = 0;
  try {
    const results = targets.flatMap((target) => {
      const files = findResults(target);
      if (files === null) throw new Error(`${target} does not exist`);
      return files.map((file) => ({file, result: JSON.parse(readFileSync(file, 'utf8'))}));
    });
    count = results.length;
    excused = results.filter(({file, result}) => isFromBeforeVerdicts(file, result)).length;
    problems = checkRecorded(results, {
      lookup: registryLookup,
      verify: verifyAttestation,
      verifyFile: (path) => verifyAttestation(path, spawnSync, verifyFileArgs),
      verdict: verifyVerdict,
    });
  } catch (error) {
    console.error(`registry-check: ${error.message}`);
    process.exit(2);
  }
  for (const problem of problems) console.error(`ERROR: ${problem}`);
  if (problems.length > 0) process.exit(1);
  const note = excused > 0 ? `; ${excused} recorded before verdicts were signed, and has none` : '';
  console.log(`registry-check: ${count} result(s) match the registry and carry the release attestations${note}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
