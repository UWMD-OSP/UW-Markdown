import * as rules from './rule-sets.js';
import { expect, it, vi } from 'vitest';
import { claimChecks } from './claim-checks.js';
import { parseUWFile } from './parser.js';

const period = '{"start":"2028-02-29","end_exclusive":"2029-02-28","point_in_time":"closing"}';
function record(quick = '', service = '100') {
  return parseUWFile(`---
uw_version: "3.0"
asset_class: multifamily
conventions:
  reserves_placement: below-noi
${quick ? `quick_metrics:\n${quick}` : ''}
---
\`\`\`json uw:section=noi_model
{"coverage_period":${period},"net_operating_income":135}
\`\`\`
\`\`\`json uw:section=debt_structure variant=a
{"coverage_period":${period},"_role":"senior","annual_debt_service":${service}}
\`\`\`
`);
}

it('preserves source scale and deduplicates requested authored comparisons', () => {
  expect(
    claimChecks(record('  dscr_noi_dscr_debt_service: actual\n  dscr_noi: 1.40'), [
      { check: 'dscr_noi' },
    ]).filter((c) => c.check === 'dscr_noi'),
  ).toMatchObject([
    {
      state: 'failed',
      computed: 1.35,
      diagnostics: [{ code: 'CHK-01', params: { expected: '1.35', actual: '1.40' } }],
    },
  ]);
});

it('separates computation from comparison and keeps periods', () => {
  const checks = claimChecks(record('  dscr_noi_dscr_debt_service: actual'), [
    { check: 'dscr_noi', mode: 'compute', period: 'Y1' },
    { check: 'dscr_noi', period: 'Y2' },
  ]);
  expect(checks).toContainEqual(
    expect.objectContaining({ period: 'Y1', state: 'not_present', computed: 1.35 }),
  );
  expect(checks).toContainEqual(
    expect.objectContaining({
      period: 'Y2',
      state: 'unverifiable',
      diagnostics: [
        expect.objectContaining({
          code: 'REQ-02',
          path: '/frontmatter/quick_metrics/dscr_noi',
          params: { expected_type: 'number', unit: 'x' },
        }),
      ],
    }),
  );
});

it.each([
  ['null', 'REQ-03'],
  ['0', 'NUM-01'],
  ['-1', 'NUM-02'],
  ['1e-19', 'NUM-03'],
])('locates service %s in the actual map', (service, code) => {
  expect(
    claimChecks(record('  dscr_noi_dscr_debt_service: actual\n  dscr_noi: 1.35', service), []).filter(
      (c) => c.check === 'dscr_noi',
    ),
  ).toMatchObject([
    {
      state: 'unverifiable',
      diagnostics: [{ code, path: '/sections/debt_structure/a/content/annual_debt_service' }],
    },
  ]);
});

it('checks source bounds first and keeps independent requirements', () => {
  const checks = claimChecks(record('  cap_rate: 1e-19\n  x_private: 1'), [
    { check: 'price_per_unit', mode: 'compute' },
    { check: 'x_private' },
  ]);
  expect(checks.find((c) => c.check === 'cap_rate')?.diagnostics).toMatchObject([
    { code: 'NUM-03', params: { resource: 'scale', limit: 18 } },
  ]);
  expect(checks.find((c) => c.check === 'x_private')?.diagnostics).toMatchObject([{ code: 'REQ-05' }]);
  expect(checks.find((c) => c.check === 'price_per_unit')?.diagnostics.map((d) => d.path)).toEqual(
    expect.arrayContaining(['/sections/property', '/sections/valuation']),
  );
});

it('requires both missing sections for NCF coverage without substituting NOI', () => {
  const doc = parseUWFile(
    '---\nuw_version: "3.0"\nasset_class: multifamily\nquick_metrics:\n  dscr_ncf: 1.35\n---\n',
  );
  expect(claimChecks(doc, [])[0].diagnostics.map((d) => d.path)).toEqual(
    expect.arrayContaining(['/sections/debt_structure', '/sections/noi_model']),
  );
});

