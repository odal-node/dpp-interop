// Holds a pull request's title to the commit-title rules in CLAUDE.md, since the title
// becomes the squash subject on `main`.
//
//   TITLE='ci: pin the suite' FORBIDDEN_SCOPES='interop|dpp-interop' node scripts/pr-title.mjs
//
// The title comes from the environment, never from the command line of a shell script
// built around it: a title is text a contributor writes.
//
// Exit status: 0 the title passes (a warning may still be printed); 1 it does not;
// 2 the check was started without its inputs, which is refused rather than passed.

import {pathToFileURL} from 'node:url';

export const TYPES = ['chore', 'ci', 'docs', 'feat', 'fix', 'refactor', 'test'];
export const ADVISORY_LENGTH = 50;

const SHAPE = new RegExp(`^(${TYPES.join('|')})(\\(([a-z0-9._,-]+)\\))?!?: .+`);

// Returns {errors, warnings}. An empty `errors` is a pass.
export function checkTitle(title, forbiddenScopes) {
  if (typeof title !== 'string' || title.length === 0) throw new Error('no title was given');
  if (!Array.isArray(forbiddenScopes) || forbiddenScopes.length === 0) {
    throw new Error('no forbidden scopes were given; a check with nothing to refuse passes everything');
  }
  const errors = [];
  const warnings = [];
  const shape = SHAPE.exec(title);
  if (!shape) {
    errors.push(`not a conventional commit: expected "type(scope): subject" with type one of ${TYPES.join(', ')}`);
  } else if (shape[3] !== undefined) {
    // Every scope of a comma list is checked, so a forbidden one cannot hide among others.
    for (const scope of shape[3].split(',')) {
      if (scope === '') errors.push('an empty scope in the comma list');
      else if (forbiddenScopes.includes(scope)) errors.push(`scope "${scope}" is the name of this repository; name the area touched instead`);
    }
  }
  // Advisory only: the squash appends " (#NN)", whose width varies.
  if (title.length > ADVISORY_LENGTH) warnings.push(`the title is ${title.length} characters; the convention is under ${ADVISORY_LENGTH} before the (#NN) suffix`);
  return {errors, warnings};
}

function main() {
  const title = process.env.TITLE;
  const forbidden = (process.env.FORBIDDEN_SCOPES ?? '').split('|').filter(Boolean);
  let result;
  try {
    result = checkTitle(title, forbidden);
  } catch (error) {
    console.error(`pr-title: ${error.message}`);
    process.exit(2);
  }
  console.log(`title: ${title}`);
  for (const warning of result.warnings) console.log(`::warning::${warning}`);
  for (const error of result.errors) console.log(`::error::${error}`);
  if (result.errors.length > 0) {
    console.log('This title becomes the squash commit subject on main. Scopes name the area touched: release, canary, image, schema, scripts, docs.');
    process.exit(1);
  }
  console.log('OK');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
