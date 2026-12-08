# Results

No results yet. The first run follows the dpp-core 0.25.0 release.

Each result is a folder, one per project, version and suite:

```text
results/<project>/<version>/<suite>/
  result.json   the record, validated against ../../../../schemas/result.schema.json
  report.json   the suite's own report, as the run wrote it
  verify.txt    what `gh attestation verify` accepted for the pushed digest, written from its JSON form
```

For the first suite that is `results/dpp-core/<version>/vc-jose-cose/`.

A result states what was run and what happened. It restates no claim: whether a project claims anything is said in that project's own standards register, and each `result.json` links to it in its `register` member. This repository makes no claim yet.

A result is added through a pull request, from the artifact a release run uploads, never edited by hand to change an outcome. `node scripts/validate-results.mjs` checks every result here against the schema and holds it to more than the schema can say:

- it sits in the folder of the project, version and suite it records;
- it names this repository's image, a run of this repository's workflows, the project's own repository, and the project's register under the release's tag;
- its rows are the ones the `report.json` beside it counts, and its attestation output is the `verify.txt` beside it, byte for byte;
- the attestation was accepted, no row failed, and its output is not empty.

A pull request that adds or edits a result also runs `node scripts/registry-check.mjs` on it. The registry must serve the recorded digest under the version's tag, and that digest must carry the attestation the `Release` workflow made from `main`. The weekly canary asks the same of every result.

A result recorded before one of these rules existed is not edited to meet it. `PREDATES` in `scripts/record-rules.mjs` names it, with the rule and the reason.
