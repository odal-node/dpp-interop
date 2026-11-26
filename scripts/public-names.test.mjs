import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {unlistedMentions} from './public-names.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'public-names.mjs');
// Built at run time, so that this file never writes out a repository name that is not
// on the list.
const INVENTED = ['odal-node', 'not-a-public-repo'].join('/');

// A git repository in a temporary directory, holding the given files by relative path.
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'public-names-'));
  spawnSync('git', ['init', '--quiet'], {cwd: root});
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), {recursive: true});
    writeFileSync(join(root, path), content);
  }
  return root;
}

const scan = (root) => spawnSync(process.execPath, [script], {cwd: root, encoding: 'utf8'});

test('the names on the list pass, in every form they are written', () => {
  const root = repo({
    'README.md': 'See github.com/odal-node/dpp-core and https://github.com/odal-node/dpp-interop/blob/main/x.\n',
    'images.md': 'ghcr.io/odal-node/vc-jose-cose-suite:0.25.0 and odal-node/dpp-engine\n',
    'git.md': 'git clone https://github.com/odal-node/dpp-core.git\n',
    'dot.md': 'The default settings are in odal-node/.github, and the site is github.com/odal-node/dpp-web.\n',
    'org.md': 'The organisation is at github.com/odal-node.\n',
    'CODEOWNERS': '* @odal-node/maintainers\n/legal/ @odal-node/legal\n',
    'ledger.mjs': "const path = '/orgs/odal-node/packages/container/vc-jose-cose-suite/versions';\n",
  });
  const out = scan(root);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /every repository they name is on the list/);
});

test('an invented name that is not listed fails, with its file and line', () => {
  const root = repo({'notes.md': `first line\nsee github.com/${INVENTED}\n`});
  const out = scan(root);
  assert.equal(out.status, 1);
  assert.ok(out.stderr.includes(`notes.md:2: ${INVENTED}`), out.stderr);
});

test('a repository path under the API is a repository, not the organisation', () => {
  const root = repo({'api.md': `/repos/${INVENTED}/issues\n`});
  const out = scan(root);
  assert.equal(out.status, 1);
  assert.ok(out.stderr.includes('api.md:1:'), out.stderr);
});

test('the name is matched in any case, and a .git suffix is no escape', () => {
  const upper = ['ODAL-NODE', 'NOT-A-PUBLIC-REPO.git'].join('/');
  const root = repo({'case.md': `line one\n${upper}\n`});
  const out = scan(root);
  assert.equal(out.status, 1);
  assert.ok(out.stderr.includes('case.md:2:'), out.stderr);
});

test('an ignored file is not read, and an untracked file that is not ignored is', () => {
  const root = repo({'.gitignore': 'ignored.txt\n', 'ignored.txt': `${INVENTED}\n`});
  assert.equal(scan(root).status, 0, 'an ignored file names nothing that is checked');
  writeFileSync(join(root, 'new.md'), `${INVENTED}\n`);
  const out = scan(root);
  assert.equal(out.status, 1);
  assert.ok(out.stderr.includes('new.md:1:'), out.stderr);
});

test('unlistedMentions reports the name without its suffix or trailing dot', () => {
  assert.deepEqual(unlistedMentions(`odal-node/dpp-core.git and odal-node/${['zz', 'top'].join('')}.\n`), [
    {line: 1, name: 'zztop'},
  ]);
});

test('the repository names only public repositories', () => {
  const out = spawnSync(process.execPath, [script], {cwd: join(here, '..'), encoding: 'utf8'});
  assert.equal(out.status, 0, out.stderr);
});
