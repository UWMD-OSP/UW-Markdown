import { describe, it, expect } from 'vitest';
import { deriveRentRoll, rentRollVariant } from './rentroll.js';

function field(d: ReturnType<typeof deriveRentRoll>, path: string): number | undefined {
  return d.fields.find((f) => f.path === path)?.value;
}

describe('rentRollVariant', () => {
  it('reads explicit rent_roll_type', () => {
    expect(rentRollVariant({ rent_roll_type: 'commercial' })).toBe('commercial');
    expect(rentRollVariant({ rent_roll_type: 'multifamily' })).toBe('multifamily');
  });
  it('infers commercial from a tenants array', () => {
    expect(rentRollVariant({ tenants: [] })).toBe('commercial');
  });
  it('defaults to multifamily', () => {
    expect(rentRollVariant({})).toBe('multifamily');
  });
});

describe('deriveRentRoll — multifamily from units[]', () => {
  const content = {
    rent_roll_type: 'multifamily',
    units: [
      { unit_type: '1BR', status: 'occupied', monthly_rent: 1000, market_rent: 1100, sqft: 700 },
      { unit_type: '1BR', status: 'occupied', monthly_rent: 1050, market_rent: 1100, sqft: 700 },
      { unit_type: '2BR', status: 'vacant', monthly_rent: null, market_rent: 1400, sqft: 950 },
      { unit_type: '2BR', status: 'occupied', monthly_rent: 1300, market_rent: 1400, sqft: 950 },
    ],
  };
  const d = deriveRentRoll(content);

  it('foots counts and occupancy', () => {
    expect(d.basis).toBe('units');
    expect(field(d, 'total_units')).toBe(4);
    expect(field(d, 'occupied_units')).toBe(3);
    expect(field(d, 'vacant_units')).toBe(1);
    expect(field(d, 'physical_occupancy_pct')).toBe(0.75);
  });

  it('sums GPR from market rent and in-place from paying units', () => {
    // GPR monthly = 1100+1100+1400+1400 = 5000
    expect(field(d, 'gross_potential_rent_monthly')).toBe(5000);
    expect(field(d, 'gross_potential_rent_annual')).toBe(60000);
    // In-place monthly = 1000+1050+0+1300 = 3350 (vacant pays nothing)
    expect(field(d, 'in_place_rent_monthly')).toBe(3350);
    expect(field(d, 'in_place_rent_annual')).toBe(40200);
    expect(field(d, 'loss_to_lease_monthly')).toBe(1650);
  });

  it('recomputes the unit-mix summary grouped by type', () => {
    expect(d.unit_mix_summary).toHaveLength(2);
    const oneBr = d.unit_mix_summary?.find((r) => r.unit_type === '1BR');
    expect(oneBr?.count).toBe(2);
    expect(oneBr?.avg_rent_inplace).toBe(1025);
    expect(oneBr?.occupancy_pct).toBe(1);
    const twoBr = d.unit_mix_summary?.find((r) => r.unit_type === '2BR');
    expect(twoBr?.count).toBe(2);
    expect(twoBr?.occupancy_pct).toBe(0.5);
  });
});

describe('deriveRentRoll — multifamily from unit_mix_summary[]', () => {
  const content = {
    rent_roll_type: 'multifamily',
    unit_mix_summary: [
      { unit_type: '1BR', count: 10, avg_rent_inplace: 1000, avg_rent_market: 1100, occupancy_pct: 0.9 },
      { unit_type: '2BR', count: 10, avg_rent_inplace: 1300, avg_rent_market: 1400, occupancy_pct: 1.0 },
    ],
  };
  const d = deriveRentRoll(content);

  it('falls back to footing the mix when there are no units', () => {
    expect(d.basis).toBe('unit_mix_summary');
    expect(field(d, 'total_units')).toBe(20);
    // GPR monthly = 10*1100 + 10*1400 = 25000
    expect(field(d, 'gross_potential_rent_monthly')).toBe(25000);
    // In-place monthly = 10*0.9*1000 + 10*1.0*1300 = 9000 + 13000 = 22000
    expect(field(d, 'in_place_rent_monthly')).toBe(22000);
    expect(field(d, 'physical_occupancy_pct')).toBe(0.95);
  });
});

