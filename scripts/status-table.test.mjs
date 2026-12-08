import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {EMPTY, END, START, collect, renderTable} from './status-table.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'status-table.mjs');
const fixture = JSON.parse(readFileSync(join(here, 'fixtures', 'result.good.json'), 'utf8'));

const run = (...args) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});

// The good fixture, at another version, with another digest, row count and run date.
function result(version, {passed = 5, failed = 0, digit = 'a', date = fixture.run.date} = {}) {
  const copy = structuredClone(fixture);
  copy.version = version;
  copy.image.tag = version;
  copy.register = copy.register.replace(/\/blob\/v[^/]+\//, `/blob/v${version}/`);
  copy.image.digest = `sha256:${digit.repeat(64)}`;
  copy.rows = {ran: passed + failed, passed, failed, skipped: 2};
  copy.run.date = date;
  return copy;
}

// A ledger: a temporary directory holding the given files, by relative path.
function ledger(files) {
  const root = mkdtempSync(join(tmpdir(), 'status-table-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), {recursive: true});
    writeFileSync(join(root, path), content);
  }
  return root;
}

const resultPath = (version) => `results/dpp-core/${version}/vc-jose-cose/result.json`;

test('an empty ledger prints the one sentence', () => {
  const root = ledger({'results/README.md': 'not a result'});
  assert.equal(renderTable(collect(join(root, 'results'))), EMPTY);
  assert.equal(EMPTY, 'No results yet. The first run follows the dpp-core 0.25.0 release.');
  const printed = run('--results', join(root, 'results'));
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout, `${EMPTY}\n`);
});

test('a results directory that does not exist is an empty ledger', () => {
  const root = ledger({});
  assert.equal(renderTable(collect(join(root, 'results'))), EMPTY);
});

test('two results list the newest version first, with the expected table', () => {
  const root = ledger({
    [resultPath('0.9.0')]: JSON.stringify(result('0.9.0', {passed: 4, digit: 'b', date: '2025-11-03T10:00:00Z'})),
    [resultPath('0.25.0')]: JSON.stringify(result('0.25.0')),
  });
  const table = renderTable(collect(join(root, 'results')));
  const commit = 'fedcba987654';
  assert.equal(
    table,
    [
      '| Project | Version | Suite | Rows | Artifact | Run date | Folder |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      `| dpp-core | 0.25.0 | vc-jose-cose (\`${commit}\`) | 5/5 (skipped 2) | image \`sha256:${'a'.repeat(12)}\` | 2026-01-02 | [results/dpp-core/0.25.0/vc-jose-cose](results/dpp-core/0.25.0/vc-jose-cose/) |`,
      `| dpp-core | 0.9.0 | vc-jose-cose (\`${commit}\`) | 4/4 (skipped 2) | image \`sha256:${'b'.repeat(12)}\` | 2025-11-03 | [results/dpp-core/0.9.0/vc-jose-cose](results/dpp-core/0.9.0/vc-jose-cose/) |`,
    ].join('\n'),
  );
});

test('a result the validator refuses is not tabled', () => {
  const bad = result('0.25.0');
  bad.extra = true;
  const root = ledger({[resultPath('0.25.0')]: JSON.stringify(bad)});
  const printed = run('--results', join(root, 'results'));
  assert.equal(printed.status, 1);
  assert.match(printed.stderr, /\/extra: not a member/);
});

test('--check passes on a README that holds the table, and fails on a stale one', () => {
  const root = ledger({[resultPath('0.25.0')]: JSON.stringify(result('0.25.0'))});
  const table = renderTable(collect(join(root, 'results')));
  const current = `# Title\n\n## Results\n\n${START}\n${table}\n${END}\n\nAfter the table.\n`;
  writeFileSync(join(root, 'current.md'), current);
  writeFileSync(join(root, 'stale.md'), current.replace(table, EMPTY));

  const passes = run('--results', join(root, 'results'), '--check', join(root, 'current.md'));
  assert.equal(passes.status, 0, passes.stderr);

  const fails = run('--results', join(root, 'results'), '--check', join(root, 'stale.md'));
  assert.equal(fails.status, 1);
  assert.match(fails.stderr, /the results table between the markers is out of date with .*results\/\./);
  assert.match(fails.stderr, /--write/);
});

test('--write puts the table in the README, and --check then passes', () => {
  const root = ledger({[resultPath('0.25.0')]: JSON.stringify(result('0.25.0'))});
  const readme = join(root, 'README.md');
  writeFileSync(readme, `# Title\n\n${START}\nold\n${END}\n`);
  const wrote = run('--results', join(root, 'results'), '--write', readme);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.match(readFileSync(readme, 'utf8'), /\| dpp-core \| 0\.25\.0 \| vc-jose-cose/);
  const checked = run('--results', join(root, 'results'), '--check', readme);
  assert.equal(checked.status, 0, checked.stderr);
});

test('a README without the markers is refused', () => {
  const root = ledger({'README.md': '# Title\n\nNo markers here.\n'});
  const checked = run('--results', join(root, 'results'), '--check', join(root, 'README.md'));
  assert.equal(checked.status, 1);
  assert.match(checked.stderr, /must hold <!-- results:start --> and then <!-- results:end -->/);
});

test('the repository README holds the table that results/ generates', () => {
  const repo = join(here, '..');
  const checked = run('--results', join(repo, 'results'), '--check', join(repo, 'README.md'));
  assert.equal(checked.status, 0, checked.stderr);
});

test('a DID result is tabled by the sha256 of its documents', () => {
  const did = result('0.26.0');
  delete did.image;
  did.documents = {file: 'implementation.json', sha256: 'd'.repeat(64)};
  did.suite.repository = 'https://github.com/w3c/did-test-suite';
  const table = renderTable([{project: 'dpp-core', version: '0.26.0', suite: 'did', result: did}]);
  assert.match(table.split('\n')[2], /\| did \(`fedcba987654`\) \| 5\/5 \(skipped 2\) \| documents `sha256:dddddddddddd` \| /);
});
