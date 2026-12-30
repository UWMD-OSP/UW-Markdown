import { expect, it } from 'vitest';
import { parseUWFile } from '@uwmd/verify';
import { deriveDCF } from './dcf.js';
import { deriveDebt } from './debt.js';
import { deriveOperatingStatement } from './opstatement.js';
import { deriveRentRoll } from './rentroll.js';
import { deriveSourcesUses } from './sourcesuses.js';
import { deriveValuation } from './valuation.js';
import type { DerivedField } from './derived.js';

const values = (result: { fields: DerivedField[] }) => Object.fromEntries(result.fields.map(f => [f.path, f.value]));

// Format §4.9: cash on cash divides levered cash by invested equity.
it('uses positive equity below one without inventing missing exit operands', () => {
  expect(values(deriveDCF({ annual_cash_flows: [{ net_operating_income: 10, annual_debt_service: 8, cumulative_equity_invested: 0.5 }] })))
    .toMatchObject({ 'annual_cash_flows.0.net_cash_flow_levered': 2, 'annual_cash_flows.0.cash_on_cash_return': 4 }); // 2 / 0.5
  expect(values(deriveDCF({ annual_cash_flows: [{ net_operating_income: 10, annual_debt_service: 8, cumulative_equity_invested: -1 }] }))).not.toHaveProperty('annual_cash_flows.0.cash_on_cash_return');
  for (const exit of [{ exit_value_gross: 100 }, { disposition_costs: 10 }, { exit_value_net: 90 }, { loan_balance_at_exit: 60 }]) {
    const result = values(deriveDCF({ exit_analysis: exit }));
    expect(result).not.toHaveProperty('exit_analysis.exit_value_net');
    expect(result).not.toHaveProperty('exit_analysis.net_proceeds_to_equity');
  }
});

// Protocol debt-service identity: zero-rate principal / months; IO principal × rate.
it('distinguishes a six-month amortization from interest only and zero years', () => {
  expect(values(deriveDebt({ loan_amount: 120, interest_rate: 0, amortization: 'amortizing', amortization_years: 0.5, io_period_months: 0 })))
    .toMatchObject({ monthly_debt_service: 20, annual_debt_service: 240 }); // 120 / 6; 20 × 12
  for (const terms of [{ amortization: 'interest-only', amortization_years: 1 }, { amortization_years: 0 }]) {
    expect(values(deriveDebt({ loan_amount: 100, interest_rate: 0.12, ...terms })))
      .toEqual({ monthly_debt_service: 1, annual_debt_service: 12 });
  }
});

// RFC 0131: missing detail cannot become a zero in a generated aggregate.
it('does not turn an incomplete income or expense aggregate into a figure', () => {
  const partials = [
    { income: { gross_potential_rent: 100, less_vacancy_credit_loss: 10, less_concessions: 0, less_loss_to_lease: 0 } },
    { income: { other_income: { total: 10 } } },
    { expenses: { utilities: { total: 10 } } },
    { expenses: Object.fromEntries(['real_estate_taxes', 'insurance', 'management_fees', 'payroll_benefits', 'repairs_maintenance', 'contract_services', 'marketing_advertising', 'administrative', 'professional_fees', 'other_expenses'].map(key => [key, 1])) },
  ];
  for (const content of partials) {
    const result = values(deriveOperatingStatement(content));
    expect(result).not.toHaveProperty('income.effective_gross_income');
    expect(result).not.toHaveProperty('expenses.total_operating_expenses');
    expect(result).not.toHaveProperty('net_operating_income');
  }
});
it('does not invent vacancy, expense or NOI ratios from missing numerators', () => {
  const result = values(deriveOperatingStatement({ income: { gross_potential_rent: 100, effective_gross_income: 80 } }));
  for (const key of ['income.vacancy_pct', 'expense_ratio', 'noi_margin']) expect(result).not.toHaveProperty(key);
});

