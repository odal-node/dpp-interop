#!/usr/bin/env bash
# Print the release of the Commission's model that a dpp-core checkout judges against.
#
#   bash scripts/battery-release.sh <dpp-core checkout>
#
# dpp-core names it in one place, the file name of its list of hashes. No list, or two,
# is refused: this repository keeps no copy of the version and does not choose one.
set -euo pipefail

core="${1:?usage: bash scripts/battery-release.sh <dpp-core checkout>}"
shopt -s nullglob
lists=("$core"/.github/oracle/battery-commission/commission-*.sha256)
if [ "${#lists[@]}" -ne 1 ]; then
  echo "battery-release: expected one list of the Commission's files in ${core}, found ${#lists[@]}" >&2
  exit 1
fi
version="$(basename "${lists[0]}" .sha256)"
version="${version#commission-}"
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "battery-release: ${version} is not a release" >&2
  exit 1
fi
echo "$version"
