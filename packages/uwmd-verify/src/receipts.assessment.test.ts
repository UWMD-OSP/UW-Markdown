import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { assessRecord } from './assessment.js';
import { issueReceipt, validationCounts } from './receipts.js';

describe('RFC 0136 receipt policy', () => {
  it('counts validation warnings only, excluding even warning-level REQ and NUM', () => {
    expect(validationCounts([
      { code: 'DQ-01', severity: 'warning', domain: 'structural' },
      { code: 'REQ-05', severity: 'warning', domain: 'structural' },
      { code: 'NUM-03', severity: 'warning', domain: 'structural' },
      { code: 'FV-04', severity: 'warning', domain: 'deal' },
      { code: 'PATCH-01', severity: 'warning', domain: 'editor' },
      { code: 'CHK-01', severity: 'error', domain: 'arithmetic' },
      { code: 'NUM-02', severity: 'error', domain: 'structural' },
      { code: 'DQ-06', severity: 'info', domain: 'readiness' },
    ])).toEqual({ errors: 1, warnings: 1 });
  });

  it('keeps issued policy counts independent of blocked claims', async () => {
    const source = readFileSync(new URL('../../../conformance/receipts/issue/01-uwx-multifamily/deal.uwx.md', import.meta.url), 'utf8');
    const blocked = source.replace('quick_metrics:', 'quick_metrics:\n  cap_rate: 1e-19\n  x_unknown: 1');
    const codes = assessRecord(blocked, { requests: [{ check: 'x_unknown' }] }).checks.flatMap(c => c.diagnostics.map(d => d.code));
    expect(codes).toEqual(expect.arrayContaining(['NUM-03', 'REQ-05']));
    const options = { filename: 'deal.uwx.md', issued_at: '2026-08-09T00:00:00Z' };
    const before = await issueReceipt(source, options);
    await expect(issueReceipt(blocked,options)).rejects.toMatchObject({name: 'ReceiptError', code: 'NUM-03'});
    const after = await issueReceipt(blocked.replace('1e-19','1e-18'), options);
    expect(after.policy.validation).toEqual(before.policy.validation);
  });
});
