import { describe, expect, it } from 'vitest';
import { parseUWFile } from './parser.js';
import { areEnvelopesEquivalent, toUWEnvelope, type UWEnvelopeBlock } from './envelope.js';
import { decodeUWCSVBundle, encodeUWCSVBundle, flattenEnvelopeBlockValues } from './uwcsv.js';
import { parseUWXml, stringifyUWXml } from './uwxml.js';

const source = '---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\ndeal_name: Synthetic\nasset_class: multifamily\n---\n'
  + '```json uw:section=noi_model source=manual v=1\n'
  + '{"_meta":{"section":"noi_model","provenance":{"source":"manual","actor":"synthetic","timestamp":"2026-01-01T00:00:00Z"},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"income":{"additional_income":0},"expenses":{"professional_fees":17.2500,"additional_expense":{"amount":-4.50}}}\n```\n';

describe('amount retention in canonical carriers', () => {
  it.each(['csv', 'xml'] as const)('retains unknown and nested amounts in %s', async format => {
    const envelope = toUWEnvelope(parseUWFile(source));
    const restored = format === 'csv'
      ? await decodeUWCSVBundle(await encodeUWCSVBundle(envelope))
      : await parseUWXml(await stringifyUWXml(envelope));
    expect(areEnvelopesEquivalent(restored, envelope)).toBe(true);
    expect((restored.sections.noi_model as UWEnvelopeBlock).content.expenses).toEqual({ professional_fees: 17.25, additional_expense: { amount: -4.5 } });
    const rows = flattenEnvelopeBlockValues(restored);
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ pointer: '/income/additional_income', value_json: '0' }),
      expect.objectContaining({ pointer: '/expenses/professional_fees', value_json: '17.25' }),
      expect.objectContaining({ pointer: '/expenses/additional_expense/amount', value_json: '-4.5' }),
    ]));
  });
});
