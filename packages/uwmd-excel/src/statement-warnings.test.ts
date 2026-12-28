import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseUWFile, loadUWSourceFile, render, renderReportHtml } from '@uwmd/core';
import { toWorkbook } from './toWorkbook.js';

afterEach(() => vi.restoreAllMocks());
it('emits one warning for nonzero dropped statement lines only', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const parsed = parseUWFile(['---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\nasset_class: multifamily\ncurrency_code: USD\nquick_metrics:\n  additional: 42\n---',
    '```json uw:section=noi_model', JSON.stringify({
      income: { additional_income: 3, zero_income: 0, effective_gross_income: 100 },
      expenses: { additional_expense: { value: -7, per_unit: 2 }, zero_expense: 0, operating_ex_reserves: 40, expense_ratio: 0.4, per_unit: 4, subtotal_expenses: 40, total_operating_expenses: 40 },
      net_operating_income: 60, noi_per_unit: 6,
    }), '```', '',
  ].join('\n'));
  await toWorkbook(parsed);
  expect(warning.mock.calls).toEqual([['Warning: Workbook omits stated statement lines: noi_model.income.additional_income = 3; noi_model.expenses.additional_expense = -7. Stated totals are retained where used; omitted lines remain included wherever those totals include them.']]);
});

// Exact omitted line lists, reviewed against the report's printed rows.
const reportLines: Record<string, string> = {
  "Cactus-Crossing-Retail-Mesa-AZ.uwx.md": "noi_model.income.base_rent = 1619900; noi_model.income.expense_reimbursements = 430000; noi_model.income.percentage_rent = 34000; noi_model.expenses.property_taxes = 268000; noi_model.expenses.cam = 205000; noi_model.expenses.management_fee = 61590; noi_model.expenses.general_admin = 43410",
  "Desert-Palms-MHC-Apache-Junction-AZ.uwx.md": "noi_model.income.pad_rent = 1188000; noi_model.income.poh_home_rent = 180000; noi_model.expenses.payroll = 180000; noi_model.expenses.property_taxes = 140000; noi_model.expenses.management_fee = 70000; noi_model.expenses.general_admin = 50000",
  "Ironwood-Logistics-Industrial-Tolleson-AZ.uwx.md": "noi_model.income.base_rent = 2109450; noi_model.income.expense_reimbursements = 295000; noi_model.expenses.property_taxes = 210000; noi_model.expenses.cam = 165000; noi_model.expenses.management_fee = 70500; noi_model.expenses.general_admin = 13500",
  "Mesa-Gateway-Data-Center-Mesa-AZ.uwx.md": "noi_model.income.base_rent = 18000000; noi_model.income.expense_reimbursements = 8760000; noi_model.expenses.property_taxes = 2400000; noi_model.expenses.cam = 2023480; noi_model.expenses.management_fee = 830520; noi_model.expenses.general_admin = 300000",
  "Mill-Ave-Commons-Student-Tempe-AZ.uwx.md": "noi_model.income.utility_reimbursements = 288000; noi_model.income.parking_income = 96000; noi_model.income.admin_application_fees = 54000; noi_model.expenses.payroll = 620000; noi_model.expenses.property_taxes = 585000; noi_model.expenses.turnover_make_ready = 268000; noi_model.expenses.marketing_leasing = 196000; noi_model.expenses.management_fee = 264144; noi_model.expenses.general_admin = 142000; noi_model.expenses.security = 88000; noi_model.expenses.replacement_reserve = 90000",
  "Ocotillo-Senior-Living-Chandler-AZ.uwx.md": "noi_model.income.gross_potential_revenue = 8352000; noi_model.income.vacancy_loss = 974400; noi_model.income.care_revenue = 1908000; noi_model.income.community_fees = 212000; noi_model.expenses.salaries_wages = 3180000; noi_model.expenses.employee_benefits = 668000; noi_model.expenses.contract_labor = 142000; noi_model.expenses.dietary_food = 720000; noi_model.expenses.housekeeping_laundry = 218000; noi_model.expenses.activities_transportation = 165000; noi_model.expenses.marketing = 195000; noi_model.expenses.management_fee = 482280; noi_model.expenses.property_taxes = 410000; noi_model.expenses.general_admin = 205000; noi_model.expenses.replacement_reserve = 60000",
  "Riverside-Office-Phoenix-AZ.uwx.md": "noi_model.income.vacancy_loss = 252450; noi_model.expenses.property_taxes = 142000; noi_model.expenses.management_fee = 36000; noi_model.expenses.general_admin = 18000",
  "Saguaro-Select-Hotel-Tempe-AZ.uwx.md": "noi_model.income.rooms_revenue = 6080000; noi_model.income.food_beverage_revenue = 620000; noi_model.income.other_operated_departments = 145000; noi_model.income.miscellaneous_income = 55000; noi_model.expenses.rooms_department = 1520000; noi_model.expenses.food_beverage_department = 496000; noi_model.expenses.other_departmental = 87000; noi_model.expenses.administrative_general = 462000; noi_model.expenses.sales_marketing = 428000; noi_model.expenses.franchise_fees = 486400; noi_model.expenses.property_operations_maintenance = 276000; noi_model.expenses.management_fee = 207000; noi_model.expenses.property_taxes = 310000; noi_model.expenses.ffe_reserve = 276000",
  "Sonoran-Self-Storage-Peoria-AZ.uwx.md": "noi_model.income.economic_vacancy_loss = 162000; noi_model.income.admin_fees = 45000; noi_model.income.tenant_insurance_income = 72000; noi_model.expenses.payroll = 105000; noi_model.expenses.property_taxes = 92000; noi_model.expenses.marketing = 18000; noi_model.expenses.management_fee = 52000; noi_model.expenses.general_admin = 30000",
  "Sundance-Ranch-Land-Buckeye-AZ.uwx.md": "noi_model.income.grazing_lease = 18000; noi_model.expenses.property_taxes = 148000; noi_model.expenses.cfd_assessments = 96000; noi_model.expenses.site_maintenance_security = 34000",
};
const root = fileURLToPath(new URL('../../../examples', import.meta.url));
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : [relative(root, join(dir, entry.name))]).sort();
const inventory = files(root);
it('pins the complete example inventory count', () => {
  expect(inventory).toHaveLength(87);
  expect(inventory).toEqual(expect.arrayContaining(Object.keys(reportLines)));
  expect(inventory.filter(name => /\.uwx?\.md$/.test(name))).toHaveLength(40);
});
describe('exact example warnings', () => {
  it.each(inventory)('%s', async name => {
    const file = join(root, name);
    if (!file.endsWith('.uwx.md') && !file.endsWith('.uw.md')) return; // Supporting assets are not record inputs.
    if (file.endsWith('.view.uw.md')) {
      await expect(loadUWSourceFile(file)).rejects.toMatchObject({ code: 'LITE_COMPILE_DOCUMENT_PROFILE_UNSUPPORTED' });
      return;
    }
    const { parsed } = await loadUWSourceFile(file);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (!parsed.frontmatter.asset_class) await expect(toWorkbook(parsed)).rejects.toMatchObject({ name: 'UnsupportedAssetClassError' });
    else await toWorkbook(parsed);
    expect(warning.mock.calls).toEqual([]);
    const { html } = renderReportHtml(parsed);
    const note = reportLines[name] ? `Report omits stated statement lines: ${reportLines[name]}. Stated totals are retained; omitted lines remain included wherever those totals include them.` : '';
    expect(warning.mock.calls).toEqual(note ? [[`Warning: ${note}`]] : []);
    expect(html.split('Report omits stated statement lines:')).toHaveLength(note ? 2 : 1);
    if (note) expect(html).toContain(`<p class="rpt-note">${note}</p>`);
    warning.mockClear();
    render(parsed, { format: 'csv' });
    expect(warning.mock.calls).toEqual([]);
  });
});
