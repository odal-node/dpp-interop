# The harness the W3C VC-JOSE-COSE test suite runs, built as an image from a dpp-core
# checkout.
#
# The build context is a dpp-core checkout, not this repository. Every path COPYed
# below is a path in dpp-core. The harness is the `vc-jose-cose-suite` binary of the
# `dpp-tests` crate, a member of dpp-core's root workspace, so the build reads the
# workspace manifest, its lockfile and every member. This Dockerfile lives here so
# that the recipe that judges a release is kept apart from the code being judged.
# `scripts/build-image.sh` is the one command that builds it, for the workflows and
# for a local run, and it sets every build argument below:
#
#   bash scripts/build-image.sh ../dpp-core 0.25.0 vc-jose-cose-suite:local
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
#
# Two builds of one dpp-core commit, with one revision of the recipe, give the same
# layers and configuration. SOURCE_DATE_EPOCH, the dpp-core commit's time,
# stamps the image and its history (BuildKit reads it as a build argument). The
# build stage lays out `usr/local/bin` with the binary in it and sets every mtime in
# that tree to it, and the final image copies the tree, which keeps them. The binary
# itself builds to the same bytes. Copying the binary alone left the build's own
# time on `usr/`, `usr/local/` and `usr/local/bin/` in the layer, and neither
# `COPY --link` nor buildx's `rewrite-timestamp` (0.13, docker driver) changed that.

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

# The tree the final image copies, every mtime in it SOURCE_DATE_EPOCH. Required, and
# refused when empty: a build without it cannot be rebuilt to the same layers, which
# is what a rerun of a release is checked against.
ARG SOURCE_DATE_EPOCH
RUN if [ -z "${SOURCE_DATE_EPOCH}" ]; then \
      echo "SOURCE_DATE_EPOCH is required: the time of the dpp-core commit (git log -1 --format=%ct)" >&2; \
      exit 1; \
    fi; \
    mkdir -p /out/usr/local/bin && \
    cp target/release/vc-jose-cose-suite /out/usr/local/bin/ && \
    find /out -exec touch --no-dereference --date="@${SOURCE_DATE_EPOCH}" {} +

# Distroless `cc`: glibc and the C runtime the binary links, with no shell and no
# package manager. It is the same Debian release as the builder.
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f

# What this image is and what it was built from: `revision` is the last commit of
# this repository that changed the recipe that built it, and `io.odal-node.dpp-core.commit` the dpp-core
# commit it was built from. The three build arguments carry no default: a build
# that leaves one out gets an empty label, which a reader of the labels can see,
# rather than a made-up value.
ARG IMAGE_VERSION
ARG CORE_COMMIT
ARG RECIPE_REVISION
LABEL org.opencontainers.image.title="vc-jose-cose-suite" \
      org.opencontainers.image.description="The dpp-vc harness that the W3C VC-JOSE-COSE test suite runs, built from a dpp-core release" \
      org.opencontainers.image.source="https://github.com/odal-node/dpp-interop" \
      org.opencontainers.image.revision="${RECIPE_REVISION}" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      io.odal-node.dpp-core.commit="${CORE_COMMIT}"

COPY --from=build /out/ /

# Not root. The suite mounts its `tests/` directory at /tests and this process writes
# the verdict there, so whoever runs the image either runs it as the user that owns
# that directory (`docker run --user`, or `user:` in a compose file) or makes the
# directory writable. See README.md.
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/vc-jose-cose-suite"]
