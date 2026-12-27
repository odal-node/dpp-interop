#!/usr/bin/env bash
# Judge the battery documents that scripts/battery-build.sh produced, with two programs.
#
#   bash scripts/battery-run.sh <dpp-core checkout> <built> <report.json>
#
# <built> is what battery-build.sh wrote. First dpp-core's own judge, with its own
# command, its own pinned jars and its own expectations. Then the Commission's validator,
# by digest, in a container on a network with no way out: it is given the Commission's
# files and our documents, and needs nothing else. scripts/battery-judge.mjs writes the
# report and says whether the run holds.
#
# Needs Linux, Docker, Java 25, Maven, git and Node 24.
set -euo pipefail

usage="usage: bash scripts/battery-run.sh <dpp-core checkout> <built> <report.json>"
core="$(cd "${1:?$usage}" && pwd)"
built="$(cd "${2:?$usage}" && pwd)"
mkdir -p "$(dirname "${3:?$usage}")"
report="$(cd "$(dirname "$3")" && pwd)/$(basename "$3")"
cd "$(dirname "$0")/.."

started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
version="$(bash scripts/battery-release.sh "$core")"
oracle=.github/oracle/battery-commission
work="$(mktemp -d)"
name="battery-validator-$$"
clean() {
  docker rm -f "$name" > /dev/null 2>&1 || true
  docker network rm "$name" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT

(
  cd "$core"
  bash "$oracle/fetch-inputs.sh" target/battery-commission/inputs
  mvn -q -B -C -f "$oracle/pom.xml" package
  (cd "$oracle/target/lib" && sha256sum --check --quiet ../../jars.sha256)
  diff <(cd "$oracle/target/lib" && printf '%s\n' * | LC_ALL=C sort) <(sed 's/^[0-9a-f]* \*//' "$oracle/jars.sha256" | LC_ALL=C sort)
  java -cp "$oracle/target/classes:$oracle/target/lib/*" io.odalnode.oracle.BatteryCommissionOracle \
    --inputs target/battery-commission/inputs \
    --corpus "$built/corpus.json" \
    --expected "$oracle/expected.json" \
    --crosswalk "$oracle/crosswalk.json" \
    --battery-schemas crates/dpp-domain/schemas/battery \
    --out "$work/java"
)

node scripts/battery-judge.mjs --configure "$work/resources" \
  --commission "$core/target/battery-commission/inputs/commission" --version "$version"
chmod -R a+rX "$work"
docker network create --internal "$name" > /dev/null
docker run --detach --name "$name" --network "$name" --memory 2g --cap-drop ALL --security-opt no-new-privileges \
  --volume "$work/resources:/validator/resources:ro" --env validator.resourceRoot=/validator/resources/ \
  "$(node scripts/battery-judge.mjs --image)" > /dev/null
address="$(docker inspect "$name" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}')"
for _ in $(seq 1 60); do
  if curl -fsS -m 3 "http://${address}:8080/shacl/battery/api/info" > /dev/null 2>&1; then ready=yes; break; fi
  sleep 2
done
if [ "${ready:-}" != yes ]; then
  echo "battery-run: the validator did not answer" >&2
  docker logs "$name" 2>&1 | tail -n 20 >&2
  exit 1
fi

node scripts/battery-judge.mjs \
  --documents "$built/documents" --planted "$built/planted" --corpus "$built/corpus.json" \
  --validator "http://${address}:8080" --java "$work/java/results.json" \
  --jars "$core/$oracle/jars.sha256" --rules "$core/$oracle/commission-${version}.sha256" \
  --version "$version" --started "$started" --out "$report"