it('uses the selected LTV basis and Y1 cash flow without requesting fallback inputs', () => {
  const doc = parseUWFile(`---
uw_version: "3.0"
asset_class: multifamily
quick_metrics:
  cash_on_cash: 0.10
---
\`\`\`json uw:section=debt_structure
{"ltv_basis":"purchase-price","loan_amount":50,"sizing_metrics":{"ltv":0.50}}
\`\`\`
\`\`\`json uw:section=valuation
{"purchase_price":100}
\`\`\`
\`\`\`json uw:section=sources_uses
{"equity_metrics":{"equity_total":50}}
\`\`\`
\`\`\`json uw:section=dcf
{"annual_cash_flows":[{"year":1,"net_cash_flow_levered":5}]}
\`\`\`
`);
  expect(claimChecks(doc, []).map((c) => c.state)).toEqual(['verified', 'verified']);
});

it('does not recover precision by stringifying a projected statement', () => {
  const doc = record('  dscr_noi_dscr_debt_service: actual\n  dscr_noi: 1.35');
  doc.frontmatter.quick_metrics = { ...doc.frontmatter.quick_metrics };
  expect(claimChecks(doc, []).find((c) => c.check === 'dscr_noi')?.diagnostics).toMatchObject([
    { code: 'REQ-06' },
  ]);
});

it('uses property identity, exact stated scale and only requires currency for money', () => {
  const doc = parseUWFile(`---
uw_version: "3.0"
quick_metrics:
  cap_rate: 0.1
  price_per_unit: 50
  private_ratio: 2
---
\`\`\`json uw:section=property
{"asset_class":"multifamily","total_units":2}
\`\`\`
\`\`\`json uw:section=valuation
{"purchase_price":100}
\`\`\`
\`\`\`json uw:section=noi_model
{"net_operating_income":10.05}
\`\`\`
`);
  const checks = claimChecks(doc, [{ check: 'private_ratio' }]);
  expect(checks.find((c) => c.check === 'cap_rate')?.diagnostics).toMatchObject([
    { code: 'CHK-01', params: { expected: '0.101', actual: '0.1' } },
  ]);
  expect(checks.find((c) => c.check === 'price_per_unit')?.diagnostics).toMatchObject([
    { code: 'REQ-02', path: '/frontmatter/currency_code' },
  ]);
  expect(checks.find((c) => c.check === 'private_ratio')?.diagnostics).toMatchObject([{ code: 'REQ-05' }]);
});

it('reads explicit escaped extension targets and compares unrounded sizes', () => {
  const doc = parseUWFile(`---
uw_version: "3.0"
asset_class: multifamily
---
\`\`\`json uw:section=property
{"total_units":2.5}
\`\`\`
\`\`\`json uw:section=x_screen
{"a/b~":2}
\`\`\`
`);
  expect(
    claimChecks(doc, [{ check: 'total_units', path: '/extensions/x_screen/block/content/a~1b~0' }]),
  ).toMatchObject([
    { state: 'failed', diagnostics: [{ code: 'CHK-01', params: { expected: '2.5', actual: '2' } }] },
  ]);
});

it('checks a derived denominator rather than treating both positive leaves as divisors', () => {
  const doc = record('  cap_rate: 1.35', '35');
  const original = rules.ruleSetFor(doc);
  const dict = original.metric_dictionary;
  const calculations = dict.calculations.map((m) =>
    m.id === 'cap_rate'
      ? {
          ...m,
          formula:
            'noi_model.net_operating_income / (debt_structure.annual_debt_service - noi_model.net_operating_income)',
        }
      : m,
  );
  const spy = vi
    .spyOn(rules, 'ruleSetFor')
    .mockReturnValue({ ...original, metric_dictionary: { ...dict, calculations } });
  try {
    expect(claimChecks(doc, []).find((c) => c.check === 'cap_rate')?.diagnostics).toMatchObject([
      { code: 'NUM-02', params: { constraint: 'positive_denominator' } },
    ]);
  } finally {
    spy.mockRestore();
  }
});

it('reports a coverage statement limit before requesting selectors or operands', () => {
  const doc = parseUWFile(
    '---\nuw_version: "3.0"\nasset_class: office\nquick_metrics:\n  dscr_noi: 1e-19\n---\n',
  );
  expect(claimChecks(doc, [])[0].diagnostics).toMatchObject([
    { code: 'NUM-03', path: '/frontmatter/quick_metrics/dscr_noi' },
  ]);
});
