# dpp-interop

Odal Node's released libraries and node, run through test suites that other people wrote and own. Every result here is self-reported, reproducible from a pinned commit, and certifies nothing.

Status: alpha, pre-production.

## What runs today

The [W3C VC-JOSE-COSE test suite](https://github.com/w3c/vc-jose-cose-test-suite), against the `dpp-vc` harness image built from a [dpp-core](https://github.com/odal-node/dpp-core) release. The harness, the checker that holds a run to what dpp-core declares, the feature manifest and the pin of the suite commit all stay in dpp-core. This repository reads them from a dpp-core checkout at the commit being built, and holds none of them. What it holds is the image recipe, the workflows that run and publish a release, and the results.

Planned: suites run against released [dpp-engine](https://github.com/odal-node/dpp-engine) images.

## Results

<!-- results:start -->
No results yet. The first run follows the dpp-core 0.25.0 release.
<!-- results:end -->

A result is a `result.json` that follows [`schemas/result.schema.json`](schemas/result.schema.json), kept with the suite's raw report under `results/<project>/<version>/<suite>/`. See [`results/README.md`](results/README.md).

## Where claims live

Today, a claim lives only in the standards register of the project that makes it. For dpp-core that is the "Conformance claimed" column of [`docs/architecture/STANDARDS.md`](https://github.com/odal-node/dpp-core/blob/main/docs/architecture/STANDARDS.md). This repository makes no claim yet, and how claims will be stated here is not decided. Each result points at the register of its project and restates nothing from it.

## What this repository does not say

- It is not a certification. No body has assessed anything here.
- It is not conformity under EU law. Under the ESPR a presumption of conformity comes from harmonised standards and attaches to a passport, not to software.
- There is no "conformant" mark, badge or label on a result.
- A pass means a run of someone else's suite, at the pinned commit of that suite, gave the verdict the suite expects on each row, for the features the harness implements. The suite is not the specification.

Allowed: "passed every row of the W3C VC-JOSE-COSE test suite at commit X for the features it implements". Not allowed: "conformant", "certified", "compliant", "W3C-approved".

When this repository states a claim, the claim will name its conformance class, its scope, its known deviations, that it is self-declared, and its non-circular evidence, the same rule dpp-core's register applies.

## Reproduce a run

Docker and Node 24 are needed. The suite's own mocha does not start under Node 26. dpp-core is checked out beside this repository, at the release to run.

```bash
core="$(cd ../dpp-core && pwd)"
git -C "$core" checkout v0.25.0

node scripts/toolchain-guard.mjs "$core"

docker build \
  --file images/vc-jose-cose/Dockerfile \
  --build-arg IMAGE_VERSION=0.25.0 \
  --build-arg CORE_COMMIT="$(git -C "$core" rev-parse HEAD)" \
  --tag vc-jose-cose-suite:local \
  "$core"

suite=target/vc-jose-cose-test-suite
commit="$(node scripts/suite-commit.mjs "$core")"
git init "$suite"
git -C "$suite" fetch --depth 1 https://github.com/w3c/vc-jose-cose-test-suite.git "$commit"
git -C "$suite" checkout FETCH_HEAD
(cd "$suite" && npm ci --ignore-scripts --no-audit --no-fund)

cp "$core/.github/oracle/vc-jose-cose/localConfig.cjs" "$suite/localConfig.cjs"
cp images/vc-jose-cose/compose.yml "$suite/implementations/compose.yml"
mkdir -p "$suite/tests/output" && rm -f "$suite"/tests/output/*.json

(cd "$suite" && SUITE_UID="$(id -u)" SUITE_GID="$(id -g)" npx mocha tests/ \
  --reporter json --reporter-option output=report.json --timeout 150000 --preserve-symlinks)
(cd "$suite" && node "$core/.github/oracle/vc-jose-cose/check-run.mjs" report.json)
```

The last command prints each row's verdict beside the one the suite expects, and fails unless every row of every enabled feature ran and got it. `target/` is ignored by git.

The scripts have their own tests: `node --test "scripts/**/*.test.mjs"`.

## Verify an image

```bash
gh attestation verify oci://ghcr.io/odal-node/vc-jose-cose-suite:<version> -R odal-node/dpp-interop
```

The labels on the image name the dpp-core commit it was built from. See [`images/vc-jose-cose/README.md`](images/vc-jose-cose/README.md).

## How a result reaches this repository

1. A maintainer runs the `Release` workflow by hand, with a dpp-core version. It refuses unless the tag `v<version>` is a commit on dpp-core's `main` whose `Cargo.toml` states that version.
2. It builds the image from that commit and runs the suite. If dpp-core's checker accepts the run, the same image bytes are pushed and attested.
3. It uploads the `result.json`, the suite's raw report and the output of the attestation check as one artifact, and opens an issue that lists what to do next.
4. A person adds those files to `results/` in a pull request. The workflows hold no permission to write to the repository's contents.

A weekly `Canary` workflow runs the same procedure against dpp-core's `main`, and checks that every published image has a recorded result and every dpp-core release has an image.

## A result that looks wrong

Open an issue with the [result looks wrong](https://github.com/odal-node/dpp-interop/issues/new?template=result-looks-wrong.yml) template: the project, the version, the suite, the row, what you expected and your evidence. For a vulnerability in a workflow or an image, follow [`SECURITY.md`](SECURITY.md) instead.

## Licence

Apache-2.0. See [`LICENSE`](LICENSE).
