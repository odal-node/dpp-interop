<!-- The title is a conventional commit, under 50 characters, imperative: it becomes the squash subject. -->

## What and why

## Checks

- [ ] `node --test "scripts/**/*.test.mjs"` passes
- [ ] `actionlint` and `zizmor .github` report nothing, or the ignore carries its reason inline
- [ ] Every action is pinned by full commit SHA, with the version in a comment
- [ ] Nothing here names or links a repository that is not public, and nothing states a conformance claim
- [ ] A result added under `results/` came from a release run's artifact, and `node scripts/validate-results.mjs` passes
