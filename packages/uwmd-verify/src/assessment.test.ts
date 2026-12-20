import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ordered } from './assessment.js';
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
    const result = assessRecord(source, { requests: [{ check: 'dscr_noi' }] });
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
    expect(assessRecord(input, { requests: [{ check: 'dscr_noi' }] }).arithmetic).toBe('not_applicable');
    expect(assessRecord(input.replace('loan_amount: 0', 'dscr_noi: 1.40'))).toMatchObject({
      valid: true,
      arithmetic: 'failed',
    });
    expect(assessRecord(input.replace('loan_amount: 0', 'loan_amount: 1')).arithmetic).toBe('failed');
  });
  it('accepts omitted deal id but refuses malformed request pointers', () => {
    expect(assessRecord(source.replace('deal_id:', 'unknown:')).valid).toBe(true);
    expect(() => assessRecord(source, { requests: [{ check: 'dscr_noi', path: '/a~3b' }] })).toThrow();
  });
  it('does not make up results after admission failure', () => {
    expect(assessRecord(source.replace('"3.0"', '"9.0"'))).toMatchObject({
      valid: null,
      ready: null,
      inventory: [],
      checks: [],
    });
    const doc = parseUWFile(source.replace('flags: []', 'currency_code: USD\nflags: []'));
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

it('refuses unsupported extension assertions, not scaffolds', () => {
  const input = source + block('x_lender_covenant', { target: 2 }) + block('x_empty', { target: null });
  expect(assessRecord(input).checks).toMatchObject([{ path: '/extensions/x_lender_covenant/block', diagnostics: [{ code: 'REQ-05' }] }]);
});
it('inventories unsupported summaries without arithmetic claims', () => {
  const result = assessRecord(source.replace('flags: []', '  x_summary: 2\n  ltc: 0.9\nflags: []'));
  expect(result.arithmetic).toBe('not_present');
  expect(result.inventory).toContainEqual(expect.objectContaining({ path: '/frontmatter/quick_metrics/x_summary', assessment: 'not_checkable', reason: 'no_applicable_formula' }));
});
it('requires actionable stage and alternatives', () => {
  const report = assessRecord(source.replace('total_units', 'units').replace('purchase_price', 'price'), { stage: 'term_sheet' });
  expect(report.diagnostics.find(d => d.code === 'DQ-04')).toMatchObject({path:'/sections/property/content/total_units', params: {stage:'scope', one_of:['/sections/property/content/total_units','/sections/valuation/content/purchase_price','/frontmatter/quick_metrics/purchase_price']}});
  expect(report.diagnostics.find(d => d.code === 'DQ-06')?.params).toEqual({stage:'term_sheet'});
});
it('distinguishes dictionary percentage units from coverage multiples at intake', () => {
  const path = '/frontmatter/quick_metrics/cap_rate';
  const input = source.replace('flags: []', '  cap_rate: 0.06\nflags: []');
  const report = assessRecord(input, { intake: [{ path, unit: 'x' }] });
  expect(report.diagnostics.find(d => d.code === 'UNIT-01')).toMatchObject({
    path, params: { expected_unit: '%', actual_unit: 'x' },
  });
});
it('does not choose a unit registry from conflicting classes', () => {
  const input = source.replace('"total_units"', '"asset_class":"office","total_units"');
  const intake = [{ path: '/frontmatter/quick_metrics/total_units', unit: 'wrong' }];
  expect(assessRecord(input, { intake }).diagnostics.map(d => d.code)).toEqual(['CHK-02']);
});
it('inventories an unstated formula without denying the formula exists', () => {
  const report = assessRecord(source.replace('flags: []', '  cap_rate: null\nflags: []'));
  expect(report.inventory).toContainEqual({ path: '/frontmatter/quick_metrics/cap_rate', state: 'present', stated: false });
});
it('does not turn conflicting raw sizes into formula failures', () => {
  expect(assessRecord(source.replace('flags: []', '  total_units: 99\nflags: []')).arithmetic).toBe('not_present');
});
it('reports a requested extension block only once', () => {
  const input = source + block('x_lender_covenant', { target: 2 });
  const request = { check: 'x_lender_covenant', path: '/extensions/x_lender_covenant/block' };
  expect(assessRecord(input, { requests: [request] }).checks).toMatchObject([
    { ...request, diagnostics: [{ code: 'REQ-05', params: { rule: request.check } }] },
  ]);
});
it('targets the selected variants in scope alternatives', () => {
  const input = readFileSync(new URL('../../../conformance/vectors/verdicts/inputs/one-of.uwx.md', import.meta.url), 'utf8')
    .replace('section=property', 'section=property variant=base').replace('"year_built"', '"_role":"primary","year_built"')
    + block('valuation', { _role: 'primary', year: 1 }, ' variant=as_is');
  expect(parseUWFile(input).sections.property).toHaveProperty('base');
  const gap = assessRecord(input).diagnostics.find(d => d.code === 'DQ-04');
  expect(gap).toMatchObject({ path: '/sections/property/base/content/total_units', params: { one_of: [
    '/sections/property/base/content/total_units', '/sections/valuation/as_is/content/purchase_price',
    '/frontmatter/quick_metrics/purchase_price',
  ] } });
});
it('validates the requested stage before parsing', () => {
  for (const stage of ['bogus', ''] as const) {
    // @ts-expect-error Invalid caller input at the JavaScript boundary.
    expect(() => assessRecord('not a record', { stage })).toThrow('Unknown assessment stage');
  }
});
it('uses declared rent currency', () => {
  const intake = [{path:'/sections/rent_roll/content/units/0/base_rent_annual', unit:'EUR/year'}];
  expect(assessRecord(source.replace('flags: []', 'currency_code: EUR\nflags: []'), {intake}).valid).toBe(true);
});
it('detects active allocations and loan intensities', () => {
  expect(assessRecord(source.replace('flags: []', '  loan_per_unit: 0\nfinancing_scope: all_equity\nflags: []')).arithmetic).toBe('failed');
  expect(assessRecord(source.replace('flags: []', 'distribution_scope: single_owner\nflags: []') + block('ownership', {partner_allocations:[{gp_share:0.2}]})).arithmetic).toBe('failed');
});
it('keeps the period on requested diagnostics', () => {
  expect(assessRecord(source, {requests:[{check:'dscr_noi',period:'Y2'}]}).checks[0]?.diagnostics[0]?.period).toBe('Y2');
});

it('keeps parse evidence on scope and variant errors', () => {
  expect(assessRecord(source.replace('flags: []', 'financing_scope: bad\nflags: []')).diagnostics[0]?.path).toBe('/frontmatter/financing_scope');
  expect(assessRecord(source.replace('section=property', 'section=property variant=content')).diagnostics[0]?.params.line).toBeGreaterThan(0);
});

it('deduplicates reworded messages only within their period', () => {
  const d = assessRecord(source, { requests: [{check: 'dscr_noi'}] }).checks[0]!.diagnostics[0]!;
  expect(ordered([{...d, period:'Y2'}, {...d, period:'Y1'}, {...d, period:'Y2', message:'other'}]).map(i => i.period)).toEqual(['Y1','Y2']);
});
it('takes registered quick metric units from the selected class dictionary', () => {
  const path = '/frontmatter/quick_metrics/dscr_noi';
  expect(assessRecord(source, {intake:[{path, unit:'%'}]}).diagnostics).toMatchObject([{ code:'UNIT-01', path, params:{expected_unit:'x', actual_unit:'%'} }]);
});

it('retains native evidence when L1 relationships collide on the exit value', () => {
  const target = { section: 'dcf', variant: null, pointer: '/exit_analysis/exit_value_gross' };
  const relationships = ['forward-12', 'trailing-12'].map(exit_noi_basis => ({
    id: 'exit', target, identity: 'exit', procedure_version: '1', inputs: [], conventions: { exit_noi_basis },
  }));
  const input = source.replace('flags: []', 'currency_code: USD\nconventions:\n  exit_noi_basis: forward-12\nflags: []') +
    block('dcf', {
      exit_analysis: { exit_noi: 1500000, exit_cap_rate: 0.06, exit_value_gross: 25000000 },
      pro_forma: { profile: 'pro-forma', level: 'L1', convention_registry: 'uwmd.pro-forma.l1.1', rows: [], relationships },
    });
  const claims = assessRecord(input).checks.filter(c => c.path.endsWith('/exit_value_gross'));
  expect(claims).toMatchObject([{ check: 'exit_value_gross', computed: 25000000, state: 'unverifiable',
    diagnostics: [{ params: { rule: 'relationship_collision' } }] }]);
});
