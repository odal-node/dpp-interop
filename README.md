# dpp-interop

Odal Node's released libraries and node, run through test suites that other people wrote and own. Every result here is self-reported, reproducible from a pinned commit, and certifies nothing.

Status: alpha, pre-production.

## What runs today

The [W3C VC-JOSE-COSE test suite](https://github.com/w3c/vc-jose-cose-test-suite), against the `dpp-vc` harness image built from a [dpp-core](https://github.com/odal-node/dpp-core) release. The harness, the checker that holds a run to what dpp-core declares, the feature manifest and the pin of the suite commit all stay in dpp-core. This repository reads them from a dpp-core checkout at the commit being built, and holds none of them. What it holds is the image recipe, the workflows that run and publish a release, and the results.

Planned: suites run against released [dpp-engine](https://github.com/odal-node/dpp-engine) images.

## Results

<!-- results:start -->
| Project | Version | Suite | Rows | Image digest | Run date | Folder |
| --- | --- | --- | --- | --- | --- | --- |
| dpp-core | 0.25.0 | vc-jose-cose (`cf4c93ddf7e1`) | 35/35 (skipped 0) | `sha256:d0e7f453fe00` | 2026-12-07 | [results/dpp-core/0.25.0/vc-jose-cose](results/dpp-core/0.25.0/vc-jose-cose/) |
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

Git, Docker with Compose and Node 24 are needed. The suite's own mocha does not start under Node 26. Check dpp-core out at the release to run, then point the script at that checkout:

```bash
git -C ../dpp-core checkout v0.25.0
bash scripts/reproduce.sh ../dpp-core 0.25.0
```

`scripts/reproduce.sh` builds the harness image from the checkout. It then fetches the suite at the commit dpp-core pins, runs it with `dpp-vc` as the only implementation, and judges the report with dpp-core's `check-run.mjs`. That last step prints each row's verdict beside the one the suite expects, and fails unless every row of every enabled feature ran and got it. Run it from a filesystem that keeps ownership and modes, for the reason under "File modes" in `CLAUDE.md`. `CARGO_BUILD_JOBS` (default 3) limits the build inside the image, and everything the script writes is under `target/`, which git ignores.

The scripts have their own tests: `node --test "scripts/**/*.test.mjs"`.

## Verify an image

```bash
gh attestation verify oci://ghcr.io/odal-node/vc-jose-cose-suite@<digest> \
  --repo odal-node/dpp-interop \
  --signer-workflow odal-node/dpp-interop/.github/workflows/release.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners
```

`<digest>` is the `image.digest` of the release's `results/dpp-core/<version>/vc-jose-cose/result.json`. Verify the digest, not a tag: a tag on GHCR can be moved, and a digest names the bytes. `--repo` alone accepts an attestation that any workflow of this repository made. The three flags after it accept only one that the `Release` workflow made, from `main`, on a GitHub-hosted runner.

The labels on the image name the dpp-core commit it was built from, and the commit of this repository whose recipe built it. See [`images/vc-jose-cose/README.md`](images/vc-jose-cose/README.md).

## How a result reaches this repository

1. A maintainer runs the `Release` workflow by hand, with a dpp-core version. It refuses unless the tag `v<version>` is a commit on dpp-core's `main` whose `Cargo.toml` states that version.
2. It builds the image from that commit, in a job where no code of the suite runs, then runs the suite against that image in another job. If dpp-core's checker accepts the run, the image that was built is pushed and attested. The push waits for a maintainer's approval in the `release` environment, which deploys from `main` only. `latest` moves only after GitHub has accepted the attestation.
3. It uploads the `result.json`, the suite's raw report and the output of the attestation check as one artifact, and opens an issue that lists what to do next.
4. A person adds those files to `results/` in a pull request. The workflows hold no permission to write to the repository's contents.

A weekly `Canary` workflow runs the same procedure against dpp-core's `main`. It also checks the registry against `results/`:

- every published image has a recorded result, and every dpp-core release has an image;
- each version tag still names the digest its result records, and `latest` names the highest release;
- each version's attestation is one that the `Release` workflow made from `main`, checked by digest.

A pull request that adds or edits a result is held to the registry in the same way.

## A result that looks wrong

Open an issue with the [result looks wrong](https://github.com/odal-node/dpp-interop/issues/new?template=result-looks-wrong.yml) template: the project, the version, the suite, the row, what you expected and your evidence. For a vulnerability in a workflow or an image, follow [`SECURITY.md`](SECURITY.md) instead.

## Licence

Apache-2.0. See [`LICENSE`](LICENSE).