// Format §4.3 counts and rent sums. No text says what a missing rent adds; the
// zeros below record what the starter helper does today, not a rule.
it('counts one unit and preserves zero rents and zero occupied share', () => {
  const result = deriveRentRoll({ units: [{ unit_type: 'a', status: 'occupied' }] });
  expect(values(result)).toMatchObject({ total_units: 1, physical_occupancy_pct: 1, gross_potential_rent_monthly: 0, in_place_rent_monthly: 0 });
  const vacant = deriveRentRoll({ units: [{ unit_type: 'a', status: 'vacant' }] });
  expect(vacant.unit_mix_summary).toMatchObject([{ avg_rent_inplace: 0, occupancy_pct: 0 }]);
  // Format §4.3: an empty detail list supplies no units; the stated mix has
  // 2 units × 100 market rent, and 2 × 0.5 × 80 in-place rent.
  const summary = deriveRentRoll({ units: [], unit_mix_summary: [{ count: 2, occupancy_pct: 0.5, avg_rent_inplace: 80, avg_rent_market: 100 }] });
  expect(values(summary)).toMatchObject({ total_units: 2, occupied_units: 1, physical_occupancy_pct: 0.5, gross_potential_rent_monthly: 200, in_place_rent_monthly: 80 });
});
for (const status of ['notice', 'model', 'down']) it(`keeps a single ${status} unit in its count`, () => {
  expect(values(deriveRentRoll({ units: [{ status }] }))).toHaveProperty(`${status}_units`, 1);
});
it('withholds physical figures for unknown unit and tenant status', () => {
  expect(values(deriveRentRoll({ units: [{ status: 'unknown', monthly_rent: 10 }] }))).not.toHaveProperty('physical_occupancy_pct');
  const result = values(deriveRentRoll({ tenants: [{ status: 'unknown', leased_sf: 10, annual_base_rent: 20 }] }));
  for (const key of ['physical_occupancy_pct', 'occupied_sf', 'in_place_rent_per_sqft']) expect(result).not.toHaveProperty(key);
});
it('a missing mix count adds zero units and a missing rent adds zero currency', () => {
  expect(values(deriveRentRoll({ unit_mix_summary: [{ occupancy_pct: 0, avg_rent_market: 10 }] })))
    .toMatchObject({ total_units: 0, gross_potential_rent_monthly: 0 });
  expect(values(deriveRentRoll({ unit_mix_summary: [{ count: 1, occupancy_pct: 1 }] })))
    .toMatchObject({ total_units: 1, occupied_units: 1, physical_occupancy_pct: 1, in_place_rent_monthly: 0 });
});
it('zero occupancy is measured and unknown mix occupancy supplies no income', () => {
  expect(values(deriveRentRoll({ unit_mix_summary: [{ count: 1, occupancy_pct: 0, avg_rent_inplace: 10 }] })))
    .toMatchObject({ occupied_units: 0, physical_occupancy_pct: 0, in_place_rent_monthly: 0 });
  const result = values(deriveRentRoll({ unit_mix_summary: [{ count: 2, avg_rent_inplace: 10, avg_rent_market: 20 }] }));
  for (const key of ['occupied_units', 'physical_occupancy_pct', 'in_place_rent_monthly', 'in_place_rent_annual', 'loss_to_lease_monthly', 'loss_to_lease_pct']) expect(result).not.toHaveProperty(key);
});

// Format §4.3 commercial totals: weighted term = sum(rent × years) / sum(rent).
it('weights fractional rents and uses zero for absent area and rent', () => {
  const result = deriveRentRoll({ total_nra_sqft: 1, in_place_rent_per_sqft: 0, tenants: [
    { tenant_name: 'a', status: 'occupied', leased_sf: 1, annual_base_rent: 0.5, remaining_term_years: 2 },
    { tenant_name: 'b', status: 'vacant', leased_sf: 0, annual_base_rent: 100, remaining_term_years: 10 },
  ] });
  expect(values(result)).toMatchObject({ total_nra_sqft: 1, vacant_sf: 0, physical_occupancy_pct: 1, weighted_avg_lease_term_years: 2, in_place_rent_per_sqft: 0.5 });
  expect(result.tenant_concentration).toEqual([{ tenant_name: 'a', pct_of_nra: 1, pct_of_income: 1 }]);
  const missing = deriveRentRoll({ total_nra_sqft: null, tenants: [{ status: 'occupied', tenant_name: 'c' }] });
  expect(values(missing)).toMatchObject({ total_nra_sqft: 0, in_place_rent_annual: 0 });
  expect(missing.tenant_concentration).toEqual([]);
});
it('does not invent a zero-year term for a tenant whose term is missing', () => {
  const result = values(deriveRentRoll({ tenants: [{ status: 'occupied', leased_sf: 10, annual_base_rent: 20 }] }));
  expect(result).not.toHaveProperty('weighted_avg_lease_term_years');
});
it('foots income and area shares for concentration rows with tenant labels', () => {
  const tenants = Array.from({ length: 6 }, (_, i) => ({ tenant_name: String(i), status: 'occupied', leased_sf: 1, annual_base_rent: i + 1 }));
  const result = deriveRentRoll({ tenants }); // rent sum 21; five largest rents 6,5,4,3,2
  const expected = [
    { tenant_name: '5', pct_of_nra: 0.1667, pct_of_income: 0.2857 },
    { tenant_name: '4', pct_of_nra: 0.1667, pct_of_income: 0.2381 },
    { tenant_name: '3', pct_of_nra: 0.1667, pct_of_income: 0.1905 },
    { tenant_name: '2', pct_of_nra: 0.1667, pct_of_income: 0.1429 },
    { tenant_name: '1', pct_of_nra: 0.1667, pct_of_income: 0.0952 },
  ];
  for (const row of expected) expect(result.tenant_concentration?.find(item => item.tenant_name === row.tenant_name)).toEqual(row);
  expect(deriveRentRoll({ tenants: [{ status: 'occupied', leased_sf: 1, annual_base_rent: 2 }] }).tenant_concentration).toEqual([]);
});

