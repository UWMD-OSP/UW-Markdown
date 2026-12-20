import { parseUWFile } from './parser.js';
import { describe, expect, it } from 'vitest';
import { BUILTIN_REMEDIATIONS } from './protocol.js';
import { validateUWFile } from './validator.js';
import { DEFAULT_THRESHOLDS, FINANCIAL_VALIDITY_CODES, type DealFlag, type ParsedUWFile, type UWBlock } from './types.js';

function block(section: string, content: Record<string, unknown>): UWBlock {
  return {
    annotation: { section }, content,
    meta: { section, lifecycle: { revision: 1, superseded: false }, provenance: { source: 'manual', agent_id: null, agent_version: null, actor: 'test', timestamp: '2026-08-12T00:00:00Z', notes: null }, quality: { confidence: 'high', human_review_required: false, flags: [] }, integrity: { input_hash: null } },
    prose: '', rawJson: JSON.stringify(content), lineStart: 1, lineEnd: 1,
  };
}

function file(
  quickMetrics: Record<string, number | string> = {},
  sections: Record<string, UWBlock> = {},
): ParsedUWFile {
  return {
    frontmatter: { uw_version: '3.0', asset_class: 'multifamily', quick_metrics: quickMetrics } as ParsedUWFile['frontmatter'],
    sections, prose: {}, pipeline_log: [], custom_calculations: [], custom_scenarios: [],
    extensions: {}, superseded: {}, raw: '',
  };
}

function flags(parsed: ParsedUWFile, code: string): DealFlag[] {
  return validateUWFile(parsed).deal_flags.filter((flag) => flag.code === code);
}

function expectRegistered(flag: DealFlag, code: string, band: DealFlag['band'], field: string): void {
  expect(BUILTIN_REMEDIATIONS.some((candidate) => candidate.code === code), code).toBe(true);
  expect((FINANCIAL_VALIDITY_CODES as readonly string[]).includes(code), code).toBe(true);
  expect(flag).toMatchObject({ code, band, field });
  // RFC 0109 D2: the flag's closed shape, with no `severity`.
  expect(Object.keys(flag).sort()).toEqual(['band', 'code', 'field', 'message', 'section', 'threshold', 'value']);
}

