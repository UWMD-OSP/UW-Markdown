import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseUWFile } from '@uwmd/verify';
import { resolveRenderMetrics } from './render-metrics.js';
import { coverageSelector } from './coverage.js';
import { render } from './renderer.js';

describe('rendered metric summaries', () => {
  it.each(['Desert-Palms-MHC-Apache-Junction-AZ', 'Roosevelt-Row-MixedUse-Phoenix-AZ'])('fills missing metrics for %s without editing the record', (name) => {
    const parsed = parseUWFile(readFileSync(resolve('../../examples', `${name}.uwx.md`), 'utf8'));
    delete parsed.frontmatter.quick_metrics;
    parsed.frontmatter.conventions = { dscr_debt_service: 'actual' };
    const before = structuredClone(parsed);
    const metrics = resolveRenderMetrics(parsed);
    for (const key of ['dscr_noi', 'cap_rate']) expect(typeof metrics[key], key).toBe('number');
    expect(metrics.dscr_noi_dscr_debt_service).toBe('actual');
    expect(metrics.ltv).toBeNull();
    for (const format of ['summary', 'chat', 'csv'] as const) {
      const content = render(parsed, { format }).content;
      expect(content).not.toMatch(/\$n\/a|n\/ax|n\/a yrs/);
      if (format === 'csv') {
        expect(content).toContain('debt_yield_ncf_pct,debt_yield_ncf_balance');
      }
    }
    expect(parsed).toEqual(before);
  });
  it('reads each assessment selector at its own pointer without using the record election', () => {
    const doc = parseUWFile([
      '---', 'uw_version: "3.0"', 'asset_class: office', 'conventions:', '  dscr_debt_service: actual',
      'quick_metrics:', '  dscr_noi: 1.4', '  dscr_noi_dscr_debt_service: actual', '---', '',
      '```json uw:section=debt_structure variant=senior',
      JSON.stringify({ sizing_metrics: { dscr_ncf: [
        { value: 1.35, dscr_debt_service: 'actual' }, { value: 1.125, dscr_debt_service: 'amortizing-constant' },
      ] } }), '```', '',
      '```json uw:section=debt_structure variant=mezz', '{"_role":"junior"}', '```', '',
    ].join('\n'));
    expect(coverageSelector(doc, 'dscr_noi', '/frontmatter/quick_metrics/dscr_noi')).toBe('actual');
    for (const format of ['chat', 'summary'] as const) {
      const output = render(doc, { format }).content;
      expect(output).toContain('senior · Underwritten DSCR (NCF, amortizing-constant)');
      expect(output).toContain('senior · Underwritten DSCR (NCF, actual)');
    }
    const path = '/sections/debt_structure/senior/content/sizing_metrics/dscr_ncf/';
    expect(coverageSelector(doc, 'dscr_ncf', `${path}1/value`)).toBe('amortizing-constant');
    expect(coverageSelector(doc, 'dscr_ncf', `${path}2/value`)).toBe('selector unavailable');
  });

  it('never fills an authored selector from the record or projects retired ratios', () => {
    const doc = parseUWFile([
      '---', 'uw_version: "3.0"', 'asset_class: multifamily', 'conventions:', '  dscr_debt_service: actual',
      'quick_metrics:', '  dscr_noi: 1.25', '  dscr: 99', '  debt_yield: 99', '---', '',
    ].join('\n'));
    const chat = render(doc, { format: 'chat' }).content;
    expect(chat).toContain('DSCR (NOI, selector unavailable): 1.2500x');
    expect(chat).not.toContain('99.000');
    const headers = render(doc, { format: 'csv' }).content.split('\n')[0]!.split(',');
    for (const key of ['dscr', 'debt_yield_pct', 'dscr_underwritten']) expect(headers).not.toContain(key);
  });

  it('keeps authored values and explicit nulls, and formats declared precision', () => {
    const parsed = parseUWFile(readFileSync(resolve('../../examples/Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    parsed.frontmatter.quick_metrics = { dscr_noi: 1.2976998918, dscr_noi_dscr_debt_service: 'amortizing-constant', ltv: 0.4938, cap_rate: null };
    const before = structuredClone(parsed);
    expect(resolveRenderMetrics(parsed)).toMatchObject({ dscr_noi: 1.2976998918, dscr_noi_dscr_debt_service: 'amortizing-constant', ltv: 0.4938, cap_rate: null });
    const csv = render(parsed, { format: 'csv' }).content;
    expect(csv).toContain('dscr_noi,dscr_noi_dscr_debt_service');
    expect(csv).toContain(',1.2977,amortizing-constant,');
    for (const format of ['chat', 'summary'] as const) {
      expect(render(parsed, { format }).content).toContain('DSCR (NOI, amortizing-constant)');
    }
    expect(parsed).toEqual(before);
  });
});
