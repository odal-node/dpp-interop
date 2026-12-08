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

A result is added through a pull request, from the artifact a release run uploads, never edited by hand to change an outcome. `node scripts/validate-results.mjs` checks every file here against the schema, and that each file sits in the folder of the project and version it records.