describe('validateUWFile — FV financial validity', () => {
  const sec = (section: string, content: Record<string, unknown>) => () => file({}, { [section]: block(section, content) });
  const at = (path: string, value: number): Record<string, unknown> => {
    if (path === 'sizing_metrics.dscr_noi[0].value') return { sizing_metrics: { dscr_noi: [{ value, dscr_debt_service: 'actual' }] } };
    if (path === 'sizing_metrics.debt_yield_noi[0].value') return { sizing_metrics: { debt_yield_noi: [{ value, balance: 'loan-at-close' }] } };
    const keys = path.split('.');
    const root: Record<string, unknown> = {};
    let cursor = root;
    for (const key of keys.slice(0, -1)) {
      const child: Record<string, unknown> = {};
      cursor[key] = child;
      cursor = child;
    }
    cursor[keys.at(-1)!] = value;
    return root;
  };
  // Every Format-defined home (Format §5.2, RFC 0105): frontmatter quick_metrics
  // and the section field, each checked on its own.
  const cases: Array<{
    code: string;
    severity: DealFlag['band'];
    section?: string;
    field: string;
    trigger: () => ParsedUWFile;
    boundary: () => ParsedUWFile;
  }> = [
    { code: 'FV-01', severity: 'warning', field: 'quick_metrics.cap_rate', trigger: () => file({ cap_rate: DEFAULT_THRESHOLDS.cap_rate.warning_below - 0.001 }), boundary: () => file({ cap_rate: DEFAULT_THRESHOLDS.cap_rate.warning_below }) },
    { code: 'FV-01', severity: 'warning', section: 'valuation', field: 'going_in_cap_rate', trigger: sec('valuation', { going_in_cap_rate: DEFAULT_THRESHOLDS.cap_rate.warning_below - 0.001 }), boundary: sec('valuation', { going_in_cap_rate: DEFAULT_THRESHOLDS.cap_rate.warning_below }) },
    { code: 'FV-02', severity: 'warning', field: 'quick_metrics.cap_rate', trigger: () => file({ cap_rate: DEFAULT_THRESHOLDS.cap_rate.warning_above + 0.001 }), boundary: () => file({ cap_rate: DEFAULT_THRESHOLDS.cap_rate.warning_above }) },
    { code: 'FV-03', severity: 'warning', field: 'quick_metrics.debt_yield_noi', trigger: () => file({ debt_yield_noi_balance: 'loan-at-close', debt_yield_noi: DEFAULT_THRESHOLDS.debt_yield.warning_below - 0.001 }), boundary: () => file({ debt_yield_noi_balance: 'loan-at-close', debt_yield_noi: DEFAULT_THRESHOLDS.debt_yield.warning_below }) },
    { code: 'FV-03', severity: 'warning', section: 'debt_structure', field: 'sizing_metrics.debt_yield_noi[0].value', trigger: sec('debt_structure', at('sizing_metrics.debt_yield_noi[0].value', DEFAULT_THRESHOLDS.debt_yield.warning_below - 0.001)), boundary: sec('debt_structure', at('sizing_metrics.debt_yield_noi[0].value', DEFAULT_THRESHOLDS.debt_yield.warning_below)) },
    { code: 'FV-04', severity: 'warning', field: 'quick_metrics.dscr_noi', trigger: () => file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: DEFAULT_THRESHOLDS.dscr.warning_below - 0.001 }), boundary: () => file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: DEFAULT_THRESHOLDS.dscr.warning_below }) },
    { code: 'FV-04', severity: 'warning', section: 'debt_structure', field: 'sizing_metrics.dscr_noi[0].value', trigger: sec('debt_structure', at('sizing_metrics.dscr_noi[0].value', DEFAULT_THRESHOLDS.dscr.warning_below - 0.001)), boundary: sec('debt_structure', at('sizing_metrics.dscr_noi[0].value', DEFAULT_THRESHOLDS.dscr.warning_below)) },
    { code: 'FV-05', severity: 'warning', section: 'dcf', field: 'returns.equity_multiple', trigger: sec('dcf', at('returns.equity_multiple', DEFAULT_THRESHOLDS.equity_multiple.warning_below - 0.01)), boundary: sec('dcf', at('returns.equity_multiple', DEFAULT_THRESHOLDS.equity_multiple.warning_below)) },
    { code: 'FV-06', severity: 'warning', section: 'dcf', field: 'returns.equity_multiple', trigger: sec('dcf', at('returns.equity_multiple', DEFAULT_THRESHOLDS.equity_multiple.warning_above + 0.01)), boundary: sec('dcf', at('returns.equity_multiple', DEFAULT_THRESHOLDS.equity_multiple.warning_above)) },
    { code: 'FV-07', severity: 'warning', field: 'quick_metrics.irr_projected', trigger: () => file({ irr_projected: DEFAULT_THRESHOLDS.irr.warning_below - 0.001 }), boundary: () => file({ irr_projected: DEFAULT_THRESHOLDS.irr.warning_below }) },
    { code: 'FV-07', severity: 'warning', section: 'dcf', field: 'returns.levered_irr', trigger: sec('dcf', at('returns.levered_irr', DEFAULT_THRESHOLDS.irr.warning_below - 0.001)), boundary: sec('dcf', at('returns.levered_irr', DEFAULT_THRESHOLDS.irr.warning_below)) },
    { code: 'FV-08', severity: 'warning', field: 'quick_metrics.irr_projected', trigger: () => file({ irr_projected: DEFAULT_THRESHOLDS.irr.warning_above + 0.001 }), boundary: () => file({ irr_projected: DEFAULT_THRESHOLDS.irr.warning_above }) },
    { code: 'FV-09', severity: 'warning', field: 'quick_metrics.ltv', trigger: () => file({ ltv: DEFAULT_THRESHOLDS.ltv.warning_above + 0.001 }), boundary: () => file({ ltv: DEFAULT_THRESHOLDS.ltv.warning_above }) },
    { code: 'FV-09', severity: 'warning', section: 'debt_structure', field: 'sizing_metrics.ltv', trigger: sec('debt_structure', at('sizing_metrics.ltv', DEFAULT_THRESHOLDS.ltv.warning_above + 0.001)), boundary: sec('debt_structure', at('sizing_metrics.ltv', DEFAULT_THRESHOLDS.ltv.warning_above)) },
    { code: 'FV-10', severity: 'warning', section: 'noi_model', field: 'expenses.expense_ratio', trigger: sec('noi_model', at('expenses.expense_ratio', DEFAULT_THRESHOLDS.opex_ratio.warning_below - 0.001)), boundary: sec('noi_model', at('expenses.expense_ratio', DEFAULT_THRESHOLDS.opex_ratio.warning_below)) },
    { code: 'FV-11', severity: 'warning', section: 'noi_model', field: 'expenses.expense_ratio', trigger: sec('noi_model', at('expenses.expense_ratio', DEFAULT_THRESHOLDS.opex_ratio.warning_above + 0.001)), boundary: sec('noi_model', at('expenses.expense_ratio', DEFAULT_THRESHOLDS.opex_ratio.warning_above)) },
    { code: 'FV-12', severity: 'warning', section: 'dcf', field: 'assumptions.revenue_growth_rate', trigger: sec('dcf', at('assumptions.revenue_growth_rate', DEFAULT_THRESHOLDS.annual_rent_growth.warning_above + 0.001)), boundary: sec('dcf', at('assumptions.revenue_growth_rate', DEFAULT_THRESHOLDS.annual_rent_growth.warning_above)) },
    { code: 'FV-13', severity: 'warning', section: 'noi_model', field: 'income.vacancy_credit_loss.rate_applied', trigger: sec('noi_model', at('income.vacancy_credit_loss.rate_applied', DEFAULT_THRESHOLDS.vacancy_rate.warning_below - 0.001)), boundary: sec('noi_model', at('income.vacancy_credit_loss.rate_applied', DEFAULT_THRESHOLDS.vacancy_rate.warning_below)) },
    { code: 'FV-15', severity: 'warning', field: 'quick_metrics.ltc', trigger: () => file({ ltc: DEFAULT_THRESHOLDS.ltc.warning_above + 0.001 }), boundary: () => file({ ltc: DEFAULT_THRESHOLDS.ltc.warning_above }) },
    { code: 'FV-15', severity: 'warning', section: 'sources_uses', field: 'equity_metrics.loan_to_cost', trigger: sec('sources_uses', at('equity_metrics.loan_to_cost', DEFAULT_THRESHOLDS.ltc.warning_above + 0.001)), boundary: sec('sources_uses', at('equity_metrics.loan_to_cost', DEFAULT_THRESHOLDS.ltc.warning_above)) },
    { code: 'FV-14', severity: 'warning', section: 'noi_model', field: 'income.vacancy_credit_loss.rate_applied', trigger: sec('noi_model', at('income.vacancy_credit_loss.rate_applied', DEFAULT_THRESHOLDS.vacancy_rate.warning_above + 0.001)), boundary: sec('noi_model', at('income.vacancy_credit_loss.rate_applied', DEFAULT_THRESHOLDS.vacancy_rate.warning_above)) },
  ];

  for (const testCase of cases) {
    it(`flags ${testCase.code} at ${testCase.field} past its configured boundary, as a deal flag (RFC 0109)`, () => {
      const result = validateUWFile(testCase.trigger());
      const found = result.deal_flags.filter((flag) => flag.code === testCase.code);
      expect(found, testCase.code).toHaveLength(1);
      expectRegistered(found[0]!, testCase.code, testCase.severity, testCase.field);
      expect(found[0]!.section).toBe(testCase.section ?? 'frontmatter');
      expect(result.issues.filter((issue) => issue.code.startsWith('FV-'))).toEqual([]);
    });

    it(`does not flag ${testCase.code} at ${testCase.field} exactly at its configured boundary`, () => {
      expect(flags(testCase.boundary(), testCase.code)).toEqual([]);
    });
  }

  it('crosses the DSCR and LTV error bands after their error thresholds', () => {
    const dscr = flags(file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: DEFAULT_THRESHOLDS.dscr.error_below - 0.001 }), 'FV-04');
    const ltv = flags(file({ ltv: DEFAULT_THRESHOLDS.ltv.error_above + 0.001 }), 'FV-09');

    expect(dscr.some((flag) => flag.band === 'error')).toBe(true);
    expect(ltv.some((flag) => flag.band === 'error')).toBe(true);
  });

  it('does not cross the DSCR or LTV error bands exactly at their error thresholds', () => {
    const dscr = flags(file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: DEFAULT_THRESHOLDS.dscr.error_below }), 'FV-04');
    const ltv = flags(file({ ltv: DEFAULT_THRESHOLDS.ltv.error_above }), 'FV-09');

    expect(dscr.some((flag) => flag.band === 'error')).toBe(false);
    expect(ltv.some((flag) => flag.band === 'error')).toBe(false);
  });

  it('reports only the most severe band crossed, once per home (RFC 0105 D2)', () => {
    const dscr = flags(file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: 0.95 }), 'FV-04');
    expect(dscr.map((flag) => flag.band)).toEqual(['error']);
    const ltv = flags(file({ ltv: 0.9 }), 'FV-09');
    expect(ltv.map((flag) => flag.band)).toEqual(['error']);
  });

  it('checks each stated home on its own (RFC 0105 D1)', () => {
    const parsed = file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: 0.95 }, { debt_structure: block('debt_structure', at('sizing_metrics.dscr_noi[0].value', 1.1)) });
    expect(flags(parsed, 'FV-04').map((flag) => [flag.section, flag.field, flag.band])).toEqual([
      ['frontmatter', 'quick_metrics.dscr_noi', 'error'],
      ['debt_structure', 'sizing_metrics.dscr_noi[0].value', 'warning'],
    ]);
  });

  it('crosses the LTC error band at each home, whatever the loan purpose (RFC 0107)', () => {
    const parsed = file({ ltc: 0.95 }, {
      sources_uses: block('sources_uses', at('equity_metrics.loan_to_cost', 0.85)),
      debt_structure: block('debt_structure', { loan_purpose: 'acquisition' }),
    });
    expect(flags(parsed, 'FV-15').map((flag) => [flag.section, flag.field, flag.band, flag.threshold])).toEqual([
      ['frontmatter', 'quick_metrics.ltc', 'error', { max: 0.9 }],
      ['sources_uses', 'equity_metrics.loan_to_cost', 'warning', { max: 0.8 }],
    ]);
    expect(flags(file({ ltc: DEFAULT_THRESHOLDS.ltc.error_above }), 'FV-15').map((flag) => flag.band)).toEqual(['warning']);
  });

  it('never lets a weak deal read as a broken record (RFC 0109)', () => {
    const weak = file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: 0.95, ltv: 0.9 });
    const strong = file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: 1.5, ltv: 0.6 });
    const a = validateUWFile(weak);
    const b = validateUWFile(strong);
    expect(a.deal_flags.map((flag) => [flag.code, flag.band])).toEqual([['FV-04', 'error'], ['FV-09', 'error']]);
    expect(b.deal_flags).toEqual([]);
    expect(a.overall_status).toBe(b.overall_status);
    expect(a.errors).toEqual(b.errors);
    expect(a.warnings).toEqual(b.warnings);
    expect(a.stage_readiness).toEqual(b.stage_readiness);
  });

  it('raises an error band to an error issue only for a listed code (RFC 0109 D3)', () => {
    const weak = file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: 0.95, ltv: 0.9 });
    const result = validateUWFile(weak, undefined, undefined, { financial_validity_errors: ['FV-04'] });
    const fv04 = result.issues.filter((issue) => issue.code === 'FV-04');
    expect(fv04).toHaveLength(1);
    expect(fv04[0]).toMatchObject({ code: 'FV-04', severity: 'error', section: 'frontmatter', field: 'quick_metrics.dscr_noi', value: 0.95, threshold: { min: 1 } });
    expect(fv04[0]!.title).toBe(BUILTIN_REMEDIATIONS.find((r) => r.code === 'FV-04')!.title);
    expect(result.errors).toContainEqual(fv04[0]);
    expect(result.overall_status).toBe('errors');
    expect(result.deal_flags.map((flag) => [flag.code, flag.band])).toEqual([['FV-09', 'error']]);
  });

  it('keeps the warning band of a listed code a deal flag (RFC 0109 D4)', () => {
    const result = validateUWFile(file({ dscr_noi_dscr_debt_service: 'actual', dscr_noi: 1.1 }), undefined, undefined, { financial_validity_errors: ['FV-04'] });
    expect(result.issues.filter((issue) => issue.code.startsWith('FV-'))).toEqual([]);
    expect(result.deal_flags.map((flag) => [flag.code, flag.band])).toEqual([['FV-04', 'warning']]);
  });

  it('reads no field the Format does not define (D4)', () => {
    const parsed = file({}, {
      noi_model: block('noi_model', { vacancy_rate: 0.5, effective_gross_income: 100, total_operating_expenses: 90 }),
      dcf: block('dcf', { levered_equity_multiple: 9, assumptions: { annual_rent_growth: 0.5 } }),
    });
    expect(validateUWFile(parsed).deal_flags).toEqual([]);
  });

  it('skips an absent, null or non-numeric home', () => {
    const parsed = file({}, { debt_structure: block('debt_structure', { sizing_metrics: { dscr_noi: [{ value: null, dscr_debt_service: 'actual' }], ltv: '0.95' } }) });
    expect(validateUWFile(parsed).deal_flags).toEqual([]);
  });

  it('reads the senior debt_structure among role-bearing variants', () => {
    const senior = block('debt_structure', { _role: 'senior', sizing_metrics: { dscr_noi: [{ value: 0.9, dscr_debt_service: 'actual' }] } });
    const mezz = block('debt_structure', { _role: 'mezzanine', sizing_metrics: { dscr_noi: [{ value: 2, dscr_debt_service: 'actual' }] } });
    const parsed = file({}, { debt_structure: { senior, mezz } as unknown as UWBlock });
    expect(flags(parsed, 'FV-04').map((flag) => flag.band)).toEqual(['error']);
  });
});

