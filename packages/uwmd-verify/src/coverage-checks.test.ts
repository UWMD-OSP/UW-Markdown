import { ASSET_CLASSES } from './types.js';
import { reconstructedIncome } from './coverage-checks.js';
import { expect, it } from 'vitest';
import { claimChecks } from './claim-checks.js';
import { assessRecord } from './assessment.js';
import { parseUWFile } from './parser.js';

const period = { start: '2028-02-29', end_exclusive: '2029-02-28', point_in_time: 'closing' };
const expenses = {
  operating_ex_reserves: 600000,
  total_operating_expenses: 600000,
  replacement_reserves: { value: 50000 },
  ti_lc: { value: 0 },
  recurring_capital_expenditures: { value: 0 },
};
const model = {
  coverage_period: period,
  income: { effective_gross_income: 2000000 },
  expenses,
  net_operating_income: 1400000,
  net_cash_flow: 1350000,
};
const actual = { value: 1.35, dscr_debt_service: 'actual' };
const sizing = {
  dscr_ncf: [actual, { value: 1.125, dscr_debt_service: 'amortizing-constant' }],
  debt_yield_noi: [{ value: 0.14, balance: 'loan-at-close' }],
  debt_yield_ncf: [{ value: 0.15, balance: 'balance-at-period' }],
};
const loan = {
  coverage_period: period,
  loan_amount: 10000000,
  opening_balance: 9000000,
  annual_debt_service: 1000000,
  amortizing_sizing_annual_debt_service: 1200000,
  sizing_metrics: sizing,
};
const quick = '  dscr_noi: 1.40\n  dscr_noi_dscr_debt_service: actual';
const base = '/sections/debt_structure/a/content';
function block(section: string, content: unknown) {
  return `\n\`\`\`json uw:section=${section}\n${JSON.stringify(content)}\n\`\`\`\n`;
}
function doc(debt: object = loan, noi: object = model, choices = '', extra = '', metrics = quick) {
  return parseUWFile(
    `---\nuw_version: "3.0"\nasset_class: office\ncurrency_code: USD\nconventions:\n  reserves_placement: below-noi${choices}\nquick_metrics:\n${metrics}\n---\n${block('noi_model', noi)}${block('debt_structure variant=a', { _role: 'senior', ...debt })}${extra}`,
  );
}
const run = (...args: Parameters<typeof doc>) => claimChecks(doc(...args), []);
it('checks every scalar and indexed value without a binding election', () => {
  const checks = run().filter((c) => /^(dscr|debt_yield)_/.test(c.check));
  expect(checks).toHaveLength(5);
  for (const c of checks) expect(c.state, c.path).toBe('verified');
  expect(checks).toContainEqual(
    expect.objectContaining({
      check: 'dscr_ncf',
      path: `${base}/sizing_metrics/dscr_ncf/1/value`,
      computed: 1.125,
    }),
  );
});
it('prefers detail and deducts office provisions once despite wrong subtotals', () => {
  const lines = Object.fromEntries(
    'real_estate_taxes insurance management_fees payroll_benefits utilities repairs_maintenance contract_services marketing_advertising administrative professional_fees'
      .split(' ')
      .map((k) => [k, { value: 60000, per_unit: 99 }]),
  );
  const checks = run(loan, {
    ...model,
    expenses: { ...expenses, ...lines, operating_ex_reserves: 1, ti_lc: { value: 120000 } },
  });
  expect(checks.find((c) => c.check === 'operating_ex_reserves')).toMatchObject({
    state: 'failed',
    computed: 600000,
  });
  expect(checks.find((c) => c.check === 'dscr_ncf')).toMatchObject({ state: 'failed', computed: 1.23 });
});
it('keeps conditional matches separate from evidence gaps', () => {
  const checks = run(loan, { ...model, expenses: { ...expenses, ti_lc: null } });
  expect(checks.find((c) => c.check === 'net_cash_flow')?.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'REQ-03', path: '/sections/noi_model/content/expenses/ti_lc' }),
  );
  expect(checks.find((c) => c.check === 'dscr_ncf')?.state).toBe('verified');
});
it('binds by selector and rejects a contradictory suffix even on tied amounts', () => {
  const checks = run(
    {
      ...loan,
      sizing_metrics: {
        dscr_ncf: sizing.dscr_ncf,
        max_loan_at_dscr: 1,
        max_loan_at_ltv: 1,
        binding_constraint: 'dscr_noi',
      },
    },
    model,
    '\n  dscr_basis: ncf\n  dscr_debt_service: actual',
  );
  expect(checks.find((c) => c.check === 'binding_constraint')?.diagnostics[0]?.params).toEqual({
    expected: 'dscr_ncf',
    actual: 'dscr_noi',
  });
});
it('does not reuse underwritten evidence for in-place or shocked entries', () => {
  const checks = run({
    ...loan,
    sizing_metrics: { inplace: { coverage_period: period, dscr_ncf: [actual] } },
    stress_dscr: { plus_100bps: { dscr_ncf: [actual] } },
  });
  expect(checks.filter((c) => c.check === 'dscr_ncf').map((c) => c.state)).toEqual([
    'unverifiable',
    'unverifiable',
  ]);
});
it('prefers signed payments and checks interest separately', () => {
  const row = {
    ...period,
    interest: -10000,
    scheduled_principal: 1010000,
    segments: [{ ...period, principal: 1000000, annual_rate: -0.01 }],
  };
  const checks = run(
    { ...loan, annual_debt_service: 1, scheduled_service: [row], scheduled_posting_basis: 'per_payment' },
    model,
    '\n  interest_accrual: actual/365f',
  );
  expect(checks.find((c) => c.check === 'annual_debt_service')).toMatchObject({
    state: 'failed',
    computed: 1000000,
  });
  expect(checks.find((c) => c.check === 'interest')).toMatchObject({
    state: 'verified',
    path: `${base}/scheduled_service/0/interest`,
  });
  expect(checks.find((c) => c.check === 'dscr_noi')?.state).toBe('verified');
});
it('refuses ambiguous seniors and isolates the scalar exit claim', () => {
  const checks = run(
    loan,
    model,
    '\n  exit_noi_basis: forward-12',
    block('debt_structure variant=b', { _role: 'senior', ...loan }) +
      block('dcf', { exit_analysis: { exit_value_gross: 25000000, exit_noi: 1500000, exit_cap_rate: 0.06 } }),
  );
  expect(checks.find((c) => c.check === 'dscr_noi')?.diagnostics[0]?.code).toBe('REQ-04');
  expect(checks.find((c) => c.check === 'exit_value_gross')).toMatchObject({
    state: 'verified',
    computed: 25000000,
    origins: ['/frontmatter/conventions/exit_noi_basis', '/sections/dcf/content/exit_analysis/exit_value_gross'],
  });
});
it('rejects retired statement homes at admission', () => {
  expect(assessRecord(doc(loan, model, '', '', '  dscr: 1.4')).diagnostics).toContainEqual(
    expect.objectContaining({ code: 'CHK-03', path: '/frontmatter/quick_metrics/dscr' }),
  );
});

