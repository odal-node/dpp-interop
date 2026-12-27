// The weekly check that what was published and what was recorded still agree.
//
//   node scripts/ledger-check.mjs [--results results] [--findings findings.md]
//
// Five checks, over the image package, dpp-core's release tags and `results/`:
//
//   1. every published version tag of the image has a recorded result at
//      `results/dpp-core/<version>/vc-jose-cose/result.json`, once the image is
//      7 days old. A release is published first and recorded by a pull request, so
//      a week is the allowance for that, and a missing result after it is drift;
//   2. every dpp-core release tag from v0.25.0 on has an image;
//   3. every recorded result's version tag still names the digest it records. GHCR has
//      no immutable tags, so the release workflow refusing to push over a tag is the
//      only thing that keeps one, and a push from anywhere else is seen here;
//   4. `latest` names the same digest as the highest version tag;
//   5. `gh attestation verify` accepts every version-tagged digest under the release
//      policy (ATTESTATION_POLICY in `record-rules.mjs`), by digest, not by tag.
//
// The five are about the image, so they read the results that record one. A result
// that records documents (the DID suite's) has no image and no registry: a sixth check
// asks `gh attestation verify` whether the documents beside it still carry the release
// workflow's attestation, by their sha256. A seventh asks, for every result, whether
// its verdict is still signed.
//
// While the image package does not exist, each check passes with a note, because
// nothing has been published and nothing is owed, unless a result is recorded, which
// then names an image that is not there. The command exits 1 when a check fails,
// writes what failed to the findings file as Markdown, and exits 2 when it could not
// ask (no network, no token), which is not the same as a check passing.

import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {IMAGE_NAME as IMAGE} from './record-rules.mjs';
import {verifyAttestation, verifyFileArgs, verifyVerdict} from './registry-check.mjs';
import {findResults} from './validate-results.mjs';

export const GRACE_DAYS = 7;
export const FIRST_RELEASE = '0.25.0';
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;

export const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// `published` is `[{digest, tags: [string], createdAt: ISO string}]`, one per package
// version. `coreTags` are dpp-core's tag names. `recorded` is `[{path, version, digest}]`,
// one per result, with `path` under `results/` and `/` separators. `attestations` maps
// each version-tagged digest to `{ok, detail}`, its verification, or is null when it was
// not asked. Returns `{problems, notes}`.
export function evaluate({packageExists, published, coreTags, recorded, now, attestations}) {
  const problems = [];
  const notes = [];
  if (!packageExists) {
    for (const {path, digest} of recorded) {
      problems.push(`results/${path} records ${IMAGE}@${digest}, and the package does not exist.`);
    }
    if (recorded.length === 0) {
      notes.push('No image published yet: the package does not exist, so there is nothing to record, nothing owed for a release and nothing to verify.');
    }
    return {problems, notes};
  }

  // Each version tag, with when it was published and the digest it names.
  const versions = new Map();
  let latest;
  for (const {digest, tags, createdAt} of published) {
    for (const tag of tags ?? []) {
      if (SEMVER.test(tag)) versions.set(tag, {createdAt, digest});
      if (tag === 'latest') latest = digest;
    }
  }
  const ascending = [...versions.keys()].sort(compareVersions);

  // 1. A result for each published version.
  for (const version of ascending) {
    const {createdAt} = versions.get(version);
    if (recorded.some(({path}) => path === `dpp-core/${version}/vc-jose-cose/result.json`)) continue;
    const ageDays = (now - new Date(createdAt)) / 86_400_000;
    if (ageDays > GRACE_DAYS) {
      problems.push(`Image ${version} was published ${createdAt} and has no result at results/dpp-core/${version}/vc-jose-cose/result.json after ${GRACE_DAYS} days.`);
    } else {
      notes.push(`Image ${version} has no recorded result yet; it is ${ageDays.toFixed(1)} days old, inside the ${GRACE_DAYS}-day allowance.`);
    }
  }

  // 2. An image for each dpp-core release tag from the first one run here.
  for (const tag of coreTags.filter((t) => /^v[0-9]+\.[0-9]+\.[0-9]+$/.test(t)).map((t) => t.slice(1)).sort(compareVersions)) {
    if (compareVersions(tag, FIRST_RELEASE) < 0) continue;
    if (!versions.has(tag)) problems.push(`dpp-core v${tag} is tagged and has no image ${IMAGE}:${tag}.`);
  }

  // 3. Each recorded digest is still the one its version tag names.
  for (const {path, version, digest} of recorded) {
    const tagged = versions.get(version);
    if (tagged === undefined) {
      problems.push(`results/${path} records ${IMAGE}@${digest}, and the package has no tag ${version}.`);
    } else if (tagged.digest !== digest) {
      problems.push(`results/${path} records ${IMAGE}@${digest}, and ${IMAGE}:${version} is ${tagged.digest}.`);
    }
  }

  // 4. `latest` is the highest version.
  const highest = ascending.at(-1);
  if (highest !== undefined) {
    const expected = versions.get(highest).digest;
    if (latest === undefined) {
      problems.push(`No version of ${IMAGE} is tagged latest, and the highest release is ${highest} (${expected}).`);
    } else if (latest !== expected) {
      problems.push(`${IMAGE}:latest is ${latest}, and the highest release ${highest} is ${expected}.`);
    }
  }

  // 5. The attestation of every version, by digest.
  if (attestations === null) {
    notes.push('The attestations were not checked.');
  } else {
    for (const version of ascending) {
      const {digest} = versions.get(version);
      const attested = attestations.get(digest);
      if (attested === undefined) {
        problems.push(`The attestation of ${IMAGE}:${version} (${digest}) was not checked.`);
      } else if (!attested.ok) {
        problems.push(`gh attestation verify did not accept ${IMAGE}@${digest} (${version}) under the release policy: ${attested.detail}`);
      }
    }
  }
  return {problems, notes};
}

