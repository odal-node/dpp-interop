#!/usr/bin/env bash
# Build the harness image from a dpp-core checkout. This is the one build command:
# the workflows run it through `.github/actions/vc-jose-cose-build`, and
# `scripts/reproduce.sh` runs it on a machine.
#
#   bash scripts/build-image.sh <dpp-core checkout> <image version> <tag>
#
# Prints the ID of the image it built on stdout, and the build's own output on stderr.
#
# It sets every build argument the Dockerfile reads, from the two checkouts:
#   - CORE_COMMIT, the dpp-core commit, and SOURCE_DATE_EPOCH, that commit's time;
#   - RECIPE_REVISION, the last commit of this repository that changed the recipe:
#     the files a build reads, which are the Dockerfile, its .dockerignore and this
#     script. `-modified` follows it when the recipe differs from that commit, so the
#     label never names a commit whose recipe did not build the image. It needs the
#     repository's history, so a shallow checkout is refused;
#   - IMAGE_VERSION, as given;
#   - CARGO_BUILD_JOBS, only when it is set in the environment.
#
# Two builds from the same dpp-core commit and the same recipe give the same layers and
# configuration, from whichever commit of this repository they run. A release run
# again for a version already published depends on that: it pushes nothing, and goes
# on only if the image under the tag is the one it built.
set -euo pipefail

usage="usage: bash scripts/build-image.sh <dpp-core checkout> <image version> <tag>"
core="$(cd "${1:?$usage}" && pwd)"
version="${2:?$usage}"
tag="${3:?$usage}"
recipe="$(cd "$(dirname "$0")/.." && pwd)"

core_commit="$(git -C "$core" rev-parse HEAD)"
source_date_epoch="$(git -C "$core" log -1 --format=%ct HEAD)"
recipe_paths=(images/vc-jose-cose/Dockerfile images/vc-jose-cose/Dockerfile.dockerignore scripts/build-image.sh)
if [ "$(git -C "$recipe" rev-parse --is-shallow-repository)" = true ]; then
  echo "build-image: $recipe is a shallow checkout, and the revision label is the last commit that changed the recipe; fetch the full history" >&2
  exit 1
fi
recipe_revision="$(git -C "$recipe" log -1 --format=%H -- "${recipe_paths[@]}")"
if [ -n "$(git -C "$recipe" status --porcelain -- "${recipe_paths[@]}")" ]; then
  recipe_revision="${recipe_revision}-modified"
fi

jobs=()
if [ -n "${CARGO_BUILD_JOBS:-}" ]; then
  jobs=(--build-arg "CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS}")
fi

docker build \
  --file "$recipe/images/vc-jose-cose/Dockerfile" \
  --build-arg "IMAGE_VERSION=${version}" \
  --build-arg "CORE_COMMIT=${core_commit}" \
  --build-arg "RECIPE_REVISION=${recipe_revision}" \
  --build-arg "SOURCE_DATE_EPOCH=${source_date_epoch}" \
  "${jobs[@]}" \
  --tag "$tag" \
  "$core" >&2

docker image inspect "$tag" --format '{{.Id}}'
