// The weekly check that what was published and what was recorded still agree.
//
//   node scripts/ledger-check.mjs [--results results] [--findings findings.md]
//
// Three checks, over the image package, dpp-core's release tags and `results/`:
//
//   1. every published version tag of the image has a recorded result at
//      `results/dpp-core/<version>/vc-jose-cose/result.json`, once the image is
//      7 days old. A release is published first and recorded by a pull request, so
//      a week is the allowance for that, and a missing result after it is drift;
//   2. every dpp-core release tag from v0.25.0 on has an image;
//   3. `gh attestation verify` accepts `:latest`.
//
// While the image package does not exist, each check passes with a note, because
// nothing has been published and nothing is owed. The command exits 1 when a check
// fails, writes what failed to the findings file as Markdown, and exits 2 when it
// could not ask (no network, no token), which is not the same as a check passing.

import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, writeFileSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

export const IMAGE = 'ghcr.io/odal-node/vc-jose-cose-suite';
export const GRACE_DAYS = 7;
export const FIRST_RELEASE = '0.25.0';
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;

export const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// `published` is `[{tags: [string], createdAt: ISO string}]`, one per package version.
// `coreTags` are dpp-core's tag names. `resultPaths` are paths under `results/`, with
// `/` separators. `latest` is `{ok, detail}`, the verification of `:latest`, or null
// when it was not asked. Returns `{problems, notes}`.
export function evaluate({packageExists, published, coreTags, resultPaths, now, latest}) {
  const problems = [];
  const notes = [];
  if (!packageExists) {
    notes.push('No image published yet: the package does not exist, so there is nothing to record, nothing owed for a release and nothing to verify.');
    return {problems, notes};
  }

  // 1. A result for each published version.
  const versions = new Map();
  for (const {tags, createdAt} of published) {
    for (const tag of tags ?? []) if (SEMVER.test(tag)) versions.set(tag, createdAt);
  }
  for (const [version, createdAt] of [...versions].sort(([a], [b]) => compareVersions(a, b))) {
    if (resultPaths.has(`dpp-core/${version}/vc-jose-cose/result.json`)) continue;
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

  // 3. The attestation of `:latest`.
  if (latest === null) {
    notes.push('The attestation of :latest was not checked.');
  } else if (!latest.ok) {
    problems.push(`gh attestation verify did not accept ${IMAGE}:latest: ${latest.detail}`);
  }
  return {problems, notes};
}

// ---- gathering, which asks GitHub and so is exercised by the weekly run itself ----

function run(command, args) {
  const result = spawnSync(command, args, {encoding: 'utf8'});
  if (result.error) throw new Error(`cannot run ${command}: ${result.error.message}`);
  return result;
}

// The package's versions, or null when the package does not exist (HTTP 404).
function publishedVersions() {
  const result = run('gh', [
    'api', '--paginate', '/orgs/odal-node/packages/container/vc-jose-cose-suite/versions',
    '--jq', '.[] | [.created_at, (.metadata.container.tags | join(","))] | @tsv',
  ]);
  if (result.status !== 0) {
    if (/HTTP 404|Not Found/i.test(result.stderr)) return null;
    throw new Error(`could not list the package versions: ${result.stderr.trim()}`);
  }
  return result.stdout.split('\n').filter(Boolean).map((line) => {
    const [createdAt, tags] = line.split('\t');
    return {createdAt, tags: tags ? tags.split(',') : []};
  });
}

function coreReleaseTags() {
  const result = run('git', ['ls-remote', '--tags', '--refs', 'https://github.com/odal-node/dpp-core.git', 'v*']);
  if (result.status !== 0) throw new Error(`could not list dpp-core's tags: ${result.stderr.trim()}`);
  return result.stdout.split('\n').filter(Boolean).map((line) => line.split('\trefs/tags/')[1]);
}

function resultFiles(dir) {
  if (!existsSync(dir)) return new Set();
  const found = [];
  const walk = (path) => {
    for (const entry of readdirSync(path, {withFileTypes: true})) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'result.json') found.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return new Set(found);
}

function verifyLatest() {
  const result = run('gh', ['attestation', 'verify', `oci://${IMAGE}:latest`, '-R', 'odal-node/dpp-interop']);
  return {ok: result.status === 0, detail: `${result.stdout}${result.stderr}`.trim().split('\n').slice(-5).join(' / ')};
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
      resultPaths: resultFiles(options.results),
      now: new Date(),
      latest: published === null ? null : verifyLatest(),
    });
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
