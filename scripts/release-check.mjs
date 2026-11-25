// Refuses a dpp-core release tag that does not name a release of dpp-core's main.
//
//   node scripts/release-check.mjs --project dpp-core --version 0.25.0 \
//     --repo <dpp-core checkout with full history> [--main origin/main]
//
// Prints the commit the tag points at, and nothing else, on stdout. Anything else it
// has to say goes to stderr. It exits 1, naming the rule, unless all of these hold:
//
//   - the project is one this repository runs, which today is dpp-core only;
//   - the tag `v<version>` is `v` and three numbers, so a pre-release or a branch
//     name cannot be released here by mistake;
//   - the tag exists in the checkout, and its commit is main itself or an ancestor of
//     it. A shallow checkout holds no main to compare with, so that fails and does
//     not pass unchecked;
//   - `[workspace.package] version` in the root Cargo.toml AT THAT COMMIT is
//     `<version>`. The version has one home, and a tag that disagrees with it names a
//     release the code does not say it is.
//
// The same two rules dpp-core's own tag check holds a release to, but read here from
// the outside: dpp-core's script is at the commit being judged, and may not be there
// at all for an older one.

import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const PROJECTS = ['dpp-core'];
const TAG = /^v[0-9]+\.[0-9]+\.[0-9]+$/;

// `[workspace.package] version` of a Cargo.toml text, or null. A `version` key in any
// other table (a dependency, a `[package]`) is not the release's. TOML lets a line be
// indented and a header carry spaces inside its brackets and a comment after it.
export function workspaceVersion(cargoToml) {
  let inTable = false;
  for (const line of cargoToml.split('\n')) {
    if (/^\s*\[/.test(line)) {
      inTable = /^\s*\[\s*workspace\.package\s*\]\s*(#.*)?$/.test(line);
      continue;
    }
    const version = inTable && line.match(/^\s*version\s*=\s*"([^"]*)"/);
    if (version) return version[1];
  }
  return null;
}

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
}

function gitOk(repo, ...args) {
  try {
    return git(repo, ...args);
  } catch {
    return null;
  }
}

// Returns the commit of the tag, or throws an Error saying which rule it breaks.
export function checkRelease({project, version, repo, main = 'origin/main'}) {
  if (!PROJECTS.includes(project)) throw new Error(`the project '${project}' is not one that is run here (${PROJECTS.join(', ')})`);
  const tag = `v${version}`;
  if (!TAG.test(tag)) throw new Error(`the tag '${tag}' is not v<MAJOR>.<MINOR>.<PATCH>`);

  const mainCommit = gitOk(repo, 'rev-parse', '--verify', '--quiet', `${main}^{commit}`);
  if (!mainCommit) {
    throw new Error(`${main} is not in the checkout, so the tag cannot be checked against it (it needs full history)`);
  }
  const commit = gitOk(repo, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`);
  if (!commit) throw new Error(`the tag ${tag} does not exist in the checkout`);

  if (gitOk(repo, 'merge-base', '--is-ancestor', commit, main) === null) {
    throw new Error(`${tag} points at ${commit}, which is not on ${main}`);
  }
  const cargo = gitOk(repo, 'show', `${commit}:Cargo.toml`);
  if (cargo === null) throw new Error(`the tagged commit ${commit} has no Cargo.toml`);
  const stated = workspaceVersion(cargo);
  if (stated === null) throw new Error(`the Cargo.toml at ${commit} states no [workspace.package] version`);
  if (stated !== version) throw new Error(`${tag} does not match the version its commit's Cargo.toml states, ${stated}`);
  return commit;
}

function main() {
  const options = {main: 'origin/main'};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i]?.replace(/^--/, '');
    if (!['project', 'version', 'repo', 'main'].includes(name) || args[i + 1] === undefined) {
      console.error('usage: node scripts/release-check.mjs --project dpp-core --version X.Y.Z --repo <checkout> [--main origin/main]');
      process.exit(2);
    }
    options[name] = args[i + 1];
  }
  try {
    const commit = checkRelease(options);
    console.error(`release-check: v${options.version} is ${commit}, on ${options.main}, and Cargo.toml states ${options.version}`);
    console.log(commit);
  } catch (error) {
    console.error(`release-check: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