describe('deriveRentRoll — commercial from tenants[]', () => {
  // Uses the worked-example naming (leased_sf / annual_base_rent).
  const content = {
    rent_roll_type: 'commercial',
    total_rentable_sf: 42500,
    occupied_sf: 0,
    vacant_sf: 0,
    occupancy_pct: 0,
    weighted_avg_rent_psf: 0,
    tenants: [
      { tenant_name: 'A', leased_sf: 9500, annual_base_rent: 209000, remaining_term_years: 1.3, status: 'occupied' },
      { tenant_name: 'B', leased_sf: 10000, annual_base_rent: 215000, remaining_term_years: 1.4, status: 'occupied' },
      { tenant_name: null, leased_sf: 0, vacant_sf: 11500, annual_base_rent: 0, status: 'vacant' },
    ],
  };
  const d = deriveRentRoll(content);

  it('foots leased/vacant SF and occupancy against total', () => {
    expect(d.basis).toBe('tenants');
    expect(field(d, 'occupied_sf')).toBe(19500);
    expect(field(d, 'vacant_sf')).toBe(23000); // 42500 - 19500
    expect(field(d, 'physical_occupancy_pct')).toBeCloseTo(0.4588, 4);
  });

  it('sums in-place rent and rent PSF over leased tenants only', () => {
    expect(field(d, 'in_place_rent_annual')).toBe(424000);
    expect(field(d, 'weighted_avg_rent_psf')).toBeCloseTo(21.74, 2); // 424000 / 19500
  });

  it('computes rent-weighted WALT', () => {
    // (1.3*209000 + 1.4*215000) / 424000
    expect(field(d, 'weighted_avg_lease_term_years')).toBeCloseTo(1.3508, 3);
  });

  it('writes totals back to the spec naming when the block uses it', () => {
    const spec = deriveRentRoll({
      rent_roll_type: 'commercial',
      total_nra_sqft: 20000,
      leased_sqft: 0,
      in_place_rent_per_sqft: 0,
      tenants: [{ tenant_name: 'A', nra_sqft: 10000, base_rent_annual: 200000, status: 'occupied' }],
    });
    expect(field(spec, 'leased_sqft')).toBe(10000);
    expect(field(spec, 'in_place_rent_per_sqft')).toBe(20);
  });

  it('ranks tenant concentration by income', () => {
    expect(d.tenant_concentration?.[0]?.tenant_name).toBe('B');
    expect(d.tenant_concentration).toHaveLength(2); // vacant suite excluded
  });
});

describe('deriveRentRoll — figures below the headline totals', () => {
  // Ten units: 5 occupied, 1 vacant, 2 on notice, 1 model, 1 down.
  const occupied = { unit_type: '1BR', status: 'occupied', monthly_rent: 900, market_rent: 1000, sqft: 700 };
  const units = deriveRentRoll({
    rent_roll_type: 'multifamily',
    units: [
      { ...occupied, concession_monthly_equiv: 100 },
      { ...occupied, concession_monthly_equiv: 50, is_month_to_month: true },
      { ...occupied, is_month_to_month: true },
      { ...occupied, is_month_to_month: false },
      occupied,
      { unit_type: '1BR', status: 'vacant', market_rent: 1000, sqft: 700 },
      { unit_type: '1BR', status: 'notice', monthly_rent: 900, market_rent: 1000, sqft: 700, is_month_to_month: true },
      { unit_type: '2BR', status: 'notice', monthly_rent: 1200, market_rent: 1500, sqft: 1000 },
      { unit_type: '2BR', status: 'model', market_rent: 1500, sqft: 1000 },
      { unit_type: '2BR', status: 'down', market_rent: 1700, sqft: 1300 },
    ],
  });

  it('takes concessions off in-place rent and states them per month and per year', () => {
    // In place: 5 × 900 + 900 + 1200 = 6600. Concessions: 100 + 50 = 150, × 12 = 1800.
    expect(field(units, 'in_place_rent_monthly')).toBe(6600);
    expect(field(units, 'concessions_monthly')).toBe(150);
    expect(field(units, 'concessions_annual')).toBe(1800);
    expect(field(units, 'net_effective_rent_monthly')).toBe(6450);
  });

  it('states loss to lease as a share of gross potential rent', () => {
    // Gross: 7 × 1000 + 2 × 1500 + 1700 = 11700. Loss: 11700 − 6600 = 5100. 51 / 117 = 0.43589…
    expect(field(units, 'gross_potential_rent_monthly')).toBe(11700);
    expect(field(units, 'loss_to_lease_pct')).toBe(0.4359);
  });

  it('counts units by status and month-to-month leases', () => {
    expect(['occupied_units', 'vacant_units', 'notice_units', 'model_units', 'down_units'].map((p) => field(units, p)))
      .toEqual([5, 1, 2, 1, 1]);
    expect(field(units, 'month_to_month_units')).toBe(3);
    expect(field(units, 'month_to_month_pct')).toBe(0.3); // 3 / 10
  });

  it('states share, average area and average market rent of each unit type', () => {
    // 2BR: 3 of 10; (1000 + 1000 + 1300) / 3 = 1100; (1500 + 1500 + 1700) / 3 = 1566.67
    expect(units.unit_mix_summary).toEqual([
      { unit_type: '1BR', count: 7, avg_sqft: 700, avg_rent_inplace: 900, avg_rent_market: 1000, occupancy_pct: 0.7143, pct_of_total: 0.7 },
      { unit_type: '2BR', count: 3, avg_sqft: 1100, avg_rent_inplace: 1200, avg_rent_market: 1567, occupancy_pct: 0, pct_of_total: 0.3 },
    ]);
  });

  const mixRow = { unit_type: '1BR', count: 10, avg_rent_inplace: 1000, avg_rent_market: 1100, occupancy_pct: 0.9 };

  it('states a year of rent and the loss to lease from a unit mix', () => {
    const d = deriveRentRoll({ rent_roll_type: 'multifamily', unit_mix_summary: [
      mixRow, { unit_type: '2BR', count: 10, avg_rent_inplace: 1300, avg_rent_market: 1400, occupancy_pct: 1 },
    ] });
    // Monthly 25000 gross and 22000 in place, × 12; 25000 − 22000 = 3000; 3 / 25 = 0.12
    expect(field(d, 'gross_potential_rent_annual')).toBe(300000);
    expect(field(d, 'in_place_rent_annual')).toBe(264000);
    expect(field(d, 'loss_to_lease_monthly')).toBe(3000);
    expect(field(d, 'loss_to_lease_pct')).toBe(0.12);
  });

  it('derives no in-place rent from a unit mix that states occupancy above one', () => {
    // 1.5 is not a fraction of the units; reading it as one would give 10 × 1.5 × 1000 = 15000.
    const d = deriveRentRoll({ rent_roll_type: 'multifamily', unit_mix_summary: [{ ...mixRow, occupancy_pct: 1.5 }] });
    expect(d.fields.map((f) => f.path)).toEqual(['total_units', 'gross_potential_rent_monthly', 'gross_potential_rent_annual']);
    expect(d.unavailable?.physical_occupancy_pct).toBe('unknown_mix_occupancy');
  });

  it('adds leased and vacant area when no total area is stated', () => {
    const d = deriveRentRoll({ rent_roll_type: 'commercial', tenants: [
      { tenant_name: 'A', leased_sf: 6000, annual_base_rent: 120000, status: 'occupied' },
      { tenant_name: 'B', leased_sf: 1500, annual_base_rent: 30000, status: 'occupied' },
      { tenant_name: null, leased_sf: 0, vacant_sf: 2500, annual_base_rent: 0, status: 'vacant' },
    ] });
    // 6000 + 1500 + 2500 = 10000; 7500 / 10000 = 0.75
    expect(field(d, 'total_rentable_sf')).toBe(10000);
    expect(field(d, 'vacant_sf')).toBe(2500);
    expect(field(d, 'physical_occupancy_pct')).toBe(0.75);
  });
});

