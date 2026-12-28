import ExcelJS from 'exceljs';
import { getSection, parseUWFile } from '@uwmd/core';
import { describe, expect, it } from 'vitest';
import { fromWorkbook } from './fromWorkbook.js';
import { toWorkbook } from './toWorkbook.js';

function office(additionalIncome: boolean, members: { expense_reimbursements?: number | null; other_income?: number | null } = { expense_reimbursements: 187500, other_income: 12000 }) {
  const additions = additionalIncome ? members : {};
  const egi = 935000 - 252450 + Object.values(additions).reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return parseUWFile(`---
uw_version: "3.0"
currency_code: USD
asset_class: office
---
\`\`\`json uw:section=noi_model source=manual
${JSON.stringify({
    income: {
      gross_potential_rent: { value: 935000 },
      vacancy_loss: 252450,
      ...additions,
      effective_gross_income: egi,
    },
    expenses: { property_taxes: 100000, total_operating_expenses: 100000 },
    net_operating_income: egi - 100000,
  })}
\`\`\`
`);
}

// Execute the persisted statement's SUM and subtraction formulas against its
// actual cells, including after an edit. No cached formula result is trusted.
function amount(sheet: ExcelJS.Worksheet, address: string): number {
  const cell = sheet.getCell(address);
  if (typeof cell.value === 'number') return cell.value;
  if (cell.value === null) return 0;
  const sum = cell.formula?.match(/^SUM\(B(\d+):B(\d+)\)$/);
  if (sum) {
    let result = 0;
    for (let row = Number(sum[1]); row <= Number(sum[2]); row++) result += amount(sheet, `B${row}`);
    return result;
  }
  const difference = cell.formula?.match(/^(B\d+)-(B\d+)$/);
  if (difference) return amount(sheet, difference[1]!) - amount(sheet, difference[2]!);
  throw new Error(`Unexpected statement cell ${address}`);
}

describe('office operating income', () => {
  it.each([
    { expense_reimbursements: 187500 },
    { other_income: 12000 },
    { expense_reimbursements: 0 },
    { other_income: null },
  ])('round-trips independently stated optional members: %j', async members => {
    const generated = await toWorkbook(office(true, members));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await generated.xlsx.writeBuffer());
    expect(fromWorkbook(wb).sections.noi_model!.income).toEqual({
      gross_potential_rent: { value: 935000 }, vacancy_loss: 252450, ...members,
    });
    const statement = wb.getWorksheet('Operating Statement')!;
    statement.getCell('A4').value = 'Changed label';
    expect(() => fromWorkbook(wb)).toThrow(expect.objectContaining({ code: 'WORKBOOK-IMPORT-SUBTOTAL' }));
  });
  it('refuses an office whose stated EGI excludes its additional income', async () => {
    const parsed = office(true);
    const { content } = getSection(parsed, 'noi_model')!;
    (content.income as Record<string, unknown>).effective_gross_income = 682550;
    content.net_operating_income = 582550;
    await expect(toWorkbook(parsed)).rejects.toMatchObject({
      code: 'EXCEL-EMIT-PATH',
      message: expect.stringContaining('as 882050, but the selected source states 682550'),
    });
  });
  it.each([true, false])('foots and round-trips stated lines; additional income=%s', async additionalIncome => {
    const parsed = office(additionalIncome);
    const generated = await toWorkbook(parsed);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await generated.xlsx.writeBuffer());
    const sheet = wb.getWorksheet('Operating Statement')!;
    const rows = new Map<string, number>();
    sheet.eachRow((row, index) => rows.set(String(row.getCell(1).value), index));
    if (!additionalIncome) {
      expect(rows.has('Expense Reimbursements')).toBe(false);
      expect(rows.has('Other Income')).toBe(false);
      expect(sheet.getCell('B4').formula).toBe('SUM(B2:B3)');
      expect(sheet.getCell('B13').formula).toBe('SUM(B7:B12)');
      expect(sheet.getCell('B15').formula).toBe('B4-B13');
    }
    for (const [label, expected] of [
      ['Effective Gross Income', additionalIncome ? 882050 : 682550],
      ['Total Operating Expenses', 100000],
      ['Net Operating Income', additionalIncome ? 782050 : 582550],
    ] as const) {
      const address = `B${rows.get(label)}`;
      expect(sheet.getCell(address).formula, label).toBeTruthy();
      expect(amount(sheet, address), label).toBe(expected);
    }
    const imported = fromWorkbook(wb).sections.noi_model!;
    expect(imported.income).toMatchObject({
      gross_potential_rent: { value: 935000 }, vacancy_loss: 252450,
      ...(additionalIncome ? { expense_reimbursements: 187500, other_income: 12000 } : {}),
    });
    // Live totals are intentionally absent from editable import fragments.
    expect(imported).not.toHaveProperty('income.effective_gross_income');
    if (additionalIncome) {
      sheet.getCell(`B${rows.get('Other Income')}`).value = 13000;
      expect(amount(sheet, `B${rows.get('Effective Gross Income')}`)).toBe(883050);
      expect(amount(sheet, `B${rows.get('Net Operating Income')}`)).toBe(783050);
      expect(fromWorkbook(wb).sections.noi_model).toHaveProperty('income.other_income', 13000);
    }
  });
});
