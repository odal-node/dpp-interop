#!/usr/bin/env bash
# Produce the battery documents of a dpp-core checkout, and the planted mistakes.
#
#   bash scripts/battery-build.sh <dpp-core checkout> <out>
#
# Writes <out>/documents (documents.json and the files it names), <out>/planted, and
# <out>/corpus.json, which dpp-core's own judge reads. The checkout is used as it is.
#
# What produces them stays in dpp-core and is read at the commit being built: the
# `jsonld_oracle_corpus` test, and the script that fetches the Commission's release and
# holds every file of it to a list of hashes. The program that writes the triples is
# tools/triples, built here with the toolchain dpp-core pins. No judge runs here.
#
# Needs Rust as dpp-core pins it, git, and Node 24.
set -euo pipefail

usage="usage: bash scripts/battery-build.sh <dpp-core checkout> <out>"
core="$(cd "${1:?$usage}" && pwd)"
mkdir -p "${2:?$usage}"
out="$(cd "$2" && pwd)"
cd "$(dirname "$0")/.."
here="$PWD"

version="$(bash scripts/battery-release.sh "$core")"
(cd "$core" && EMIT_JSONLD_CORPUS=1 cargo test --locked -p dpp-tests --test jsonld_oracle_corpus)
(cd "$core" && bash .github/oracle/battery-commission/fetch-inputs.sh target/battery-commission/inputs)
# From the checkout, so that rustup reads the toolchain dpp-core pins.
(cd "$core" && cargo build --locked --quiet --manifest-path "$here/tools/triples/Cargo.toml" --target-dir "$here/target/triples")

rm -rf "$out/documents" "$out/planted"
cp "$core/target/jsonld-oracle/corpus.json" "$out/corpus.json"
node scripts/battery-documents.mjs \
  --corpus "$out/corpus.json" \
  --commission "$core/target/battery-commission/inputs/commission" --version "$version" \
  --triples target/triples/debug/triples \
  --documents "$out/documents" --planted "$out/planted"