// ---- gathering, which asks GitHub and so is exercised by the weekly run itself ----

function run(command, args) {
  const result = spawnSync(command, args, {encoding: 'utf8'});
  if (result.error) throw new Error(`cannot run ${command}: ${result.error.message}`);
  return result;
}

// The package's versions, or null when the package does not exist (HTTP 404). A
// container version's name is the digest of its manifest.
function publishedVersions() {
  const result = run('gh', [
    'api', '--paginate', '/orgs/odal-node/packages/container/vc-jose-cose-suite/versions',
    '--jq', '.[] | [.name, .created_at, (.metadata.container.tags | join(","))] | @tsv',
  ]);
  if (result.status !== 0) {
    if (/HTTP 404|Not Found/i.test(result.stderr)) return null;
    throw new Error(`could not list the package versions: ${result.stderr.trim()}`);
  }
  return result.stdout.split('\n').filter(Boolean).map((line) => {
    const [digest, createdAt, tags] = line.split('\t');
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`a package version is named '${digest}', which is not a digest`);
    return {digest, createdAt, tags: tags ? tags.split(',') : []};
  });
}

function coreReleaseTags() {
  const result = run('git', ['ls-remote', '--tags', '--refs', 'https://github.com/odal-node/dpp-core.git', 'v*']);
  if (result.status !== 0) throw new Error(`could not list dpp-core's tags: ${result.stderr.trim()}`);
  return result.stdout.split('\n').filter(Boolean).map((line) => line.split('\trefs/tags/')[1]);
}

// Each image result under `dir`, with the version and digest it records.
function recordedResults(dir) {
  return (findResults(dir) ?? []).flatMap((file) => {
    const result = JSON.parse(readFileSync(file, 'utf8'));
    if (result.image === undefined) return [];
    return [{path: relative(dir, file).split(sep).join('/'), version: result.version, digest: result.image.digest}];
  });
}

// The sixth check: each documents result's file, beside it, still carries the release
// workflow's attestation. `verify(path)` answers as verifyAttestation does.
export function checkDocuments(dir, verify) {
  return (findResults(dir) ?? []).flatMap((file) => {
    const result = JSON.parse(readFileSync(file, 'utf8'));
    if (result.documents === undefined) return [];
    const attested = verify(join(dirname(file), result.documents.file));
    const path = relative(dir, file).split(sep).join('/');
    return attested.ok ? [] : [`${path}: its documents (sha256:${result.documents.sha256}) no longer carry the release workflow's attestation: ${attested.detail}`];
  });
}

// The seventh check: each result's verdict is still signed. `verify(file, result)`
// answers as verifyVerdict does.
export function checkVerdicts(dir, verify) {
  return (findResults(dir) ?? []).flatMap((file) => {
    const name = relative(dir, file).split(sep).join('/');
    // One that cannot be checked is a finding of its own, and hides none of the others.
    try {
      const signed = verify(file, JSON.parse(readFileSync(file, 'utf8')));
      return signed.ok ? [] : [`${name}: its verdict is not signed by the release workflow: ${signed.detail}`];
    } catch (error) {
      return [`${name}: its verdict could not be checked: ${error.message}`];
    }
  });
}

// The verification of each digest that carries a version tag, under the release policy.
function attestationsOf(published) {
  const digests = new Set(published.filter(({tags}) => tags.some((tag) => SEMVER.test(tag))).map(({digest}) => digest));
  return new Map([...digests].map((digest) => [digest, verifyAttestation(`${IMAGE}@${digest}`)]));
}

function main() {
  const args = process.argv.slice(2);
  const options = {results: 'results', findings: 'findings.md'};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]?.replace(/^--/, '');
    if (!(name in options) || args[i + 1] === undefined) {
      console.error('usage: node scripts/ledger-check.mjs [--results results] [--findings findings.md]');
      process.exit(2);
    }
    options[name] = args[i + 1];
  }
  let outcome;
  try {
    const published = publishedVersions();
    outcome = evaluate({
      packageExists: published !== null,
      published: published ?? [],
      coreTags: published === null ? [] : coreReleaseTags(),
      recorded: recordedResults(options.results),
      now: new Date(),
      attestations: published === null ? null : attestationsOf(published),
    });
    outcome.problems.push(...checkDocuments(options.results, (path) => verifyAttestation(path, spawnSync, verifyFileArgs)));
    outcome.problems.push(...checkVerdicts(options.results, verifyVerdict));
  } catch (error) {
    console.error(`ledger-check: ${error.message}`);
    process.exit(2);
  }
  for (const note of outcome.notes) console.log(`note: ${note}`);
  if (outcome.problems.length === 0) {
    console.log('ledger-check: the image package, dpp-core\'s release tags and results/ agree');
    return;
  }
  for (const problem of outcome.problems) console.error(`ERROR: ${problem}`);
  writeFileSync(options.findings, `${outcome.problems.map((problem) => `- ${problem}`).join('\n')}\n`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
