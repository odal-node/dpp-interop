// The digest the registry holds for an image reference, and a plain answer when it holds none.
//
//   node scripts/registry-digest.mjs ghcr.io/odal-node/vc-jose-cose-suite:0.25.0
//
// Exit status:  0  the digest is printed on stdout;
//               3  the registry says the reference does not exist;
//               1  anything else: no login, a network failure, a registry error.
//
// The distinction is the point. GHCR has no immutable tags, so the workflows decide
// whether a version tag is free before they push to it, and whether a release has an
// image before they point `latest` at it. Treating every failed lookup as "absent",
// as a bare `if docker buildx imagetools inspect` does, would push over a tag that
// exists whenever the lookup failed for another reason, and would move `latest` back
// to an older release on a network error. Only the registry's own "not found" counts.

import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const ABSENT = 3;

// What the registry says for a reference that does not exist: a missing manifest, a
// missing repository (before the first push), or a missing tag.
const NOT_FOUND = /not found|manifest unknown|name unknown|MANIFEST_UNKNOWN|NAME_UNKNOWN/i;

// Returns {status: 'present', digest}, {status: 'absent'} or throws.
export function lookup(reference, run = spawnSync) {
  const result = run('docker', ['buildx', 'imagetools', 'inspect', reference, '--format', '{{.Manifest.Digest}}'], {encoding: 'utf8'});
  if (result.error) throw new Error(`cannot run docker: ${result.error.message}`);
  if (result.status === 0) {
    const digest = result.stdout.trim();
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`the registry answered with something that is not a digest: '${digest}'`);
    return {status: 'present', digest};
  }
  if (NOT_FOUND.test(result.stderr ?? '')) return {status: 'absent'};
  throw new Error(`looking up ${reference} failed for a reason other than absence: ${(result.stderr ?? '').trim()}`);
}

function main() {
  const reference = process.argv[2];
  if (!reference) {
    console.error('usage: node scripts/registry-digest.mjs <image reference>');
    process.exit(2);
  }
  try {
    const found = lookup(reference);
    if (found.status === 'absent') {
      console.error(`registry-digest: ${reference} is not in the registry`);
      process.exit(ABSENT);
    }
    console.log(found.digest);
  } catch (error) {
    console.error(`registry-digest: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
