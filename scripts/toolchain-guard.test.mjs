import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {builderVersion, DEFAULT_DOCKERFILE, guard, pinnedChannel} from './toolchain-guard.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'toolchain-guard.mjs');
const DOCKERFILE = readFileSync(DEFAULT_DOCKERFILE, 'utf8');
const toml = (channel) => `[toolchain]\nchannel = "${channel}"\ncomponents = ["rustfmt"]\n`;

function core(channel) {
  const root = mkdtempSync(join(tmpdir(), 'toolchain-guard-'));
  writeFileSync(join(root, 'rust-toolchain.toml'), toml(channel));
  return root;
}

test('reads the builder version from the real Dockerfile', () => {
  assert.match(builderVersion(DOCKERFILE), /^\d+\.\d+\.\d+$/);
});

test('reads the channel of the [toolchain] table only', () => {
  assert.equal(pinnedChannel('[other]\nchannel = "9.9.9"\n[toolchain]\nchannel = "1.2.3"\n'), '1.2.3');
  assert.throws(() => pinnedChannel('[other]\nchannel = "9.9.9"\n'), /no \[toolchain\] channel/);
});

test('the guard passes when the versions agree and names both when they differ', () => {
  const builder = builderVersion(DOCKERFILE);
  assert.equal(guard(DOCKERFILE, toml(builder)), null);
  const message = guard(DOCKERFILE, toml('1.0.0'));
  assert.match(message, new RegExp(`rust:${builder.replaceAll('.', '\\.')}`));
  assert.match(message, /channel 1\.0\.0/);
});

test('a Dockerfile with no builder line, or two, is refused', () => {
  assert.throws(() => builderVersion('FROM scratch\n'), /has 0/);
  assert.throws(() => builderVersion('FROM rust:1.2.3-slim AS a\nFROM rust:1.2.3-slim AS b\n'), /has 2/);
});

test('the command exits 0 on a matching checkout and 1 on a doctored one', () => {
  const builder = builderVersion(DOCKERFILE);
  const good = spawnSync(process.execPath, [script, core(builder)], {encoding: 'utf8'});
  assert.equal(good.status, 0, good.stderr);

  const doctored = spawnSync(process.execPath, [script, core('1.0.0')], {encoding: 'utf8'});
  assert.equal(doctored.status, 1);
  assert.match(doctored.stderr, /channel 1\.0\.0/);
});
