import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import Ajv from 'ajv/dist/2020.js';
import { coverageVectors } from './coverage-vectors.mjs';
import { verdictVectors } from './verdict-vectors.mjs';
import { runVector } from '../packages/uwmd-verify/dist/index.js';

export function arithmeticVectors(record) {
  const read = name => JSON.parse(readFileSync(new URL(`../conformance/vectors/${name}.json`, import.meta.url), 'utf8'));
  verdictVectors(record);
  coverageVectors(record);
  const vectors = read('arithmetic');
  const validate = new Ajv({allowUnionTypes: true}).compile(read('schema'));
  if (!validate(vectors)) throw new Error(JSON.stringify(validate.errors));
  for (const v of vectors) {
    const answer = runVector(v);
    const ok = isDeepStrictEqual(answer, v.expected);
    record('vectors', v.id, ok ? 'pass' : 'fail', ok ? undefined : JSON.stringify(answer));
  }
}
