#!/usr/bin/env bash
# Reproduce a run of the W3C VC-JOSE-COSE test suite against dpp-vc on this machine.
#
#   bash scripts/reproduce.sh <dpp-core checkout> [image version]
#
# The dpp-core checkout is used as it is, at the commit it holds: check out the
# release to run there first (or main, to try what the next release would get). The
# script builds the harness image from that checkout, fetches the suite at the commit
# dpp-core pins, runs it with dpp-vc as the only implementation, and judges the report
# with dpp-core's own checker, which fails unless every row of every enabled feature
# ran and got the verdict the suite expects.
#
# Needs git, Docker with Compose, and Node 24: the suite's own mocha does not start
# under Node 26. CARGO_BUILD_JOBS (default 3) limits the build inside the image.
# Everything it writes is under target/, which git ignores.
set -euo pipefail

usage="usage: bash scripts/reproduce.sh <dpp-core checkout> [image version]"
core="$(cd "${1:?$usage}" && pwd)"
version="${2:-local}"
cd "$(dirname "$0")/.."

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" != "24" ]; then
  echo "reproduce: Node 24 is needed, and this is $(node --version): the suite's mocha does not start under Node 26" >&2
  exit 2
fi

node scripts/toolchain-guard.mjs "$core"

core_commit="$(git -C "$core" rev-parse HEAD)"
echo "reproduce: dpp-core at $core_commit"

docker build \
  --file images/vc-jose-cose/Dockerfile \
  --build-arg IMAGE_VERSION="$version" \
  --build-arg CORE_COMMIT="$core_commit" \
  --build-arg CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-3}" \
  --tag vc-jose-cose-suite:local \
  "$core"

suite=target/vc-jose-cose-test-suite
suite_commit="$(node scripts/suite-commit.mjs "$core")"
echo "reproduce: suite at $suite_commit"
rm -rf "$suite"
git init -q "$suite"
git -C "$suite" fetch -q --depth 1 https://github.com/w3c/vc-jose-cose-test-suite.git "$suite_commit"
git -C "$suite" checkout -q FETCH_HEAD
(cd "$suite" && npm ci --ignore-scripts --no-audit --no-fund)

cp "$core/.github/oracle/vc-jose-cose/localConfig.cjs" "$suite/localConfig.cjs"
cp images/vc-jose-cose/compose.yml "$suite/implementations/compose.yml"
mkdir -p "$suite/tests/output"
rm -f "$suite"/tests/output/*.json

(cd "$suite" && SUITE_UID="$(id -u)" SUITE_GID="$(id -g)" npx mocha tests/ \
  --reporter json --reporter-option output=report.json --timeout 150000 --preserve-symlinks)
(cd "$suite" && node "$core/.github/oracle/vc-jose-cose/check-run.mjs" report.json)
