import { describe, it, expect } from 'vitest';
import { deriveOperatingStatement } from './opstatement.js';

function field(d: ReturnType<typeof deriveOperatingStatement>, path: string): number | undefined {
  return d.fields.find((f) => f.path === path)?.value;
}

// Corrected Parkview detail under this helper's default below-NOI reserve
// convention: the example itself elects above-NOI reserves, so this test
// deliberately retains and diagnoses the different authored total.
const parkview = {
  income: {
    gross_potential_rent: 655200,
    less_vacancy_credit_loss: 32760,
    less_concessions: 0,
    less_loss_to_lease: 0,
    other_income: {
      laundry: 12000,
      pet_fees: 3600,
      late_fees: 2400,
      other: 0,
      total: 18000,
    },
    effective_gross_income: 640440,
  },
  expenses: {
    real_estate_taxes: 36600,
    insurance: 24500,
    management_fees: 64044,
    management_fee_pct_egi: 0.1,
    payroll_benefits: 26400,
    utilities: { electric: 8400, gas: 4800, water_sewer: 7200, trash: 1200, total: 21600 },
    repairs_maintenance: 21600,
    contract_services: 8400,
    marketing_advertising: 0,
    administrative: 6000,
    professional_fees: 4800,
    capital_expenditures_actual: 0,
    replacement_reserves: 14400,
    other_expenses: 0,
    total_operating_expenses: 228344,
  },
  net_operating_income: 412096,
};

describe('deriveOperatingStatement', () => {
  const d = deriveOperatingStatement(parkview);

  it('foots other-income sub-total from the breakdown', () => {
    expect(field(d, 'income.other_income.total')).toBe(18000);
  });

  it('foots EGI = GPR − vacancy − concessions − LTL + other income', () => {
    expect(field(d, 'income.effective_gross_income')).toBe(640440);
  });

  it('derives vacancy %', () => {
    expect(field(d, 'income.vacancy_pct')).toBeCloseTo(0.05, 4); // 32760 / 655200
  });

  it('foots utilities sub-total from the breakdown', () => {
    expect(field(d, 'expenses.utilities.total')).toBe(21600);
  });

  it('retains authored OpEx and reports its complete-detail disagreement', () => {
    // 36600+24500+64044+26400+21600(util)+21600+8400+0+6000+4800+0 = 213944
    // (replacement_reserves 14400 and capex 0 are below the line)
    expect(field(d, 'expenses.total_operating_expenses')).toBe(228344);
    expect(d.diagnostics).toContainEqual({ path: 'expenses.total_operating_expenses', reason: 'aggregate_mismatch', stated: 228344, computed: 213944 });
  });

  it('foots NOI and the ratios', () => {
    expect(field(d, 'net_operating_income')).toBe(412096); // Retained authored total: 640440 − 228344
    expect(field(d, 'expense_ratio')).toBeCloseTo(0.3565, 4);
    expect(field(d, 'noi_margin')).toBeCloseTo(0.6435, 4);
  });
});

describe('deriveOperatingStatement — computed from complete detail', () => {
  it('takes vacancy, concessions and loss to lease off gross rent and adds other income', () => {
    const d = deriveOperatingStatement({
      income: {
        gross_potential_rent: 600000,
        less_vacancy_credit_loss: 30000,
        less_concessions: 12000,
        less_loss_to_lease: 8000,
        // 1000 + 2000 + … + 11000 = 66000
        other_income: {
          laundry: 1000, parking: 2000, pet_fees: 3000, late_fees: 4000, storage: 5000, utility_reimbursements: 6000,
          cable_internet: 7000, vending: 8000, lease_termination_fees: 9000, insurance_proceeds: 10000, other: 11000,
        },
      },
      expenses: { total_operating_expenses: 192000 },
    });
    expect(field(d, 'income.other_income.total')).toBe(66000);
    // 600000 − 30000 − 12000 − 8000 = 550000; + 66000 = 616000
    expect(field(d, 'income.effective_gross_income')).toBe(616000);
    // 616000 − 192000 = 424000; 192 / 616 = 0.31168…; 424 / 616 = 0.68831…
    expect(field(d, 'net_operating_income')).toBe(424000);
    expect(field(d, 'expense_ratio')).toBe(0.3117);
    expect(field(d, 'noi_margin')).toBe(0.6883);
  });
});

describe('deriveOperatingStatement — partial / empty', () => {
  it('handles a bare block without crashing', () => {
    const d = deriveOperatingStatement({});
    // Missing income/expense detail supplies no computed subtotal.
    expect(field(d, 'income.effective_gross_income')).toBeUndefined();
    expect(field(d, 'net_operating_income')).toBeUndefined();
    expect(field(d, 'income.other_income.total')).toBeUndefined();
  });

  it('ignores the management-fee ratio when summing OpEx', () => {
    const d = deriveOperatingStatement({
      income: { gross_potential_rent: 100000, effective_gross_income: 0 },
      expenses: { management_fees: 10000, management_fee_pct_egi: 0.1 },
    });
    expect(field(d, 'expenses.total_operating_expenses')).toBeUndefined();
  });
});

