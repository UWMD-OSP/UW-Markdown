import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assessRecord } from './index.js';
import { parseUWFile } from './parser.js';

const source = readFileSync(
  new URL('../../../conformance/documents/fixtures/01-minimal-screening.uwx.md', import.meta.url),
  'utf8',
).replace(/ {2}loan_amount:[\s\S]*?flags: \[\]/, 'flags: []');

function block(section: string, fields: Record<string, unknown>, variant = '') {
  const meta = JSON.parse(source.split('confidence=medium\n')[1]!.split('```')[0]!)._meta;
  meta.section = section;
  return `\n\`\`\`json uw:section=${section}${variant} source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium\n${JSON.stringify({ _meta: meta, ...fields })}\n\`\`\`\n`;
}

describe('RFC 0136 assessment', () => {
  it('retains the origins of a shared escaped L1 target without claiming a profile pass', () => {
    const address = { section: 'dcf', variant: 'base', pointer: '/a~1b~0c' };
    const profile = {
      profile: 'pro-forma',
      level: 'L1',
      convention_registry: 'uwmd.pro-forma.l1.1',
      rows: [{ address, kind: 'computed' }],
      relationships: [{ target: address, inputs: [{ address }] }],
    };
    const input =
      source +
      block('dcf', { 'a/b~c': 1, pro_forma: profile, series: [{ year: 2, amount: 5 }] }, ' variant=base');
    const report = assessRecord(input);
    const root = '/sections/dcf/content';
    expect(report.checks).toContainEqual(
      expect.objectContaining({
        path: `${root}/a~1b~0c`,
        state: 'unverifiable',
        origins: [
          `${root}/a~1b~0c`,
          `${root}/pro_forma/relationships/0`,
          `${root}/pro_forma/relationships/0/inputs/0`,
          `${root}/pro_forma/rows/0`,
        ],
      }),
    );
    expect(report.checks).toContainEqual(
      expect.objectContaining({ path: `${root}/series/0/amount`, period: 'Y2' }),
    );
  });
  it('distinguishes senior debt from a single-owner waterfall exemption', () => {
    const input =
      source.replace('flags: []', 'financing_scope: all_equity\ndistribution_scope: single_owner\nflags: []') +
      block('capital_stack', {
        point_in_time: 'closing',
        tranches: [{ id: 'senior', class: 'senior_debt', position: 1, amount: 100, rate: 0 }],
      });
    const report = assessRecord(input, { requests: [{ check: 'waterfall' }] });
    expect(report.checks).toMatchObject([
      {
        check: 'financing_scope',
        state: 'failed',
        diagnostics: [{ params: { conflicting_path: '/sections/capital_stack/content/tranches/0/amount' } }],
      },
      { check: 'waterfall', state: 'not_applicable' },
    ]);
  });
  it('keeps reported flags separate from diagnostic errors', () => {
    const full = readFileSync(
      new URL('../../../conformance/documents/fixtures/02-full-multifamily.uwx.md', import.meta.url),
      'utf8',
    );
    const report = assessRecord(full);
    expect(report.flags.length).toBeGreaterThan(0);
    for (const flag of report.flags) expect(flag.path).toMatch(/^\//);
  });
  it('separates a ready screen from an asserted ratio', () => {
    expect(assessRecord(source)).toMatchObject({ valid: true, ready: true, arithmetic: 'not_present' });
    const result = assessRecord(source, { requests: [{ check: 'dscr' }] });
    expect(result.inventory).toContainEqual({
      path: '/sections/debt_structure',
      state: 'not_present',
      stated: false,
    });
    expect(result.checks).toMatchObject([
      { state: 'unverifiable', diagnostics: [{ code: 'REQ-02', action: 'request_input' }] },
    ]);
  });
  it('honors exclusion only without contradiction', () => {
    const input = source.replace('flags: []', '  loan_amount: 0\nfinancing_scope: all_equity\nflags: []');
    expect(assessRecord(input, { requests: [{ check: 'dscr' }] }).arithmetic).toBe('not_applicable');
    expect(assessRecord(input.replace('loan_amount: 0', 'dscr: 1.40'))).toMatchObject({
      valid: true,
      arithmetic: 'failed',
    });
    expect(assessRecord(input.replace('loan_amount: 0', 'loan_amount: 1')).arithmetic).toBe('failed');
  });
  it('refuses missing identity and malformed request pointers', () => {
    expect(assessRecord(source.replace('deal_id:', 'unknown:')).valid).toBe(false);
    expect(() => assessRecord(source, { requests: [{ check: 'dscr', path: '/a~3b' }] })).toThrow();
  });
  it('does not make up results after admission failure', () => {
    expect(assessRecord(source.replace('"3.0"', '"9.0"'))).toMatchObject({
      valid: null,
      ready: null,
      inventory: [],
      checks: [],
    });
    const doc = parseUWFile(source);
    expect(
      assessRecord(doc, {
        intake: [{ path: '/sections/rent_roll/content/units/0/base_rent_annual', unit: 'USD/month' }],
      }),
    ).toMatchObject({
      valid: false,
      ready: null,
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'UNIT-01' })]),
    });
  });
});