it('RFC 0138 checks each split statement, escalating only error bands', () => {
  const parsed = file({}, { debt_structure: block('debt_structure', { sizing_metrics: {
    dscr_ncf: [{ value: 0.9, dscr_debt_service: 'actual' }, { value: 1.1, dscr_debt_service: 'amortizing-constant' }],
    debt_yield_noi: [{ value: 0.06, balance: 'loan-at-close' }],
  } }) });
  Object.assign(parsed.frontmatter.quick_metrics!, { dscr_noi: 1.1, dscr_noi_dscr_debt_service: 'actual',
    debt_yield_ncf: 0.05, debt_yield_ncf_balance: 'balance-at-period' });
  const result = validateUWFile(parsed, undefined, undefined, { financial_validity_errors: ['FV-04'] });
  expect(result.deal_flags.map(f => f.field).sort()).toEqual(['quick_metrics.debt_yield_ncf', 'quick_metrics.dscr_noi',
    'sizing_metrics.debt_yield_noi[0].value', 'sizing_metrics.dscr_ncf[1].value']);
  expect(result.errors.map(i => i.field)).toContain('sizing_metrics.dscr_ncf[0].value');
});

it('RFC 0138 rejects incomplete choices, repeated selectors and malformed shocks', () => {
  const entry = { value: 1, dscr_debt_service: 'actual' };
  const parsed = file({}, { debt_structure: block('debt_structure', {
    sizing_metrics: { dscr_noi: [entry, entry], debt_yield_noi: [], inplace: { dscr_ncf: [entry] } },
    stress_dscr: { plus_100bps: { debt_yield_noi: [] } },
  }) });
  Object.assign(parsed.frontmatter, { conventions: { debt_yield_income: 'noi', dscr_basis: null } });
  const fields = validateUWFile(parsed).errors.map(i => i.field);
  expect(fields).toEqual(expect.arrayContaining(['conventions.debt_yield_balance', 'conventions.dscr_basis',
    'sizing_metrics.dscr_noi[1].dscr_debt_service', 'sizing_metrics.debt_yield_noi',
    'sizing_metrics.inplace.coverage_period', 'stress_dscr.plus_100bps.debt_yield_noi']));
});

