// What a recorded result must name, and how its rows are counted. `build-result.mjs`
// writes a result from these, and `validate-results.mjs` holds every recorded result
// to them, so the two cannot disagree.

// The one image a result can record: this repository's package.
export const IMAGE_NAME = 'ghcr.io/odal-node/vc-jose-cose-suite';

// The runs of this repository's workflows, where every result comes from.
export const RUN_URL = /^https:\/\/github\.com\/odal-node\/dpp-interop\/actions\/runs\/[0-9]+$/;

// Each suite run here: the folder its results sit in under `results/<project>/<version>/`,
// and the repository of the suite, which belongs to someone else.
export const SUITES = {
  'vc-jose-cose': 'https://github.com/w3c/vc-jose-cose-test-suite',
  did: 'https://github.com/w3c/did-test-suite',
};

// What a result of each suite records as the thing that was run, and attested. The
// VC-JOSE-COSE suite runs an image; the DID suite runs over documents the release
// produced, and runs no image of ours.
export const SUBJECTS = {
  'vc-jose-cose': 'image',
  did: 'documents',
};

// The folder of the suite whose repository is `repository`, or undefined.
export const suiteFolder = (repository) => Object.keys(SUITES).find((folder) => SUITES[folder] === repository);

// Each project's standards register, where its claims live, as a path in its repository.
export const REGISTERS = {
  'dpp-core': 'docs/architecture/STANDARDS.md',
};

export const projectRepository = (project) => `https://github.com/odal-node/${project}`;

// The register as it stood at the release: under the release's tag, not under `main`,
// which moves. A dated record must not point at text written after it.
export const registerFor = (project, version) =>
  `${projectRepository(project)}/blob/v${version}/${REGISTERS[project]}`;

// The rows of a suite's own report: `ran` is the rows that ran, passed or failed. The
// VC-JOSE-COSE suite writes a mocha JSON report, and a row is a test. The DID suite
// writes a jest JSON report, and a row is an assertion, as the checker in dpp-core
// counts them; any status but passed or failed did not run.
export function countRows(report, suite) {
  if (suite === 'vc-jose-cose') {
    const passed = (report.passes ?? []).length;
    const failed = (report.failures ?? []).length;
    return {ran: passed + failed, passed, failed, skipped: (report.pending ?? []).length};
  }
  if (suite === 'did') {
    const statuses = (report.testResults ?? []).flatMap((file) => (file.assertionResults ?? []).map((row) => row.status));
    const passed = statuses.filter((status) => status === 'passed').length;
    const failed = statuses.filter((status) => status === 'failed').length;
    return {ran: passed + failed, passed, failed, skipped: statuses.length - passed - failed};
  }
  throw new Error(`no row count for the suite ${suite}`);
}

// When the suite's run started, from its own report, or undefined when the report
// does not say.
export function runStart(report, suite) {
  if (suite === 'vc-jose-cose') return report.stats?.start;
  if (suite === 'did') return report.startTime === undefined ? undefined : new Date(report.startTime).toISOString();
  throw new Error(`no run start for the suite ${suite}`);
}

// Results recorded before a rule existed, by `<project>/<version>`, with the rules each
// one predates and why. A result is never edited by hand, so a rule added later names
// the records it does not hold, here, rather than changing them. Nothing is added to
// this list for a result recorded after the rule.
export const PREDATES = {
  'dpp-core/0.25.0': {
    register: 'recorded when the register link pointed at main',
    'attestation-output':
      "its run's attestation check printed nothing: the text form of `gh attestation verify` prints only to a terminal, and the release workflow has kept the JSON form since",
  },
};

export const predates = (result, rule) => PREDATES[`${result.project}/${result.version}`]?.[rule] !== undefined;

// The attestation a published image must carry: one that this repository's `Release`
// workflow made, from `main`, on a GitHub-hosted runner, with SLSA build provenance as
// its predicate. `--repo` alone would accept one that any workflow of this repository
// made, from any branch. The release workflow's `verify` job and both READMEs give the
// same flags, and a test holds them to this list.
export const ATTESTATION_POLICY = [
  ['--repo', 'odal-node/dpp-interop'],
  ['--signer-workflow', 'odal-node/dpp-interop/.github/workflows/release.yml'],
  ['--source-ref', 'refs/heads/main'],
  ['--deny-self-hosted-runners'],
  ['--predicate-type', 'https://slsa.dev/provenance/v1'],
];
