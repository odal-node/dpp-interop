# The harness the W3C VC-JOSE-COSE test suite runs, built as an image from a dpp-core
# checkout.
#
# The build context is a dpp-core checkout, not this repository. Every path COPYed
# below is a path in dpp-core. The harness is the `vc-jose-cose-suite` binary of the
# `dpp-tests` crate, a member of dpp-core's root workspace, so the build reads the
# workspace manifest, its lockfile and every member. This Dockerfile lives here so
# that the recipe that judges a release is kept apart from the code being judged:
#
#   docker build \
#     --file images/vc-jose-cose/Dockerfile \
#     --build-arg IMAGE_VERSION=0.25.0 \
#     --build-arg CORE_COMMIT="$(git -C ../dpp-core rev-parse HEAD)" \
#     --tag vc-jose-cose-suite:local \
#     ../dpp-core
#
# `Dockerfile.dockerignore`, next to this file, is honoured by BuildKit although the
# Dockerfile is outside the context (checked with Docker 26.1 and buildx 0.13: a
# file named like the Dockerfile with a `.dockerignore` suffix is read from the
# Dockerfile's own directory). It lets only the four dpp-core paths the build reads
# into the context. `rust-toolchain.toml` is not one of them: the toolchain is the
# one the builder image names, which must be the version that file pins in the
# dpp-core checkout. `scripts/toolchain-guard.mjs` fails when the two differ.
#
# Both base images are pinned by digest, so the bytes a build starts from are the
# bytes that were read. Dependabot does not watch them; moving one is a deliberate
# edit with a visible diff. The tag in front of each digest says what was pinned.

FROM rust:1.100.0-slim-bookworm@sha256:7c7d4eb4d05b7781187a327809466cfddf29753f6defdc3d19a0e291951b7a37 AS build

WORKDIR /src
# The workspace manifest, its lockfile and its members: `dpp-tests` and the crates it
# takes by path read the fields they inherit from the workspace they sit in, and
# cargo reads every member's manifest to resolve the workspace.
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY benches ./benches

# Cargo reads this when it is set, and builds on every core when it is not.
ARG CARGO_BUILD_JOBS
# `--locked`: the lockfile of the workspace is what is built, or the build fails.
RUN cargo build --release --locked -p dpp-tests --bin vc-jose-cose-suite

# Distroless `cc`: glibc and the C runtime the binary links, with no shell and no
# package manager. It is the same Debian release as the builder.
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f

# What this image is and what it was built from. The two build arguments carry no
# default: a build that leaves one out gets an empty label, which a reader of the
# labels can see, rather than a made-up value.
ARG IMAGE_VERSION
ARG CORE_COMMIT
LABEL org.opencontainers.image.title="vc-jose-cose-suite" \
      org.opencontainers.image.description="The dpp-vc harness that the W3C VC-JOSE-COSE test suite runs, built from a dpp-core release" \
      org.opencontainers.image.source="https://github.com/odal-node/dpp-interop" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      io.odal-node.dpp-core.commit="${CORE_COMMIT}"

COPY --from=build /src/target/release/vc-jose-cose-suite /usr/local/bin/vc-jose-cose-suite

# Not root. The suite mounts its `tests/` directory at /tests and this process writes
# the verdict there, so whoever runs the image either runs it as the user that owns
# that directory (`docker run --user`, or `user:` in a compose file) or makes the
# directory writable. See README.md.
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/vc-jose-cose-suite"]
