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
  battery: 'https://github.com/ISAITB/shacl-validator',
};

// The program that judges the battery documents: the European Commission's own RDF
// validator, as its Interoperability Test Bed publishes it. The digest is what is run,
// the version is the tag it was published under, and the commit is that tag's in the
// validator's repository. The three are moved together, by hand.
export const VALIDATOR = {
  name: 'isaitb/shacl-validator',
  version: '1.14.0',
  digest: 'sha256:9420d53d1c2030c7c05b1bf04fd4fe3e0271ccb95e5b13c3e3b11bf87592186e',
  commit: 'c02447da827dbdc6f67e0be95dd699762a77e038',
};

// What a result of each suite records as the thing that was run, and attested. The
// VC-JOSE-COSE suite runs an image; the DID suite runs over documents the release
// produced, and runs no image of ours.
export const SUBJECTS = {
  'vc-jose-cose': 'image',
  did: 'documents',
  battery: 'documents',
};

// The checks whose documents file names more files beside it, each by its sha256.
export const LISTS_FILES = ['battery'];

// What kind of check each one is. The two are never shown in one table, because a pass
// means less from the second:
//   suite  someone else's tests, with the verdict each one expects;
//   judge  someone else's program, reading documents that we chose. It records how many
//          planted mistakes the program caught (`planted`), since one that catches none
//          proves nothing, and it runs over documents, which are kept beside the result.
export const KINDS = {
  'vc-jose-cose': 'suite',
  did: 'suite',
  battery: 'judge',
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

// The rows of a suite's own report, as the report writes them. The VC-JOSE-COSE suite
// writes a mocha JSON report, and a row is a test. The DID suite writes a jest JSON
// report, and a row is an assertion, as the checker in dpp-core counts them; any status
// but passed or failed did not run. A judge's report is the one `battery-judge.mjs`
// writes, and a row is one program's verdict on one document.
function readRows(report, suite) {
  if (suite === 'vc-jose-cose') {
    return {passed: report.passes ?? [], failed: report.failures ?? [], skipped: report.pending ?? []};
  }
  if (suite === 'did') {
    const rows = (report.testResults ?? []).flatMap((file) => file.assertionResults ?? []);
    return {
      passed: rows.filter((row) => row.status === 'passed'),
      failed: rows.filter((row) => row.status === 'failed'),
      skipped: rows.filter((row) => !['passed', 'failed'].includes(row.status)),
    };
  }
  if (KINDS[suite] === 'judge') {
    const rows = report.rows ?? [];
    return {
      passed: rows.filter((row) => row.status === 'passed'),
      failed: rows.filter((row) => row.status !== 'passed'),
      skipped: [],
    };
  }
  throw new Error(`no row count for the suite ${suite}`);
}

// How many rows there are: `ran` is the rows that ran, passed or failed.
export function countRows(report, suite) {
  const {passed, failed, skipped} = readRows(report, suite);
  return {ran: passed.length + failed.length, passed: passed.length, failed: failed.length, skipped: skipped.length};
}

// The rows by the full name the report gives each, in its order. A row without a name
// is refused, since a verdict that lists rows must be able to say which.
const NAMES = {'vc-jose-cose': 'fullTitle', did: 'fullName', battery: 'name'};
export function rowNames(report, suite) {
  const name = (row) => {
    const value = row[NAMES[suite]];
    if (typeof value !== 'string' || value === '') throw new Error(`a row of the report has no ${NAMES[suite]}`);
    return value;
  };
  return Object.fromEntries(Object.entries(readRows(report, suite)).map(([verdict, rows]) => [verdict, rows.map(name)]));
}

// The planted mistakes a program is known to let through, by the name the report gives
// them, each with the issue that tracks it. A mistake that gets through and is not here
// fails the run, so a new gap needs an issue before a result can exist. One that is here
// and is caught fails it too, so an entry goes when its gap does.
export const KNOWN_GAPS = {
  'json-schema-validator: no-content-specification-ids-restricted/ind-res1': 'https://github.com/odal-node/dpp-core/issues/859',
};

// What a judge's report says beside its rows: the programs that judged, the rules they
// applied, and how many planted mistakes they were given and caught. Undefined for a
// suite.
export function judgeOf(report, suite) {
  if (KINDS[suite] !== 'judge') return undefined;
  const planted = report.planted ?? [];
  return {
    judge: {rules: report.rules, programs: report.programs},
    planted: {tried: planted.length, caught: planted.filter(({caught}) => caught === true).length},
  };
}

// When the suite's run started, from its own report, or undefined when the report
// does not say.
export function runStart(report, suite) {
  if (suite === 'vc-jose-cose') return report.stats?.start;
  if (suite === 'did') return report.startTime === undefined ? undefined : new Date(report.startTime).toISOString();
  if (KINDS[suite] === 'judge') return report.startedAt;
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
    verdict: 'its run signed where the image came from, and not yet what the suite answered',
  },
};

// What was recorded before verdicts were signed, byte for byte: the image, and the files
// of its result by their sha256. Such a release is excused from having a verdict only as
// it was recorded, so another image or an edited file under its version is not.
export const RECORDED_BEFORE_VERDICTS = {
  'dpp-core/0.25.0': {
    image: 'sha256:d0e7f453fe00d21aaf6a5578e2029dd544f67b87e744d409211e089690cfc5f5',
    files: {
      'result.json': '6c5d238729fe5e7d73dba909ebecea08f4e7ad7faa14a2a8aa66129d0f7683b1',
      'report.json': '8098b4b0cb57f4f8e02868016c2f69eaf59e8ec6949c9f0cad0e4a13b3f72de6',
    },
  },
};

export const predates = (result, rule) => PREDATES[`${result.project}/${result.version}`]?.[rule] !== undefined;

// The two attestations that the image or the documents of a release carry. Each is one
// that this repository's `Release` workflow made, from `main`, on a GitHub-hosted
// runner. `--repo` alone would accept one that any workflow of this repository made,
// from any branch. The release workflow's verify jobs and the READMEs give the same
// flags, and a test holds them to these lists.
const policy = (predicateType) => [
  ['--repo', 'odal-node/dpp-interop'],
  ['--signer-workflow', 'odal-node/dpp-interop/.github/workflows/release.yml'],
  ['--source-ref', 'refs/heads/main'],
  ['--deny-self-hosted-runners'],
  ['--predicate-type', predicateType],
];

// Where it came from: SLSA build provenance.
export const ATTESTATION_POLICY = policy('https://slsa.dev/provenance/v1');

// What the suite answered: an in-toto test result, which `verdict.mjs` writes.
export const VERDICT_TYPE = 'https://in-toto.io/attestation/test-result/v0.1';
export const VERDICT_POLICY = policy(VERDICT_TYPE);
