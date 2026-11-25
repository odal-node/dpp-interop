// A small JSON Schema validator, for the one schema this repository has.
//
// Dependency-free on purpose: a result is a few dozen lines of JSON, and the checker of
// what this repository records should not itself pull in a package tree. It supports
// exactly the draft 2020-12 keywords that `schemas/result.schema.json` uses and throws
// on any other keyword, so a later edit to the schema cannot start relying on a rule
// that nothing here enforces.

const ANNOTATIONS = new Set(['$schema', '$id', 'title', 'description']);
const KEYWORDS = new Set([
  ...ANNOTATIONS,
  'type',
  'enum',
  'required',
  'properties',
  'additionalProperties',
  'items',
  'pattern',
  'format',
  'minimum',
  'minLength',
]);

// RFC 3339 `date-time`: a date, a `T`, a time with seconds and an offset, and a calendar
// that exists. The pattern says the shape and `Date` says that 30 February is not a day.
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
function isDateTime(value) {
  const match = DATE_TIME.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 60
  );
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

const isType = (value, type) => typeOf(value) === type || (type === 'number' && typeOf(value) === 'integer');

// Returns the list of problems, each `<json pointer>: <what is wrong>`. Empty when valid.
export function validate(schema, value, path = '') {
  const problems = [];
  const at = path === '' ? '/' : path;
  for (const keyword of Object.keys(schema)) {
    if (!KEYWORDS.has(keyword)) throw new Error(`the validator does not support the schema keyword '${keyword}'`);
  }

  if (schema.type !== undefined && !isType(value, schema.type)) {
    return [`${at}: expected ${schema.type}, found ${typeOf(value)}`];
  }
  if (schema.enum !== undefined && !schema.enum.some((option) => option === value)) {
    problems.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  }
  if (typeof value === 'string') {
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) {
      problems.push(`${at}: ${JSON.stringify(value)} does not match ${schema.pattern}`);
    }
    if (schema.minLength !== undefined && [...value].length < schema.minLength) {
      problems.push(`${at}: shorter than ${schema.minLength}`);
    }
    if (schema.format === 'date-time' && !isDateTime(value)) {
      problems.push(`${at}: ${JSON.stringify(value)} is not an RFC 3339 date-time`);
    } else if (schema.format !== undefined && schema.format !== 'date-time') {
      throw new Error(`the validator does not support the format '${schema.format}'`);
    }
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    problems.push(`${at}: ${value} is below ${schema.minimum}`);
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, index) => problems.push(...validate(schema.items, item, `${path}/${index}`)));
  }
  if (typeOf(value) === 'object') {
    for (const name of schema.required ?? []) {
      if (!Object.hasOwn(value, name)) problems.push(`${path}/${name}: required and missing`);
    }
    const known = schema.properties ?? {};
    for (const [name, member] of Object.entries(value)) {
      if (Object.hasOwn(known, name)) {
        problems.push(...validate(known[name], member, `${path}/${name}`));
      } else if (schema.additionalProperties === false) {
        problems.push(`${path}/${name}: not a member this schema has`);
      }
    }
  }
  return problems;
}