describe('deriveRentRoll — empty', () => {
  it('returns basis "none" with no fields', () => {
    expect(deriveRentRoll({ rent_roll_type: 'multifamily' }).basis).toBe('none');
    expect(deriveRentRoll({ rent_roll_type: 'commercial', tenants: [] }).fields).toHaveLength(0);
  });
});

describe('regression: tenant concentration and income share one eligible population', () => {
  it.each(['vacant', 'VACANT'])('excludes a %s row retaining positive source rent', status => {
    const input = { rent_roll_type: 'commercial', total_rentable_sf: 2000, tenants: [
      { tenant_name: 'Live', leased_sf: 1000, annual_base_rent: 12000, status: 'occupied' },
      { tenant_name: 'Vacant', leased_sf: 1000, annual_base_rent: 24000, status },
    ] };
    const before = structuredClone(input);
    const derived = deriveRentRoll(input);
    expect(input).toEqual(before);
    expect(field(derived, 'in_place_rent_annual')).toBe(12000);
    expect(derived.tenant_concentration).toEqual([
      { tenant_name: 'Live', pct_of_nra: 0.5, pct_of_income: 1 },
    ]);
  });

  it('retains unequal positive occupied income shares and leaves source rows untouched', () => {
    const input = { rent_roll_type: 'commercial', total_rentable_sf: 4000, tenants: [
      { tenant_name: 'A', leased_sf: 1000, annual_base_rent: 12000 },
      { tenant_name: 'B', leased_sf: 3000, annual_base_rent: 36000 },
    ] };
    const before = structuredClone(input);
    const derived = deriveRentRoll(input);
    expect(input).toEqual(before);
    expect(field(derived, 'in_place_rent_annual')).toBe(48000);
    expect(derived.tenant_concentration).toEqual([
      { tenant_name: 'B', pct_of_nra: 0.75, pct_of_income: 0.75 },
      { tenant_name: 'A', pct_of_nra: 0.25, pct_of_income: 0.25 },
    ]);
  });
});
