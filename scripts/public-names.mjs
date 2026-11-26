// Public names only. Every `odal-node/<name>` this repository mentions must name a
// repository on the list below. It is an allowlist on purpose: a list of names to forbid
// would itself name the repositories that must not be named.
//
//   node scripts/public-names.mjs     run in the repository, from its root
//
// It scans every file git tracks or would add (`git ls-files -co --exclude-standard`),
// so an ignored file is not read and a new one is. It prints file:line for each mention
// of a name that is not listed, and exits 1. A mention is `odal-node/<name>`, with or
// without `github.com/` in front, in any case. Three forms name no repository and are
// not read as one: a team handle (`@odal-node/<team>`, as CODEOWNERS writes it), an
// organisation REST path (`orgs/odal-node/<resource>`), and the organisation itself with
// nothing after it (`github.com/odal-node`). A `.git` suffix is part of the URL, not the
// name.

import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const ALLOWED = ['dpp-core', 'dpp-engine', 'dpp-web', '.github', 'dpp-interop', 'vc-jose-cose-suite'];

// The name is the run of name characters after `odal-node/`. The look-behinds refuse a
// team handle and an organisation path; a longer word in front (`xodal-node/`) is not the
// organisation either.
const MENTION = /(?<![A-Za-z0-9_.@-])(?<!orgs\/)odal-node\/([A-Za-z0-9._-]+)/gi;

// The unlisted mentions in `text`, as {line, name}, with the name as written.
export function unlistedMentions(text) {
  const found = [];
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(MENTION)) {
      const name = match[1].replace(/\.git$/i, '').replace(/\.+$/, '');
      if (!ALLOWED.includes(name.toLowerCase())) found.push({line: index + 1, name});
    }
  });
  return found;
}

// The files git tracks or would add, relative to `cwd`.
function candidateFiles(cwd) {
  const result = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {cwd, encoding: 'utf8'});
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr.trim()}`);
  return result.stdout.split('\0').filter(Boolean);
}

function main() {
  let files;
  try {
    files = candidateFiles(process.cwd());
  } catch (error) {
    console.error(`public-names: ${error.message}`);
    process.exit(2);
  }

  const failures = [];
  for (const file of files) {
    // Tracked but deleted from the working tree: nothing to read.
    if (!existsSync(file)) continue;
    for (const {line, name} of unlistedMentions(readFileSync(file, 'utf8'))) {
      failures.push(`${file}:${line}: odal-node/${name} is not on the list of public repositories`);
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) console.error(failure);
    console.error(`public-names: ${failures.length} mention(s) of a repository that is not on the list`);
    process.exit(1);
  }
  console.log(`public-names: ${files.length} file(s) scanned, and every repository they name is on the list`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
