# dpp-interop

Odal Node's released libraries and node, run through test suites and judged by programs that other people wrote and own. Every result here is self-reported, reproducible from a pinned commit, and certifies nothing.

Status: alpha, pre-production.

## What runs today

The [W3C VC-JOSE-COSE test suite](https://github.com/w3c/vc-jose-cose-test-suite), against the `dpp-vc` harness image built from a [dpp-core](https://github.com/odal-node/dpp-core) release. The harness, the checker that holds a run to what dpp-core declares, the feature manifest and the pin of the suite commit all stay in dpp-core. This repository reads them from a dpp-core checkout at the commit being built, and holds none of them. What it holds is the image recipe, the workflows that run and publish a release, and the results.

The [W3C DID test suite](https://github.com/w3c/did-test-suite), over the DID documents `dpp-vc`'s own builder produces from a dpp-core release. The suite's two test suites about documents run, `did-core-properties` and `did-production`, so no DID resolution and no DID method is tested. dpp-core's checker, which judges the run and keeps the suite's report, and the pin of the suite commit stay in dpp-core. No image is involved: the release run attests the documents themselves, and they are recorded beside the result. The first result follows dpp-core 0.26.0, the first release whose checker keeps the report.

The [European Commission's validator](https://github.com/ISAITB/shacl-validator), over the battery documents a dpp-core release makes: one for each kind of battery in the Commission's model and each access level. It applies the shapes of the Commission's own release of that model. dpp-core's own judge reads the same documents and applies the Commission's JSON Schemas and the same shapes with other engines. That judge, its pinned engines and the list of the Commission's files stay in dpp-core. The validator, pinned by digest, and the script that makes the documents and the planted mistakes are here. The first result follows dpp-core 0.26.0.

Planned: suites run against released [dpp-engine](https://github.com/odal-node/dpp-engine) images.

## Results

<!-- results:start -->
### Is the signature sound?

**A pass shows:** `dpp-vc` signs credentials and presentations in the forms the suite asks for (JOSE, SD-JWT and COSE), accepts the sound ones the suite gives it, and refuses those with a broken signature or the wrong media type.

**It does not show:** That what a document says is true, or that a key belongs to whoever it names.

Their tests, our release: someone else wrote each row and the verdict it expects.

| Project | Version | Suite | Rows | Artifact | Run date | Folder |
| --- | --- | --- | --- | --- | --- | --- |
| dpp-core | 0.25.0 | vc-jose-cose (`cf4c93ddf7e1`) | 35/35 (skipped 0) | image `sha256:d0e7f453fe00` | 2026-12-07 | [results/dpp-core/0.25.0/vc-jose-cose](results/dpp-core/0.25.0/vc-jose-cose/) |

### Who issued it?

**A pass shows:** The DID documents `dpp-vc` writes have the properties, and are written out in the representations, that the suite checks.

**It does not show:** Who is behind an identifier, or that one can be looked up: no DID resolution and no DID method is tested.

Their tests, our release: someone else wrote each row and the verdict it expects.

No result yet: [did](https://github.com/w3c/did-test-suite).

### Is the battery data in the EU's form?

**A pass shows:** The battery documents dpp-core makes fit the model the European Commission published for battery passports, its schemas and its shapes, for each kind of battery and each access level. Two programs say so, and each applies the shapes with an engine of its own.

**It does not show:** That the values are true, that a passport holds everything the law asks for, or that the EU's registry would accept it. The model is published by the Commission and is not itself law.

Their program accepted our documents. We chose the documents.

No result yet: [battery](https://github.com/ISAITB/shacl-validator).

**Check it yourself:** take a `.nt` file from the `documents/` folder of a result to the [EU's Interoperability Test Bed](https://www.itb.ec.europa.eu/shacl/openepcis/upload), and choose the check that `documents.json` names for it in `testBed`. The Commission runs that machine. OpenEPCIS set this check up there and chose its files, and says that the publisher does not endorse that.
<!-- results:end -->

A result is a `result.json` that follows [`schemas/result.schema.json`](schemas/result.schema.json), kept with the suite's raw report under `results/<project>/<version>/<suite>/`. See [`results/README.md`](results/README.md). The questions are in [`results/segments.json`](results/segments.json), and the tables are generated from the results.

Two kinds of check are kept apart, because a pass means less from the second:

- **a suite** is other people's tests, each with the verdict it expects;
- **a judge** is other people's program, reading documents that we chose. Its result says how many planted mistakes the program caught, and a judge that catches none is not recorded.

## Where claims live

A claim lives in one place: beside its evidence.

- **A project's standards register** holds every claim whose evidence is in that project's own repository. That evidence is a specification's test vectors, an independent suite, or an independent implementation used as an oracle, run by the project's own CI. For dpp-core the register is the "Conformance claimed" column of [`docs/architecture/STANDARDS.md`](https://github.com/odal-node/dpp-core/blob/main/docs/architecture/STANDARDS.md). dpp-engine keeps [its own](https://github.com/odal-node/dpp-engine/blob/main/docs/architecture/STANDARDS.md).
- **This repository** holds only claims whose sole evidence is a run here against a released artifact: one image, or one released node, at one version, whose attestation was verified. None is made yet.

A specification has one home for each subject. If a project's register claims a specification for its source, this repository records results for that specification and claims nothing. Nothing here restates a register: each result links to its project's register and repeats nothing from it. dpp-core's register does not point here, because dpp-core names none of the projects that use it.

A claim here names what dpp-core's register asks of a claim: the conformance class the specification defines, the scope, the known deviations, that the claim is self-declared, and evidence that is not circular. It also names:

- **the artifact:** its name, version and digest. The claim holds for that release only, never for `latest`;
- **the evidence:** a folder under `results/` for that same version, whose run passed and whose attestation was verified. A row in a suite owner's public report is never evidence, because the implementation reports it about itself.

The first claim brings `CLAIMS.md`, which lists every claim, and a script that holds each row to these rules in pull-request CI and in the weekly canary.

## What this repository does not say

- It is not a certification. No body has assessed anything here.
- It is not conformity under EU law. Under the ESPR a presumption of conformity comes from harmonised standards and attaches to a passport, not to software.
- There is no "conformant" mark, badge or label on a result.
- A pass means a run of someone else's suite, at the pinned commit of that suite, gave the verdict the suite expects on each row, for the features the harness implements. The suite is not the specification.

Allowed: "passed every row of the W3C VC-JOSE-COSE test suite at commit X for the features it implements". Not allowed: "conformant", "certified", "compliant", "W3C-approved".

A claim, once one is made, follows [Where claims live](#where-claims-live). It names its conformance class in the specification's own terms, and is never worded as certified, compliant or approved.

## Reproduce a run

Git, Docker with Compose and Node 24 are needed. The suite's own mocha does not start under Node 26. Check dpp-core out at the release to run, then point the script at that checkout:

```bash
git -C ../dpp-core checkout v0.25.0
bash scripts/reproduce.sh ../dpp-core 0.25.0
```

`scripts/reproduce.sh` builds the harness image from the checkout. It then fetches the suite at the commit dpp-core pins, runs it with `dpp-vc` as the only implementation, and judges the report with dpp-core's `check-run.mjs`. That last step prints each row's verdict beside the one the suite expects, and fails unless every row of every enabled feature ran and got it. Run it from a filesystem that keeps ownership and modes, for the reason under "File modes" in `CLAUDE.md`. `CARGO_BUILD_JOBS` (default 3) limits the build inside the image, and everything the script writes is under `target/`, which git ignores.

The scripts have their own tests: `node --test "scripts/**/*.test.mjs"`.

The battery judges need Rust, Java 25, Maven, Docker and Node 24, on Linux:

```bash
bash scripts/battery-build.sh ../dpp-core target/battery
bash scripts/battery-run.sh ../dpp-core target/battery target/battery-report.json
```

The first writes the documents and the planted mistakes. The second runs both programs over them, and prints how many documents they accepted, how many mistakes they caught and which they did not. A mistake that gets through has to be in `KNOWN_GAPS` in `scripts/record-rules.mjs`, with the issue that tracks it, or the run fails. Each run gives a passport a new identifier and time, so the files differ from the recorded ones and the verdict should not.

## Verify an image

```bash
gh attestation verify oci://ghcr.io/odal-node/vc-jose-cose-suite@<digest> \
  --repo odal-node/dpp-interop \
  --signer-workflow odal-node/dpp-interop/.github/workflows/release.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners
```

`<digest>` is the `image.digest` of the release's `results/dpp-core/<version>/vc-jose-cose/result.json`. Verify the digest, not a tag: a tag on GHCR can be moved, and a digest names the bytes. `--repo` alone accepts an attestation that any workflow of this repository made. The three flags after it accept only one that the `Release` workflow made, from `main`, on a GitHub-hosted runner.

That command checks where the image came from. What the suite answered is signed too, as an [in-toto test result](https://github.com/in-toto/attestation/blob/main/spec/predicates/test-result.md) that names the suite's commit, the dpp-core release, each row that passed and the sha256 of the suite's report. To read it:

```bash
gh attestation verify oci://ghcr.io/odal-node/vc-jose-cose-suite@<digest> \
  --repo odal-node/dpp-interop \
  --signer-workflow odal-node/dpp-interop/.github/workflows/release.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners \
  --predicate-type https://in-toto.io/attestation/test-result/v0.1 \
  --format json --jq '.[].verificationResult.statement.predicate'
```

The signature says that this repository's workflow wrote that verdict. It does not make the verdict anyone else's. The dpp-core 0.25.0 image was published before verdicts were signed, and has none.

The labels on the image name the dpp-core commit it was built from, and the commit of this repository whose recipe built it. See [`images/vc-jose-cose/README.md`](images/vc-jose-cose/README.md).

## How a result reaches this repository

1. A maintainer runs the `Release` workflow by hand, with a dpp-core version and a suite. It refuses unless the tag `v<version>` is a commit on dpp-core's `main` whose `Cargo.toml` states that version.
2. For the VC-JOSE-COSE suite, it builds the image from that commit, in a job where no code of the suite runs, then runs the suite against that image in another job. If dpp-core's checker accepts the run, the image that was built is pushed, and it is attested together with the verdict. The push waits for a maintainer's approval in the `release` environment, which deploys from `main` only. `latest` moves only after GitHub has accepted both attestations. For the DID suite, it produces the DID documents from that commit where no code of the suite runs, runs the suite over them in another job, and, if dpp-core's checker accepts the run, attests the documents that were produced and the verdict, after the same approval. Nothing is pushed. The battery documents take the same path, with two judges in place of the suite, and what is attested is `documents.json`, which names every document by its sha256.
3. It uploads the `result.json`, the suite's raw report, the output of the attestation check and, when no image is involved, the documents, as one artifact, and opens an issue that lists what to do next.
4. A person adds those files to `results/` in a pull request. The workflows hold no permission to write to the repository's contents.

A weekly `Canary` workflow runs the same procedures against dpp-core's `main`. It also checks the registry against `results/`:

- every published image has a recorded result, and every dpp-core release has an image;
- each version tag still names the digest its result records, and `latest` names the highest release;
- each version's attestation is one that the `Release` workflow made from `main`, checked by digest;
- the documents of each DID or battery result still carry that workflow's attestation, checked by their sha256;
- the signed verdict of each result is still the one that its `result.json` and `report.json` make.

A pull request that adds or edits a result is held to the registry in the same way.

## A result that looks wrong

Open an issue with the [result looks wrong](https://github.com/odal-node/dpp-interop/issues/new?template=result-looks-wrong.yml) template: the project, the version, the suite, the row, what you expected and your evidence. For a vulnerability in a workflow or an image, follow [`SECURITY.md`](SECURITY.md) instead.

## Credits

Every suite and judge here is other people's work. The organisation's [credits](https://github.com/odal-node/.github/blob/main/CREDITS.md) name them, and the people whose schemas, models and test vectors our repositories copy or read.

## Licence

Apache-2.0. See [`LICENSE`](LICENSE).