it('RFC 0138 compares each reconstructed numerator independently of stated subtotals', () => {
  const parsed = parseUWFile(`---
uw_version: "3.0"
asset_class: multifamily
conventions:
  reserves_placement: below-noi
---
\`\`\`json uw:section=noi_model source=manual
{"income":{"effective_gross_income":100},"expenses":{"operating_ex_reserves":0,"replacement_reserves":{"value":100},"ti_lc":{"value":0},"recurring_capital_expenditures":{"value":0}},"net_operating_income":102,"net_cash_flow":501}
\`\`\`
\`\`\`json uw:section=debt_structure source=manual
{"underwritten_noi":102,"underwritten_ncf":501}
\`\`\`
`);
  expect(validateUWFile(parsed).issues.filter(i => i.code === 'CC-05').map(i => i.field))
    .toEqual(['underwritten_noi', 'underwritten_ncf']);
});

it('RFC 0138 admits signed interest and a clamped year but rejects IO-only sizing', () => {
  const window = { start: '2028-02-29', end_exclusive: '2029-02-28' };
  const row = { ...window, interest: -1, scheduled_principal: 0, segments: [{ ...window, principal: 100, annual_rate: -0.01 }] };
  const parsed = file({}, { debt_structure: block('debt_structure', {
    coverage_period: { ...window, point_in_time: 'closing' }, scheduled_service: [row], amortizing_sizing_service: [row],
  }) });
  expect(validateUWFile(parsed).issues.filter(i => i.code === 'COVERAGE-001').map(i => i.field))
    .toEqual(['amortizing_sizing_service']);
});

it('RFC 0138 refuses YAML nesting inside conventions', () => {
  expect(() => parseUWFile('---\nuw_version: "3.0"\nconventions:\n  debt_yield_basis:\n    income: noi\n---\n')).toThrow();
});
