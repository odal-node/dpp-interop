# vc-jose-cose-suite image

The command line that the W3C [VC-JOSE-COSE test suite](https://github.com/w3c/vc-jose-cose-test-suite) runs against `dpp-vc`, built from a [dpp-core](https://github.com/odal-node/dpp-core) release. The harness is dpp-core's, and so are `check-run.mjs`, `localConfig.cjs` and the suite pin. This directory holds only the recipe that builds the harness into an image, and the compose file that lists it alone.

It is an alpha, pre-production test fixture. It certifies nothing, and a run of it is a run of someone else's suite.

## Where it comes from

`ghcr.io/odal-node/vc-jose-cose-suite:<version>` is built from the dpp-core commit that the tag `v<version>` names, by the `Release` workflow of this repository. Read the commit from the image's labels:

```bash
docker pull ghcr.io/odal-node/vc-jose-cose-suite:<version>
docker image inspect ghcr.io/odal-node/vc-jose-cose-suite:<version> \
  --format '{{index .Config.Labels "io.odal-node.dpp-core.commit"}}'
```

| Label | Holds |
|---|---|
| `io.odal-node.dpp-core.commit` | The dpp-core commit the harness was built from |
| `org.opencontainers.image.version` | The release version, without the `v` |
| `org.opencontainers.image.source` | This repository |
| `org.opencontainers.image.revision` | The last commit of this repository that changed the recipe that built the image: the `Dockerfile`, its `.dockerignore` and `scripts/build-image.sh`. A local build from a recipe that differs from that commit has `-modified` after it |
| `org.opencontainers.image.licenses` | `Apache-2.0` |
| `org.opencontainers.image.title`, `org.opencontainers.image.description` | What the image is |

## Verify its attestation

```bash
gh attestation verify oci://ghcr.io/odal-node/vc-jose-cose-suite@<digest> \
  --repo odal-node/dpp-interop \
  --signer-workflow odal-node/dpp-interop/.github/workflows/release.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners
```

`<digest>` is the one the release's `result.json` under `results/` records. A tag can be moved on GHCR, and a digest cannot. The flags after `--repo` accept only an attestation that the `Release` workflow made, from `main`, on a GitHub-hosted runner.

The attestation says that this repository's `Release` workflow built the digest. The image it covers is the one the suite was run against. The workflow builds the image in a job where no code of the suite runs, runs the suite against it in a second job, and pushes it from a third. The second and third load it and check its ID against the one the first built, and the pushed image is pulled back and compared by layers and configuration.

A second attestation holds the suite's verdict. "Verify an image" in the [README](../../README.md) shows how to read it.

## Tags

- A version tag is never overwritten. GHCR has no immutable tags, so the release workflow looks the tag up first and stops if it exists with a different image. The weekly canary checks that each version tag still names the digest its result records, so a push from anywhere else is seen.
- `latest` is the highest release whose suite run passed. It is retagged in the registry, without a rebuild, so it is the same digest and the same attestation.
- A release run again for a version that is already published builds the image again and pushes nothing. It goes on only if the image under the tag has the layers and configuration of the one it built, and stops otherwise. The build is reproducible, so a run from the same dpp-core commit and an unchanged recipe gets through. 0.25.0 was built before the build was reproducible, so a new run for it stops at the push.
- Builds of `main`, of a pull request and the weekly canary build the image to run the suite, and push nothing.

## Build and run it locally

`bash scripts/build-image.sh <dpp-core checkout> <version> <tag>` is the build the workflows run, and it sets every build argument from the two checkouts. See also the "Reproduce a run" section of the [README](../../README.md). The build context is a dpp-core checkout, not this repository. The paths the Dockerfile copies are dpp-core's.

`Dockerfile.dockerignore` sits next to the Dockerfile and lets only four dpp-core paths into the context. BuildKit reads it there although the Dockerfile is outside the context. This was checked with Docker 26.1 and buildx 0.13: with the file present, a context holding three files sent one, and with it absent, all three. No copy to the context root is needed.

The image runs as user 65532. The suite bind-mounts its `tests/` directory at `/tests` and the harness writes each verdict there, so whoever runs the image runs it as the user that owns that directory, as `compose.yml` does with `SUITE_UID` and `SUITE_GID`, or makes `tests/output` writable. A harness that cannot write says `cannot write /tests/output/...: Permission denied` and exits 2.

## Toolchain

The builder image is one pinned Rust version, and dpp-core's `rust-toolchain.toml` pins the version the release is built with everywhere else. `node scripts/toolchain-guard.mjs <dpp-core checkout>` fails when the two differ, and every workflow runs it first. Both base images are pinned by digest, and Dependabot does not watch them: moving one is a deliberate edit, with the tag and digest changed together.

## Files

| File | What it is |
|---|---|
| `Dockerfile` | The image: a multi-stage build over a dpp-core checkout, non-root, the harness as entrypoint |
| `Dockerfile.dockerignore` | The dpp-core paths the build may read |
| `compose.yml` | Replaces the suite's `implementations/compose.yml`, with `dpp-vc` alone and no pulls |
