// Fails when the Rust toolchain of the image recipe is not the one dpp-core pins.
//
//   node scripts/toolchain-guard.mjs <dpp-core checkout> [Dockerfile]
//
// The Dockerfile builds the harness with the `rust:X.Y.Z-...` image it names, and
// dpp-core's `rust-toolchain.toml` pins the `channel` that the project is built with
// everywhere else. The image is built from a dpp-core checkout and does not read
// that file, so nothing in the build itself notices when the two differ. A harness
// built with another compiler than the release it judges is a different binary from
// the one the release's own CI ran, and this check is what says so.

import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DOCKERFILE = join(here, '..', 'images', 'vc-jose-cose', 'Dockerfile');

// The version in the builder image's tag: the one `FROM rust:X.Y.Z-...` line.
export function builderVersion(dockerfile) {
  const found = [...dockerfile.matchAll(/^FROM[ \t]+rust:(\d+\.\d+\.\d+)-\S+/gm)];
  if (found.length !== 1) {
    throw new Error(`the Dockerfile must have exactly one 'FROM rust:X.Y.Z-...' line, and has ${found.length}`);
  }
  return found[0][1];
}

// The `channel` of the `[toolchain]` table.
export function pinnedChannel(toml) {
  let inToolchain = false;
  for (const line of toml.split('\n')) {
    const table = line.match(/^\s*\[\s*([^\]]+?)\s*\]\s*(?:#.*)?$/);
    if (table) {
      inToolchain = table[1] === 'toolchain';
      continue;
    }
    const channel = inToolchain && line.match(/^\s*channel\s*=\s*"([^"]+)"\s*(?:#.*)?$/);
    if (channel) return channel[1];
  }
  throw new Error('rust-toolchain.toml has no [toolchain] channel');
}

// Returns a message when the two differ, or null.
export function guard(dockerfile, toml) {
  const builder = builderVersion(dockerfile);
  const channel = pinnedChannel(toml);
  if (builder === channel) return null;
  return (
    `the Dockerfile builds with rust:${builder} and dpp-core pins channel ${channel}. ` +
    'Move the builder image, tag and digest together, by hand, to the pinned version.'
  );
}

function main() {
  const core = process.argv[2];
  const dockerfile = process.argv[3] ?? DEFAULT_DOCKERFILE;
  if (!core) {
    console.error('usage: node scripts/toolchain-guard.mjs <dpp-core checkout> [Dockerfile]');
    process.exit(2);
  }
  let message;
  try {
    message = guard(readFileSync(dockerfile, 'utf8'), readFileSync(join(core, 'rust-toolchain.toml'), 'utf8'));
  } catch (error) {
    console.error(`toolchain-guard: ${error.message}`);
    process.exit(1);
  }
  if (message) {
    console.error(`toolchain-guard: ${message}`);
    process.exit(1);
  }
  console.log(`toolchain-guard: the Dockerfile and dpp-core's rust-toolchain.toml both name ${builderVersion(readFileSync(dockerfile, 'utf8'))}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
