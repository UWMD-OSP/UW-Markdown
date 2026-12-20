import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assessRecord } from './index.js';
import { parseUWFile } from './parser.js';

const source = readFileSync(
  new URL('../../../conformance/documents/fixtures/01-minimal-screening.uwx.md', import.meta.url),
  'utf8',
).replace(/ {2}loan_amount:[\s\S]*?flags: \[\]/, 'flags: []');

describe('RFC 0136 assessment', () => {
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
