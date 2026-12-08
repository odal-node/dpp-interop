# W3C VC-JOSE-COSE test suite: the implementation entry, 2026-12-08

On 2026-12-08, `dpp-vc` was submitted to the [W3C VC-JOSE-COSE test suite](https://github.com/w3c/vc-jose-cose-test-suite) as two pull requests, opened from the odal-node organisation's forks, branch `add-odalnode`. They merge on the W3C's schedule. This folder is a copy of what was sent, and it is not edited when they merge or change.

| Pull request | What it adds | Copy here |
| --- | --- | --- |
| [w3c/vc-test-suite-implementations#131](https://github.com/w3c/vc-test-suite-implementations/pull/131) | `implementations/OdalNode.json`: the implementer `OdalNode`, the implementation `dpp-vc`, and its six `jose-cose` features | [`OdalNode.json`](OdalNode.json), [`pr-131.md`](pr-131.md) |
| [w3c/vc-jose-cose-test-suite#38](https://github.com/w3c/vc-jose-cose-test-suite/pull/38) | the `OdalNode` service in `implementations/compose.yml`, which runs `ghcr.io/odal-node/vc-jose-cose-suite:latest` | [`compose.yml.diff`](compose.yml.diff), [`pr-38.md`](pr-38.md) |

The two files are byte copies of what each pull request adds. The two bodies are as they read on 2026-12-08, after each was linked to the other.

## What it rests on

- **The result** in [`results/dpp-core/0.25.0/vc-jose-cose/`](../../../results/dpp-core/0.25.0/vc-jose-cose/). The image `sha256:d0e7f453fe00…` was built from dpp-core v0.25.0 and run against the suite at `cf4c93dd`, which was still the suite's `main` on 2026-12-08.
- **The features.** They are the ones dpp-core's `localConfig.cjs` declares, the same at v0.25.0 and on dpp-core's `main` that day.
- **The tag.** The service names `latest`, not a version. Once listed, the W3C's weekly run tests the highest dpp-core release whose run passed here.

## Why the service runs as root

The image runs as uid 65532. The suite bind-mounts its `tests/` directory, which belongs to whoever checked the suite out, and the suite's own compose file passes no user. Without `user: root`, the harness cannot write its verdict and every row is an error. Before sending, the suite was run locally the way w3c/vc-jose-cose-test-suite#36 runs it, with the implementation list at `main` and this entry as its only one. With the line, every row passed. Without it, every row was an error.

## When it is listed

Both pull requests must merge, and the suite must read the implementation list from `main`. Today its `package-lock.json` pins that list at a commit from before September. w3c/vc-jose-cose-test-suite#36 makes the suite install it from `main` before each run. Until then the W3C's report does not run `dpp-vc`.

## What a listing is

A row in the W3C's report is the verdict the harness writes about itself. The suite reads nothing else, so a listing is self-reported. It is not evidence, and this repository states no claim on it. See [Where claims live](../../../README.md#where-claims-live) and [What this repository does not say](../../../README.md#what-this-repository-does-not-say).
