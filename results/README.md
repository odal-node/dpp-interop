# Results

Each result is a folder, one per project, version and suite:

```text
results/<project>/<version>/<suite>/
  result.json           the record, validated against ../../../../schemas/result.schema.json
  report.json           the suite's own report, as the run wrote it
  verify.txt            what `gh attestation verify` accepted for the subject, written from its JSON form
  implementation.json   for the DID suite: the documents the release produced
  documents.json        for the battery judges: names each file under documents/ by its sha256
  documents/            for the battery judges: each document as JSON and as N-Triples
```

A result records what was run and attested: its subject. A suite that runs an image records the `image` by its digest. A suite that runs over documents records the `documents`, the file beside it, by its sha256. Each suite has one kind of subject:

| Folder | Suite | Kind | Subject |
| --- | --- | --- | --- |
| `vc-jose-cose` | [W3C VC-JOSE-COSE test suite](https://github.com/w3c/vc-jose-cose-test-suite) | suite | the image |
| `did` | [W3C DID test suite](https://github.com/w3c/did-test-suite) | suite | the DID documents |
| `battery` | [European Commission's validator](https://github.com/ISAITB/shacl-validator), and dpp-core's own judge | judge | the battery documents |

The kind says what a pass means. A `suite` is other people's tests, each with the verdict it expects. A `judge` is other people's program, reading documents that we chose. A judge's result has two members more. `judge` names the rules, with their release, and every program that applied them. `planted` says how many documents with a planted mistake they were given, and how many they refused; each one that got through is named in the disclosures, with the issue that tracks it. A run in which one gets through that no issue tracks fails, and so does one in which a tracked gap has closed. The two are never shown in one table.

[`segments.json`](segments.json) puts each check under the question it answers, with what a pass shows and what it does not show. A check that is under no question fails the tests.

A result states what was run and what happened. It restates no claim. Each `result.json` links to its project's standards register in its `register` member. Where a claim lives is set out under [Where claims live](../README.md#where-claims-live). This repository makes no claim yet.

A result is added through a pull request, from the artifact a release run uploads, never edited by hand to change an outcome. `node scripts/validate-results.mjs` checks every result here against the schema and holds it to more than the schema can say:

- it sits in the folder of the project, version and suite it records;
- it records one subject, the one its suite runs over;
- it names its rules and programs and counts planted mistakes when its check is a judge, and only then, and says of them what its `report.json` says;
- it names this repository's image when its subject is an image, a run of this repository's workflows, the project's own repository, and the project's register under the release's tag;
- its rows are the ones the `report.json` beside it counts, its attestation output is the `verify.txt` beside it, byte for byte, and the documents beside a documents result have the sha256 it records. Each file that `documents.json` names has the sha256 it names, and no other file is there;
- the attestation was accepted, no row failed, and its output is not empty.

A pull request that adds or edits a result also runs `node scripts/registry-check.mjs` on it. For an image result, the registry must serve the recorded digest under the version's tag, and that digest must carry the attestation the `Release` workflow made from `main`. For a documents result, there is no registry: the documents beside it must carry that attestation, by their sha256. Either way the signed verdict must be the one that `result.json` and `report.json` make. It names the release, the suite's commit, the run, each row that passed, the counts and the sha256 of `report.json`, so an edit to any of these is seen. The run's date is held to the one in `report.json`. The disclosures and `verify.txt` are not signed: a change to those is for a reviewer to see. The weekly canary asks the same of every result.

To verify a DID result's documents yourself, from its folder (for a battery result, `documents.json` in place of `implementation.json`):

```bash
gh attestation verify implementation.json \
  --repo odal-node/dpp-interop \
  --signer-workflow odal-node/dpp-interop/.github/workflows/release.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners
```

The verdict is a second attestation of the same file. The same command shows it with two lines more:

```bash
gh attestation verify implementation.json \
  --repo odal-node/dpp-interop \
  --signer-workflow odal-node/dpp-interop/.github/workflows/release.yml \
  --source-ref refs/heads/main \
  --deny-self-hosted-runners \
  --predicate-type https://in-toto.io/attestation/test-result/v0.1 \
  --format json --jq '.[].verificationResult.statement.predicate'
```

A result recorded before one of these rules existed is not edited to meet it. `PREDATES` in `scripts/record-rules.mjs` names it, with the rule and the reason.
