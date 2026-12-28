import { afterEach, expect, it, vi } from 'vitest';
import { parseUWFile } from './parser.js';
import { toUWEnvelope } from './envelope.js';
import { encodeUWCSVBundle, decodeUWCSVBundle } from './uwcsv.js';

afterEach(() => vi.restoreAllMocks());
it('warns about a displaced dotted-column amount while keeping both canonical facts', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const source = '---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\ndeal_name: Synthetic\n---\n'
    + '```json uw:section=noi_model\n{"_meta":{"section":"noi_model","provenance":{"source":"manual","actor":"synthetic","timestamp":"2026-01-01T00:00:00Z"},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"income":{"additional":{"amount":17.25},"additional.amount":9}}\n```\n';
  const envelope = toUWEnvelope(parseUWFile(source));
  const bundle = await encodeUWCSVBundle(envelope);
  expect(warning.mock.calls.flat().join('\n')).toContain('noi_model/income/additional/amount = 17.25');
  const restored = await decodeUWCSVBundle(bundle);
  expect(restored.sections).toEqual(envelope.sections);
});
