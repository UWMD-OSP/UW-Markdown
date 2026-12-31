import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseUWFile } from '@uwmd/core';
import { toWorkbook } from './toWorkbook.js';
import { SUPPORTED_ASSET_CLASSES } from './layouts.js';

const source = (assetClass = 'multifamily') => `---
uw_version: "3.0"
deal_id: "uw_SYNTHETIC"
deal_name: "Synthetic"
asset_class: ${assetClass}
currency_code: USD
---
`;
const block = (section: string, content: unknown, variant = '') =>
  `\n\`\`\`json uw:section=${section} source=manual v=1${variant ? ` variant=${variant}` : ''}\n${JSON.stringify(content)}\n\`\`\`\n`;
// Captured from the unchanged exporter before the repair, with the clock fixed.
const originalBytes: Record<string, string> = {
  multifamily: 'f816102e10206c9218faf38d88eb6ad0d2c588d59219828c6300a90ca1f36a27',
  office: '16eac3c1b74e12692ae931f6a085d87ce3355a28260fe0aeede3a76e47a6316d',
  retail: '1238669331eea7500bf8c207b501a04b1f657c6e465591fa0c290c478b379abc',
  industrial: 'f0340dc85e3145216b417f0848c733001baf1ca4072c710617048163e4ee961e',
  self_storage: '79fbb596a4b3714b1ee9ad846c4abc99e422608577c6107ce7b1753bd36a15b0',
  hospitality: '502e6b1ffd39254f555dd891ebef8969e6f34d9b6f101b137ff02f5256aeb1c8',
  senior_housing: 'f29019c9d22b798cbda93f7af963add8d89dc767a95afc330cdcc026ac1ab906',
  student_housing: '516b557408bd5e05170291604b4dc1df3beb05365145a7c8b32c41c75c7cd374',
  land: 'bb3b2431b57e225637f847d32fea2a6a468b309c7ca4293801b7346a9fbacfdd',
  data_center: '48fff3e5de2719cb21bb5185f00b069c75ba9c085779c492358973651bafadad',
  manufactured_housing: '243dc8335a12616b17d5ea2b3aa802249052309666d46793019313c07bb7f6ee',
  mixed_use: 'ff92297b1dd3520d94bddd868036d4e6936c5997580bcb5e913c6ecdcad70812',
};
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('omitted workbook amounts', () => {
  it.each(SUPPORTED_ASSET_CLASSES)('limits %s warnings to nonzero omitted statement lines', async assetClass => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const parsed = parseUWFile(source(assetClass)
      + block('noi_model', { income: { effective_gross_income: 0, additional_income: 0 }, expenses: { total_operating_expenses: 0, additional_expense: -17.25 }, net_operating_income: 0 })
      + block('valuation', { additional_value: { amount: 123.45 } })
      + block('property', { additional_counts: [0, 9] }));
    await toWorkbook(parsed);
    const messages = warning.mock.calls.flat().join('\n');
    expect(warning.mock.calls).toHaveLength(1);
    expect(messages).toContain('noi_model.expenses.additional_expense = -17.25');
    for (const excluded of ['additional_income', 'additional_value', 'additional_counts', ' = 0']) expect(messages).not.toContain(excluded);
  });

  it.each(SUPPORTED_ASSET_CLASSES)('names an unknown %s line however it is stated, once per file', async assetClass => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lines = {
      income: { plain_income: 11, wrapped_income: { value: 12 }, nested_income: { first: 13, second: { value: 14 }, total: 27 } },
      expenses: { plain_expense: 21, wrapped_expense: { value: 22, per_unit: 2 }, payroll_detail: { salaries: 23, deeper: { bonus: 24 }, salaries_per_unit: 2 }, per_diem_labor: 25, cost_per_unit: 3 },
    };
    const content = assetClass === 'mixed_use'
      ? block('components', { retail: { effective_gross_income: 100, operating_expenses: 40, ...lines } })
      : block('noi_model', { ...lines, net_operating_income: 1 });
    await toWorkbook(parseUWFile(source(assetClass) + content));
    expect(warning.mock.calls).toHaveLength(1);
    const path = assetClass === 'mixed_use' ? 'components.retail' : 'noi_model';
    const [message] = warning.mock.calls[0] as [string];
    const named = [...message.slice(0, message.indexOf('. Stated')).matchAll(/([\w.]+) = (-?[\d.]+)/g)].map(m => `${m[1]}=${m[2]}`);
    expect(named).toEqual([
      'income.plain_income=11', 'income.wrapped_income=12', 'income.nested_income.first=13', 'income.nested_income.second=14',
      'expenses.plain_expense=21', 'expenses.wrapped_expense=22', 'expenses.payroll_detail.salaries=23', 'expenses.payroll_detail.deeper.bonus=24',
      'expenses.per_diem_labor=25',
    ].map(line => `${path}.${line}`));
  });

  it('warns about professional fees even when the known expense lines already foot', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await toWorkbook(parseUWFile(source() + block('noi_model', {
      income: { gross_potential_rent: { value: 100 }, effective_gross_income: 100 },
      expenses: { real_estate_taxes: { value: 40 }, professional_fees: 7, total_operating_expenses: 40 },
      net_operating_income: 60,
    })));
    expect(warning.mock.calls).toHaveLength(1);
    expect(warning.mock.calls[0][0]).toContain('noi_model.expenses.professional_fees = 7.');
    expect(warning.mock.calls.flat().join('\n')).not.toContain('real_estate_taxes');
  });

  it.each([
    ['unselected non-statement variants', source() + block('valuation', { _role: 'primary', purchase_price: 100 }, 'base') + block('valuation', { _role: 'component', purchase_price: 200 }, 'stress'), {}],
    ['extensions and dedicated collections', source() + block('x_synthetic', { amount: 3.5 }) + block('custom_calculations', { id: 'synthetic', formula: '1', value: 8.5 }) + block('custom_scenarios', { amount: 9.5 }) + block('pipeline_log', { amount: 10.5 }), {}],
    ['emitted inputs and metadata counters', source() + block('property', { total_units: 10, _meta: { section: 'property', lifecycle: { revision: 7 }, quality: { confidence: 'high' } } }) + block('valuation', { purchase_price: 100 }), {}],
    ['period columns', source() + block('dcf', { annual_cash_flows: [{ year: 1, noi: 0, additional_amount: 17.25 }] }) + block('custom_calculations', { id: 'synthetic', formula: 'dcf.annual_cash_flows@Y1.noi', round_to: 2 }), { calculations: ['synthetic'] }],
    ['different mixed-use totals', source('mixed_use') + block('components', { multifamily: { effective_gross_income: 100, operating_expenses: 40, net_operating_income: 61 } }) + block('noi_model', { net_operating_income: 62 }), {}],
    ['represented mixed-use totals', source('mixed_use') + block('components', { multifamily: { effective_gross_income: 100, operating_expenses: 40, net_operating_income: 60 } }) + block('noi_model', { net_operating_income: 60 }), {}],
  ] as const)('keeps %s quiet', async (_, text, options) => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await toWorkbook(parseUWFile(text), options);
    expect(warning).not.toHaveBeenCalled();
  });

  it('collects dropped lines across component statements in one warning', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await toWorkbook(parseUWFile(source('mixed_use') + block('components', {
      multifamily: { effective_gross_income: 100, operating_expenses: 40, income: { additional_income: 7 } },
      retail: { effective_gross_income: 90, operating_expenses: 30, expenses: { additional_expense: { value: 8 }, expense_ratio: 0.3, zero_expense: 0 } },
    })));
    expect(warning.mock.calls).toEqual([['Warning: Workbook omits stated statement lines: components.multifamily.income.additional_income = 7; components.retail.expenses.additional_expense = 8. Stated totals are retained where used; omitted lines remain included wherever those totals include them.']]);
  });

  it('names the lines of a component the mixed-use workbook does not present', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await toWorkbook(parseUWFile(source('mixed_use') + block('components', {
      multifamily: { effective_gross_income: 100, operating_expenses: 40, net_operating_income: 60 },
      land: { income: { ground_rent: 9 }, expenses: { taxes: { value: 2 } } },
    })));
    expect(warning.mock.calls).toHaveLength(1);
    expect(warning.mock.calls[0][0]).toContain(': components.land.income.ground_rent = 9; components.land.expenses.taxes = 2. ');
  });

  it.each(SUPPORTED_ASSET_CLASSES)('leaves %s without omitted amounts byte for byte unchanged', async assetClass => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wb = await toWorkbook(parseUWFile(source(assetClass)));
    const bytes = Buffer.from(await wb.xlsx.writeBuffer() as unknown as ArrayBuffer);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(originalBytes[assetClass]);
    expect(warning).not.toHaveBeenCalled();
  });
});
