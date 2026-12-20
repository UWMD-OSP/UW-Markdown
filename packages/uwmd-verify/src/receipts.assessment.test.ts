import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as assessment from './assessment.js';
import { MULTIFAMILY_PACK } from './builtin-packs/multifamily.js';
import { computeResultsDigest, issueReceipt, validationCounts, verifyReceipt } from './receipts.js';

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
    const codes = assessment.assessRecord(blocked, { requests: [{ check: 'x_unknown' }] }).checks.flatMap(c => c.diagnostics.map(d => d.code));
    expect(codes).toEqual(expect.arrayContaining(['NUM-03', 'REQ-05']));
    const options = { filename: 'deal.uwx.md', issued_at: '2026-08-09T00:00:00Z' };
    const before = await issueReceipt(source, options);
    await expect(issueReceipt(blocked,options)).rejects.toMatchObject({name: 'ReceiptError', code: 'NUM-03'});
    const after = await issueReceipt(blocked.replace('1e-19','1e-18'), options);
    expect(after.policy.validation).toEqual(before.policy.validation);
  });
});

describe('RFC 0138 receipt coverage', () => {
  const source = readFileSync(new URL('../../../conformance/receipts/issue/01-uwx-multifamily/deal.uwx.md', import.meta.url), 'utf8');
  const options = { filename: 'deal.uwx.md', issued_at: '2026-08-09T00:00:00Z' };

  it('never infers coverage from a quoted service and NOI without conventions', async () => {
    const receipt = await issueReceipt(source, options);
    expect(receipt.computation.results.filter(r => /^(dscr|debt_yield)/.test(r.calc_id))).toEqual([
      { calc_id: 'debt_yield_ncf', computed: false, value: null, unit: '%' },
      { calc_id: 'debt_yield_noi', computed: false, value: null, unit: '%' },
      { calc_id: 'dscr_ncf', computed: false, value: null, unit: 'x' },
      { calc_id: 'dscr_noi', computed: false, value: null, unit: 'x' },
    ]);
  });

  it('binds parallel checks by pointer and rejects omitted or invented outputs', async () => {
    const pack = { ...MULTIFAMILY_PACK, calculations: [
      { id: 'dscr_ncf', label: 'NCF coverage', formula: '1', unit: 'x', deterministic: true },
    ] };
    const path = '/sections/debt_structure/senior/content/sizing_metrics/dscr_ncf';
    const report = assessment.assessRecord(source);
    report.checks = [
      { check: 'dscr_ncf', path: `${path}/0/value`, state: 'verified', computed: 1.35, diagnostics: [] },
      { check: 'dscr_ncf', path: `${path}/1/value`, state: 'unverifiable', computed: 1.125, diagnostics: [] },
    ];
    const spy = vi.spyOn(assessment, 'assessRecord').mockReturnValue(report);
    try {
      const receipt = await issueReceipt(source, { ...options, pack });
      const { results } = receipt.computation;
      expect(results).toEqual([
        { calc_id: `dscr_ncf@${path}/0/value`, value: 1.35, computed: true, unit: 'x' },
        { calc_id: `dscr_ncf@${path}/1/value`, value: null, computed: false, unit: 'x' },
      ]);
      const verify = async () => {
        receipt.computation.results_digest = await computeResultsDigest(results);
        return verifyReceipt(receipt, source, { filename: options.filename, packs: [pack] });
      };
      expect((await verify()).verdict).toBe('verified');
      const portable = await verifyReceipt(receipt, source, { filename: options.filename, packs: [] });
      expect(portable.recomputed).toEqual(results);
      expect(portable.issues.map(i => i.code)).toEqual(['RCP-05']);
      Object.assign(results[1]!, { computed: true, value: 1.125 });
      expect((await verify()).issues.map(i => i.code)).toContain('RCP-03');
      results.pop();
      expect((await verify()).issues.map(i => i.code)).toContain('RCP-02');
      results.push({ ...results[0]! });
      expect((await verify()).issues.map(i => i.code)).toContain('RCP-03');
      results[1]!.calc_id = `dscr_ncf@${path}/2/value`;
      expect((await verify()).issues.map(i => i.code)).toContain('RCP-03');
    } finally {
      spy.mockRestore();
    }
  });
});