// Format §4.8 / RFC 0081 §7: an unstated upfront amount or premium adds zero.
it('keeps one-line bucket totals and does not invent escrow or hedge costs', () => {
  const parsed = parseUWFile('---\nuw_version: "3.0"\n---\n```json uw:section=debt_structure\n{"rate_hedge":{}}\n```\n');
  const result = deriveSourcesUses({ sources: { equity: 100 }, uses: { purchase_price: 100, escrows: [{ name: 'interest' }, { name: 'operating' }] } }, parsed);
  expect(values(result)).toMatchObject({ 'sources.total': 100, 'uses.total': 100 });
  expect(result).toMatchObject({ sourcesTotal: 100, usesTotal: 100, gap: 0, balanced: true });
  expect(values(deriveSourcesUses({ sources: { equity: 100 }, uses: { purchase_price: 100 } }, parsed)))
    .toMatchObject({ 'sources.total': 100, 'uses.total': 100 });
});

// Format §4.6 income approach: 0.025 / 0.05 = 0.5; 0.5 / 0.5 − 1 = 0.
it('uses a positive purchase price below one and refuses missing capitalization inputs', () => {
  expect(values(deriveValuation({ purchase_price: 0.5, income_approach: { noi_used: 0.025, cap_rate_applied: 0.05 } })))
    .toHaveProperty('uw_value_vs_purchase_price_pct', 0);
  for (const income_approach of [{ cap_rate_applied: 0.05 }, { noi_used: 10 }, { noi_used: 10, cap_rate_applied: -0.05 }]) expect(deriveValuation({ income_approach }).fields).toEqual([]);
  expect(values(deriveValuation({ purchase_price: -1, income_approach: { noi_used: 10, cap_rate_applied: 0.05 } })))
    .not.toHaveProperty('uw_value_vs_purchase_price_pct');
});

it('zero-area income has a zero area share and fully leased area has zero vacancy', () => {
  const zero = deriveRentRoll({ tenants: [{ tenant_name: 'a', status: 'occupied', leased_sf: 0, annual_base_rent: 10 }] });
  expect(zero.tenant_concentration).toEqual([{ tenant_name: 'a', pct_of_nra: 0, pct_of_income: 1 }]);
  const leased = values(deriveRentRoll({ total_nra_sqft: 10, tenants: [{ status: 'occupied', leased_sf: 10, annual_base_rent: 20 }] }));
  expect(leased).toHaveProperty('vacant_sf', 0);
});

it('a rent-paying tenant without area contributes zero to concentration area', () => {
  const result = deriveRentRoll({ tenants: [
    { tenant_name: 'a', status: 'occupied', annual_base_rent: 10 },
    { tenant_name: 'b', status: 'occupied', leased_sf: 10, annual_base_rent: 10 },
  ] }); // total area 10, total rent 20; missing area is not one square foot.
  expect(result.tenant_concentration).toEqual([
    { tenant_name: 'a', pct_of_nra: 0, pct_of_income: 0.5 },
    { tenant_name: 'b', pct_of_nra: 1, pct_of_income: 0.5 },
  ]);
});

it('does not quote rent per area when one tenant has unknown occupancy', () => {
  const result = values(deriveRentRoll({ tenants: [
    { status: 'occupied', leased_sf: 10, annual_base_rent: 20 },
    { status: 'unknown', leased_sf: 10, annual_base_rent: 20 },
  ] }));
  expect(result).not.toHaveProperty('in_place_rent_per_sqft');
  expect(result).not.toHaveProperty('weighted_avg_rent_psf');
});
