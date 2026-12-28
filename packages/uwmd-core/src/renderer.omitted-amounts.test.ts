import { afterEach, expect, it, vi } from 'vitest';
import { parseUWFile } from '@uwmd/verify';
import { render } from './renderer.js';
afterEach(() => vi.restoreAllMocks());

it('keeps fixed summary selection quiet, including nonzero and zero extra metrics', () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const parsed = parseUWFile('---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\ndeal_name: Synthetic\nasset_class: multifamily\nquick_metrics:\n  additional_amount: -17.25\n  another_amount: 0\n  purchase_price: 100\n---\n');
  const { content } = render(parsed, { format: 'csv' });
  expect(warning).not.toHaveBeenCalled();
  expect(content).toContain('100');
});
