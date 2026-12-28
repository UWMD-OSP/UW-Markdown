import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

const { guards } = vi.hoisted(() => ({ guards: { metric: '', formula: '' } }));
// No dictionary formula compares two paths in its guard; the shared vector supplies one.
vi.mock('./rule-sets.js', async (original) => {
  const module = await original<typeof import('./rule-sets.js')>();
  return { ...module, ruleSetFor: (doc: Parameters<typeof module.ruleSetFor>[0]) => {
    const rules = module.ruleSetFor(doc);
    return { ...rules, metric_dictionary: { ...rules.metric_dictionary,
      calculations: rules.metric_dictionary.calculations.map(m => m.id === guards.metric ? { ...m, formula: guards.formula } : m) } };
  } };
});
import { claimChecks } from './claim-checks.js';
import { parseUWFile } from './parser.js';

const vector = JSON.parse(readFileSync(resolve(__dirname, '../../../conformance/vectors/exact-claims.json'), 'utf8')).guards as {
  metric: string; path: string; formula: string;
  cases: { id: string; source: string; state: string; diagnostics: { code: string; path: string; params: object }[] }[];
};
Object.assign(guards, { metric: vector.metric, formula: vector.formula });

it.each(vector.cases)('guard evidence: $id', ({ source, state, diagnostics }) => {
  const claim = claimChecks(parseUWFile(source), []).find(c => c.path === vector.path)!;
  expect(claim.state).toBe(state);
  const found = claim.diagnostics.map(({ code, path, params }) => ({ code, path, params }));
  expect(found.sort((a, b) => a.path < b.path ? -1 : 1)).toEqual(diagnostics);
});
