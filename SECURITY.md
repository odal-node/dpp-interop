# Security policy

## Report a vulnerability

**Do not open a public issue.** Report privately through **Report a vulnerability** on this repository's **Security** tab, or by email to **security@odal-node.io**, with:

1. What the vulnerability is and what it allows.
2. Steps to reproduce, or a minimal proof of concept.
3. The affected workflow, image or version.
4. A suggested fix or mitigation, if you have one.

## Response times

| Step | Target |
|---|---|
| Acknowledgement | 48 hours |
| Initial assessment and severity | 5 business days |
| Fix or mitigation, critical or high severity | 14 days |
| Fix or mitigation, medium or low severity | 30 days |
| Public disclosure | After the fix is released, coordinated with you |

We follow coordinated disclosure as described by the [OpenSSF Vulnerability Disclosure Working Group](https://github.com/ossf/wg-vulnerability-disclosures) and agree timing and credit with you.

## Scope

This policy covers what this repository runs and publishes:

| Surface | Security-relevant concern |
|---|---|
| The workflows and the composite action in `.github/` | Token permissions, a step that runs untrusted input, an action that is not pinned, a way to publish or tag without the checks |
| The image `ghcr.io/odal-node/vc-jose-cose-suite` | What the image contains, its attestation, a tag that was overwritten, `latest` pointing at an image that was not tested |
| The scripts and the result schema | A way for a recorded result to differ from the run that produced it |

## Out of scope

- **The software that is run.** A vulnerability in dpp-core or dpp-engine is reported to that project's own security contact, under its own policy.
- **The test suites.** A suite belongs to the people who wrote it. A wrong row is reported to them. A recorded result that looks wrong is an ordinary issue here.
- **Vulnerabilities in upstream dependencies.** Report them to the dependency's maintainers.
- **Feature requests and ordinary bugs.** Use GitHub Issues.

## Supported versions

Security fixes go into the current `main`. An image is a record of a run and is not patched: a fixed image is a new one, under the next release.

## Credit

Reporters are credited in the pull request that fixes the issue, unless they prefer to stay anonymous. There is no bug bounty.

## Security checks in CI

On every push and pull request, actionlint and zizmor run over every workflow and the composite action, every action is pinned by full commit SHA, and a weekly run covers an advisory published against an action already pinned.
