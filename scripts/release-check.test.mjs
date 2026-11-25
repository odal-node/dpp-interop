import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkRelease, workspaceVersion} from './release-check.mjs';

const cargo = (version) => `[workspace]\nmembers = []\n\n[workspace.package]\nversion = "${version}"\nedition = "2024"\n\n[dependencies]\nserde = { version = "1" }\n`;

// A repository whose `main` is two commits, with the tags the cases need. Identity is
// given on the command line so the test reads no one's git configuration.
function repository() {
  const dir = mkdtempSync(join(tmpdir(), 'release-check-'));
  const run = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', '-C', dir, ...args], {
      encoding: 'utf8',
    }).trim();
  const commit = (version) => {
    writeFileSync(join(dir, 'Cargo.toml'), cargo(version));
    run('add', 'Cargo.toml');
    run('commit', '-q', '-m', `v${version}`);
    return run('rev-parse', 'HEAD');
  };
  run('init', '-q', '-b', 'main');
  const first = commit('0.25.0');
  run('tag', 'v0.25.0');
  const second = commit('0.25.1');
  run('tag', 'v0.25.1');
  // Tagged with the wrong version in Cargo.toml.
  run('tag', 'v0.26.0', first);
  // A commit that main does not contain.
  run('switch', '-q', '-c', 'side');
  commit('0.27.0');
  run('tag', 'v0.27.0');
  run('tag', 'v0.27.0-rc.1');
  run('switch', '-q', 'main');
  return {dir, first, second, main: 'main'};
}

const base = (r) => ({project: 'dpp-core', repo: r.dir, main: r.main});

test('a tag on main whose Cargo.toml states the version is accepted, at its own commit', () => {
  const r = repository();
  assert.equal(checkRelease({...base(r), version: '0.25.0'}), r.first);
  assert.equal(checkRelease({...base(r), version: '0.25.1'}), r.second);
});

test('a project that is not run here is refused', () => {
  const r = repository();
  assert.throws(() => checkRelease({...base(r), project: 'dpp-engine', version: '0.25.0'}), /not one that is run here/);
});

test('a version that is not three numbers is refused', () => {
  const r = repository();
  for (const version of ['0.27.0-rc.1', '1.2', 'v0.25.0', '0.25.0 ', '']) {
    assert.throws(() => checkRelease({...base(r), version}), /is not v<MAJOR>/, JSON.stringify(version));
  }
});

test('a tag that does not exist is refused', () => {
  const r = repository();
  assert.throws(() => checkRelease({...base(r), version: '9.9.9'}), /does not exist/);
});

test('a tag off main is refused', () => {
  const r = repository();
  assert.throws(() => checkRelease({...base(r), version: '0.27.0'}), /not on main/);
});

test('a tag that disagrees with Cargo.toml is refused', () => {
  const r = repository();
  assert.throws(() => checkRelease({...base(r), version: '0.26.0'}), /Cargo\.toml states, 0\.25\.0/);
});

test('a checkout with no main is refused, not passed unchecked', () => {
  const r = repository();
  assert.throws(() => checkRelease({...base(r), main: 'origin/main', version: '0.25.0'}), /needs full history/);
});

test('only the [workspace.package] version counts', () => {
  assert.equal(workspaceVersion(cargo('1.2.3')), '1.2.3');
  assert.equal(workspaceVersion('[package]\nversion = "9.9.9"\n'), null);
  assert.equal(workspaceVersion('[ workspace.package ] # c\n  version = "4.5.6"\n'), '4.5.6');
});
