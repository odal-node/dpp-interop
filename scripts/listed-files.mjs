// A documents result can hold many files behind one attested one. `documents.json` of a
// battery result names each file beside it with its sha256, so the attestation of that
// one file covers them all, as long as each still has the sha256 it names.

import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

const FILE = /^documents\/[a-z0-9][a-z0-9-]*\.(?:json|nt)$/;

// Problems with the files `<dir>/<list>` names: one that is missing, that has other
// bytes, or that is there and not named.
export function checkListed(dir, list) {
  const files = (JSON.parse(readFileSync(join(dir, list), 'utf8')).documents ?? []).flatMap((document) => document.files ?? []);
  if (files.length === 0) return [`${list}: names no file`];
  const problems = [];
  for (const {file, sha256} of files) {
    if (!FILE.test(file)) problems.push(`${list}: ${file} is not a file under documents/`);
    else if (!existsSync(join(dir, file))) problems.push(`${file}: is not beside ${list}, which names it`);
    else if (createHash('sha256').update(readFileSync(join(dir, file))).digest('hex') !== sha256) {
      problems.push(`${file}: does not have the sha256 that ${list} names`);
    }
  }
  const named = new Set(files.map(({file}) => file));
  if (named.size !== files.length) problems.push(`${list}: names a file twice`);
  const there = existsSync(join(dir, 'documents')) ? readdirSync(join(dir, 'documents')).map((name) => `documents/${name}`) : [];
  for (const file of there) if (!named.has(file)) problems.push(`${file}: is not named in ${list}`);
  return problems;
}