it('checks above-NOI placement, typed provisions, and negative coverage', () => {
  const parsed = doc(loan, {
    ...model,
    expenses: { ...expenses, recurring_capital_expenditures: { value: 50000 } },
  });
  parsed.frontmatter.conventions = { reserves_placement: 'above-noi' };
  const checks = claimChecks(parsed, []);
  expect(checks.find((c) => c.check === 'total_operating_expenses')?.computed).toBe(650000);
  expect(checks.find((c) => c.check === 'dscr_ncf')?.computed).toBe(1.3);
  expect(checks.find((c) => c.check === 'dscr_noi')?.computed).toBe(1.35);
  expect(
    run(loan, { ...model, income: { effective_gross_income: 500000 } }).find((c) => c.check === 'dscr_noi')
      ?.computed,
  ).toBe(-0.1);
});
it('requires placement on ties and keeps selector gaps local', () => {
  const parsed = doc(loan, { ...model, expenses: { ...expenses, replacement_reserves: { value: 0 } } });
  delete parsed.frontmatter.conventions;
  expect(claimChecks(parsed, []).find((c) => c.check === 'dscr_noi')?.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'REQ-01', path: '/frontmatter/conventions/reserves_placement' }),
  );
  const checks = run(loan, model, '', '', '  dscr_noi: 1.4');
  expect(checks.find((c) => c.check === 'dscr_noi')?.diagnostics[0]?.path).toBe(
    '/frontmatter/quick_metrics/dscr_noi_dscr_debt_service',
  );
  expect(checks.find((c) => c.check === 'debt_yield_ncf')?.state).toBe('verified');
});
it('compares every applicable maximum, accepts ties and requires missing amounts', () => {
  const binding = (extra: object) =>
    run({
      ...loan,
      sizing_metrics: { binding_constraint: 'ltv', max_loan_at_ltv: 100, ltc: 0.5, ...extra },
    }).find((c) => c.check === 'binding_constraint');
  expect(binding({ max_loan_at_ltc: 100 })?.state).toBe('verified');
  expect(binding({ max_loan_at_ltc: 90 })?.state).toBe('failed');
  expect(binding({})?.diagnostics[0]?.path).toBe(`${base}/sizing_metrics/max_loan_at_ltc`);
});
it('never chooses the cost variant that happens to support stated LTC', () => {
  const document = doc(
    { ...loan, sizing_metrics: { ...sizing, ltc: 0.5 } }, model, '',
    block('sources_uses variant=z', { _role: 'primary', uses: { total: 20000000 } }) +
    block('sources_uses variant=b', { _role: 'primary', uses: { total: 25000000 } }),
  );
  const path = `${base}/sizing_metrics/ltc`;
  const checks = claimChecks(document, [{ check: 'ltc', path }]);
  expect(checks.filter(c => c.check === 'ltc')).toMatchObject([{
    path, state: 'unverifiable', diagnostics: [{ code: 'REQ-04', path: '/sections/sources_uses',
      params: { candidate_paths: ['/sections/sources_uses/b', '/sections/sources_uses/z'] } }],
  }]);
  expect(checks.find(c => c.check === 'dscr_noi')?.state).toBe('verified');
});
it('compares sizing LTC and reports conflicts without filling LTV basis', () => {
  const checks = run(
    { ...loan, ltv_basis: 'purchase-price', sizing_metrics: { ltc: 0.5 } },
    model,
    '\n  ltv_basis: underwritten-value',
    block('sources_uses', { uses: { total: 20000000 } }),
  );
  expect(checks.find((c) => c.check === 'ltc')).toMatchObject({
    state: 'verified',
    path: `${base}/sizing_metrics/ltc`,
  });
  expect(checks.find((c) => c.check === 'ltv_basis')?.state).toBe('failed');
});
it('checks a period total only once, keeping gaps and both service bases separate', () => {
  const rows = [
    { start: period.start, end_exclusive: '2028-07-01' },
    { start: '2028-07-01', end_exclusive: period.end_exclusive },
  ].map((dates, i) => ({
    ...dates,
    interest: i ? 600000 : 400000,
    scheduled_principal: 0,
    segments: [{ ...dates, principal: 10000000, annual_rate: 0.1 }],
  }));
  const checks = run(
    {
      ...loan,
      scheduled_service: rows,
      scheduled_posting_basis: 'period_total',
      amortizing_sizing_service: [{ ...rows[1], scheduled_principal: 600000 }],
    },
    model,
    '\n  interest_accrual: actual/365f',
  );
  expect(
    checks.filter((c) => c.check === 'interest' && c.path.startsWith(`${base}/scheduled_service`)),
  ).toMatchObject([{ state: 'verified', computed: 1000000 }]);
  expect(checks.find((c) => c.check === 'amortizing_sizing_annual_debt_service')?.diagnostics[0]?.code).toBe(
    'NUM-02',
  );
  expect(checks.find((c) => c.path.endsWith('dscr_ncf/1/value'))?.state).toBe('verified');
});
it('blocks stubs, unavailable facilities, and zero derived service', () => {
  for (const extra of [
    { point_in_time: 'stabilization' },
    { coverage_period: { ...period, end_exclusive: '2028-12-31' } },
  ]) {
    expect(run({ ...loan, ...extra }).find((c) => c.check === 'dscr_noi')?.state).toBe('unverifiable');
  }
  const checks = run({ ...loan, scheduled_service: [{ ...period, interest: -1, scheduled_principal: 1 }] });
  expect(checks.find((c) => c.check === 'dscr_noi')?.diagnostics[0]?.code).toBe('NUM-01');
});
it('checks both remaining quick cards with their own selectors', () => {
  const checks = run(
    loan,
    model,
    '',
    '',
    '  debt_yield_noi: 0.14\n  debt_yield_noi_balance: loan-at-close\n  debt_yield_ncf: 0.15\n  debt_yield_ncf_balance: balance-at-period',
  );
  expect(checks.filter((c) => c.path.startsWith('/frontmatter/')).map((c) => c.state)).toEqual([
    'verified',
    'verified',
  ]);
});
it('requires positive exit cap and refuses an NCF measure', () => {
  for (const [extra, code] of [
    [{ exit_cap_rate: 0 }, 'NUM-01'],
    [{ exit_cap_rate: -1 }, 'NUM-02'],
    [{ exit_noi_measure: 'ncf' }, 'REQ-05'],
  ] as const) {
    const checks = run(
      loan,
      model,
      '\n  exit_noi_basis: trailing-12',
      block('dcf', { exit_analysis: { exit_value_gross: 1, exit_noi: 1, exit_cap_rate: 1, ...(extra as Record<string, unknown>) } }),
    );
    expect(checks.find((c) => c.check === 'exit_value_gross')?.diagnostics[0]?.code).toBe(code);
  }
});

