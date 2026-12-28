import { afterEach, expect, it, vi } from 'vitest';
import { planLakeLoad, type LakeFactInput } from './plan.js';

afterEach(() => vi.restoreAllMocks());
const fact: LakeFactInput = { semantic_digest: 'sha256:synthetic', block_ref: 'section:synthetic', scope: 'content', pointer: '/amount', json_type: 'number', value_json: '17.25' };
it('warns about conflicting amounts at the same fact identity', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const plan = await planLakeLoad({ facts: [fact, { ...fact, value_json: '0' }] });
  expect(plan.counts.facts).toBe(2);
  expect(warning.mock.calls.flat().join('\n')).toContain('/amount = 17.25');
  expect(warning.mock.calls.flat().join('\n')).toContain('0');
  expect(plan.statements[0].params).toContain('17.25');
  expect(plan.statements[1].params).toContain('0');
});
it('keeps identical reloads quiet', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await planLakeLoad({ facts: [fact, { ...fact }] });
  expect(warning).not.toHaveBeenCalled();
});