describe('aggregate-only statement source preservation', () => {
  it('preserves aggregate-only source values without mutating the input', () => {
    const input = { income: { gross_potential_rent: 120000, other_income: { total: 12000 } },
      expenses: { utilities: { total: 6000 }, total_operating_expenses: 30000 }, net_operating_income: 102000 };
    const before = structuredClone(input);
    const derived = deriveOperatingStatement(input);
    expect(input).toEqual(before);
    expect(field(derived, 'income.other_income.total')).toBe(12000);
    expect(field(derived, 'expenses.utilities.total')).toBe(6000);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(30000);
    expect(field(derived, 'net_operating_income')).toBe(102000);
  });

  it('preserves exact fractional authored aggregates instead of reporting-rounding them into new source values', () => {
    const derived = deriveOperatingStatement({ income: { gross_potential_rent: 100, other_income: { total: 12.34 } },
      expenses: { utilities: { total: 6.78 }, total_operating_expenses: 30.12 } });
    expect(field(derived, 'income.other_income.total')).toBe(12.34);
    expect(field(derived, 'expenses.utilities.total')).toBe(6.78);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(30.12);
  });
});

describe('authored statement aggregates remain authoritative during partial edits', () => {
  it('retains explicit aggregate-only EGI, expenses and NOI when a first expense line is added', () => {
    const input = { income: { effective_gross_income: 132000 },
      expenses: { total_operating_expenses: 30000, insurance: 6000 }, net_operating_income: 102000 };
    const derived = deriveOperatingStatement(input);
    expect(field(derived, 'income.effective_gross_income')).toBe(132000);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(30000);
    expect(field(derived, 'net_operating_income')).toBe(102000);
    expect(derived.diagnostics).toContainEqual({ path: 'expenses.total_operating_expenses', reason: 'incomplete_detail', stated: 30000, computed: null });
  });
});

describe('regression: negative half-dollar operating loss', () => {
  it('reports the independently known -101 whole-dollar NOI for a -100.5 loss', () => {
    const derived = deriveOperatingStatement({ income: { effective_gross_income: 0 }, expenses: { real_estate_taxes: 0, insurance: 100.5, management_fees: 0, payroll_benefits: 0, repairs_maintenance: 0, contract_services: 0, marketing_advertising: 0, administrative: 0, professional_fees: 0, other_expenses: 0, utilities: { electric: 0, gas: 0, water_sewer: 0, trash: 0 } } });
    expect(field(derived, 'income.effective_gross_income')).toBe(0);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(101);
    expect(field(derived, 'net_operating_income')).toBe(-101);
  });
});
describe('aggregate-only statement source preservation', () => {
  it('preserves aggregate-only source values without mutating the input', () => {
    const input = { income: { gross_potential_rent: 120000, other_income: { total: 12000 } },
      expenses: { utilities: { total: 6000 }, total_operating_expenses: 30000 }, net_operating_income: 102000 };
    const before = structuredClone(input);
    const derived = deriveOperatingStatement(input);
    expect(input).toEqual(before);
    expect(field(derived, 'income.other_income.total')).toBe(12000);
    expect(field(derived, 'expenses.utilities.total')).toBe(6000);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(30000);
    expect(field(derived, 'net_operating_income')).toBe(102000);
  });

  it('preserves exact fractional authored aggregates instead of reporting-rounding them into new source values', () => {
    const derived = deriveOperatingStatement({ income: { gross_potential_rent: 100, other_income: { total: 12.34 } },
      expenses: { utilities: { total: 6.78 }, total_operating_expenses: 30.12 } });
    expect(field(derived, 'income.other_income.total')).toBe(12.34);
    expect(field(derived, 'expenses.utilities.total')).toBe(6.78);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(30.12);
  });
});

describe('authored statement aggregates remain authoritative during partial edits', () => {
  it('retains explicit aggregate-only EGI, expenses and NOI when a first expense line is added', () => {
    const input = { income: { effective_gross_income: 132000 },
      expenses: { total_operating_expenses: 30000, insurance: 6000 }, net_operating_income: 102000 };
    const derived = deriveOperatingStatement(input);
    expect(field(derived, 'income.effective_gross_income')).toBe(132000);
    expect(field(derived, 'expenses.total_operating_expenses')).toBe(30000);
    expect(field(derived, 'net_operating_income')).toBe(102000);
    expect(derived.diagnostics).toContainEqual({ path: 'expenses.total_operating_expenses', reason: 'incomplete_detail', stated: 30000, computed: null });
  });
});