it('projects only reconstructed values for the validator across income classes', () => {
  const parsed = doc();
  for (const asset of ASSET_CLASSES) {
    parsed.frontmatter.asset_class = asset;
    if (asset === 'land') {
      expect(reconstructedIncome(parsed)).toEqual({});
      const checks = claimChecks(parsed, []);
      expect(checks.find((c) => c.check === 'land_carry_noi')?.state).toBe('verified');
      expect(checks.find((c) => c.check === 'dscr_noi')?.state).toBe('unverifiable');
    } else {
      expect(reconstructedIncome(parsed)).toEqual({ noi: 1400000, ncf: 1350000 });
      expect(
        claimChecks(parsed, []).filter((c) => c.state === 'verified' && c.path.endsWith('/value')),
      ).toHaveLength(4);
    }
  }
  expect(reconstructedIncome(doc(loan, { ...model, expenses: { ...expenses, ti_lc: null } }))).toEqual({
    noi: 1400000,
  });
});

it('uses distinct local quotes for in-place and all three shocks', () => {
  const local = {
    net_cash_flow: 1200000,
    annual_debt_service: 1000000,
    dscr_ncf: [{ ...actual, value: 1.2 }],
  };
  const stress_dscr = Object.fromEntries([100, 200, 300].map((n) => [`plus_${n}bps`, local]));
  const checks = run({
    ...loan,
    sizing_metrics: { inplace: { ...local, coverage_period: period } },
    stress_dscr,
  });
  expect(checks.filter((c) => c.check === 'dscr_ncf').map((c) => c.computed)).toEqual([1.2, 1.2, 1.2, 1.2]);
});
it('keeps local decimal limits out of other comparisons', () => {
  const checks = run({ ...loan, opening_balance: 1e-19 });
  expect(checks.find((c) => c.check === 'debt_yield_ncf')?.diagnostics[0]).toMatchObject({
    code: 'NUM-03',
    path: `${base}/opening_balance`,
  });
  expect(checks.find((c) => c.check === 'debt_yield_noi')?.state).toBe('verified');
});
it('does not treat family names as aliases', () => {
  const checks = claimChecks(doc(), [{ check: 'coverage' }, { check: 'dscr' }, { check: 'debt_yield' }]);
  for (const key of ['coverage', 'dscr', 'debt_yield'])
    expect(checks.find((c) => c.check === key)?.diagnostics[0]?.code).toBe('REQ-05');
});
it('keeps the elected yield separate from a crossed debt service selector', () => {
  const checks = run(
    {
      ...loan,
      sizing_metrics: {
        ...sizing,
        binding_constraint: 'debt_yield_ncf',
        max_loan_at_dscr: 2,
        max_loan_at_debt_yield: 1,
      },
    },
    model,
    '\n  dscr_basis: ncf\n  dscr_debt_service: actual\n  debt_yield_income: ncf\n  debt_yield_balance: balance-at-period',
  );
  expect(checks.find((c) => c.check === 'binding_constraint')?.state).toBe('verified');
});
