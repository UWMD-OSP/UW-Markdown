import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { checkBuiltinClassContent } from './builtin-class-validation.js';
import { evaluateCalc } from './calc/index.js';
import { verifyStatedMetrics } from './metric-verification.js';
import { parseUWFile } from './parser.js';

const vectors: {
  classes: Array<{ id: string; source: string; include: string[]; exclude: string[] }>;
  expressions: Array<{ formula: string; value?: boolean; error?: string }>;
  metric: { source: string; path: string; reason: string };
} = JSON.parse(readFileSync(resolve(__dirname, '../../../conformance/vectors/exact-claims.json'), 'utf8'));

it.each(vectors.classes)('class diagnostics: $id', ({ source, include, exclude }) => {
  const codes = checkBuiltinClassContent(parseUWFile(source)).map(issue => issue.code);
  for (const code of include) expect(codes).toContain(code);
  for (const code of exclude) expect(codes).not.toContain(code);
});

it.each(vectors.expressions)('section guard: $formula', ({ formula, value, error }) => {
  const parsed = parseUWFile(vectors.classes.find(v => v.id === 'CC-DC-08')!.source);
  const result = evaluateCalc({ id: 'guard', label: 'Guard', deterministic: true, model: 'decimal-core-1', formula },
    { parsed, prior_results: {}, locale: 'en-US' });
  expect(result).toMatchObject(error ? { ok: false, error: { code: error } } : { ok: true, value });
});

it('checks the statement before looking for missing inputs', () => {
  const { source, path, reason } = vectors.metric;
  expect(verifyStatedMetrics(parseUWFile(source)).evidence.find(item => item.path === path))
    .toMatchObject({ state: 'unverifiable', reason });
});
