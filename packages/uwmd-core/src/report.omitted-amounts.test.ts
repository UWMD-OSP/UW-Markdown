import { afterEach, expect, it, vi } from 'vitest';
import { parseUWFile } from '@uwmd/verify';
import { renderReportHtml } from './report.js';
afterEach(() => vi.restoreAllMocks());
it('emits one note for nonzero omitted statement lines, excluding alternate views and wrapper detail', () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const parsed = parseUWFile([
    '---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\nasset_class: multifamily\n---',
    '```json uw:section=noi_model source=manual v=1',
    JSON.stringify({ income: { gross_potential_rent: 100, additional_income: 0 }, expenses: { professional_fees: { value: 17.25, additional_amount: -4.5 }, additional_expense: 9, another_expense: -3, operating_ex_reserves: 40, expense_per_unit: 4, total_operating_expenses: 40 } }),
    '```',
  ].join('\n'));
  const { html } = renderReportHtml(parsed);
  const note = 'Report omits stated statement lines: noi_model.expenses.additional_expense = 9; noi_model.expenses.another_expense = -3. Stated totals are retained; omitted lines remain included wherever those totals include them.';
  expect(warning.mock.calls).toEqual([[`Warning: ${note}`]]);
  expect(html).toContain(`<p class="rpt-note">${note}</p>`);
  expect(html.split(note)).toHaveLength(2);
});

it('distinguishes a literal dotted key from a rendered nested value', () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const parsed = parseUWFile([
    '---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\nasset_class: multifamily\n---',
    '```json uw:section=noi_model source=manual v=1',
    JSON.stringify({ expenses: { professional_fees: { value: 17.25 }, 'professional_fees.value': 9 } }), '```',
  ].join('\n'));
  const { html } = renderReportHtml(parsed);
  expect(warning.mock.calls.flat().join('\n')).toContain('noi_model.expenses["professional_fees.value"] = 9');
  expect(html).toContain('professional_fees.value');
  expect(warning.mock.calls.flat().join('\n')).not.toContain(' = 17.25');
});
