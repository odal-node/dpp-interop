// Says, as text, what `gh attestation verify --format json` returned for one pushed
// image, for a result's `verify.txt`.
//
//   node scripts/attestation-summary.mjs <verify.json> <image> <sha256:digest>
//
// `gh attestation verify` prints its verdict only to a terminal. On a runner, and
// wherever its output is redirected, it exits 0 and prints nothing, which is how the
// first release's `verify.txt` came to be empty. Its JSON form is printed everywhere,
// so the release asks for that and this writes what a reader of the result needs from
// it. It fails unless at least one verified attestation names the image and the pushed
// digest, so an empty or unrelated answer is never recorded as a verification.
//
// Exit 0: the summary is on stdout. Exit 1: no attestation of that image and digest,
// or an answer that is not what this expects. Exit 2: wrong arguments.

import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const DIGEST = /^sha256:[0-9a-f]{64}$/;

function need(value, what) {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`the verified attestation carries no ${what}`);
  }
  return value;
}

export function summarise(results, image, digest) {
  if (!DIGEST.test(digest)) throw new Error(`${digest} is not a sha256 digest`);
  if (!Array.isArray(results)) throw new Error('gh attestation verify returned no list of attestations');
  const hex = digest.slice('sha256:'.length);
  const matching = results
    .map((result) => result?.verificationResult)
    .filter((verified) =>
      (verified?.statement?.subject ?? []).some((s) => s?.name === image && s?.digest?.sha256 === hex),
    );
  if (matching.length === 0) throw new Error(`no verified attestation names ${image}@${digest}`);

  const lines = [`gh attestation verify accepted ${matching.length} attestation(s) for ${image}@${digest}`];
  for (const verified of matching) {
    const certificate = verified.signature?.certificate ?? {};
    lines.push(
      '',
      `predicate type:     ${need(verified.statement.predicateType, 'predicate type')}`,
      `signed by:          ${need(certificate.subjectAlternativeName, 'signer identity')}`,
      `source:             ${need(certificate.sourceRepositoryURI, 'source repository')} at ${need(certificate.sourceRepositoryDigest, 'source commit')} (${need(certificate.sourceRepositoryRef, 'source ref')})`,
      `run:                ${need(certificate.runInvocationURI, 'run')}`,
      `certificate issuer: ${need(certificate.issuer, 'certificate issuer')}`,
    );
    for (const stamp of verified.verifiedTimestamps ?? []) {
      lines.push(`timestamp (${need(stamp?.type, 'timestamp type')}):   ${need(stamp?.timestamp, 'timestamp')}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function main() {
  const [file, image, digest, ...rest] = process.argv.slice(2);
  if (!file || !image || !digest || rest.length > 0) {
    console.error('usage: node scripts/attestation-summary.mjs <verify.json> <image> <sha256:digest>');
    process.exit(2);
  }
  try {
    process.stdout.write(summarise(JSON.parse(readFileSync(file, 'utf8')), image, digest));
  } catch (error) {
    console.error(`attestation-summary: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
