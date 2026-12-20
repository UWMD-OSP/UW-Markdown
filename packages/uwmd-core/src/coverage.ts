import { getSection, resolvePointer, type ParsedUWFile, type SupportedLocale } from '@uwmd/verify';
import { formatPercent, formatRatio } from './format.js';

export const coverageFields = [
  { id: 'dscr_noi', name: 'DSCR', basis: 'NOI', selector: 'dscr_debt_service', convention: 'dscr_debt_service' },
  { id: 'dscr_ncf', name: 'DSCR', basis: 'NCF', selector: 'dscr_debt_service', convention: 'dscr_debt_service' },
  { id: 'debt_yield_noi', name: 'Debt Yield', basis: 'NOI', selector: 'balance', convention: 'debt_yield_balance' },
  { id: 'debt_yield_ncf', name: 'Debt Yield', basis: 'NCF', selector: 'balance', convention: 'debt_yield_balance' },
] as const;

type Field = typeof coverageFields[number];
type Row = [string, string];

function selectorLabel(field: Field, selector: unknown): string {
  const choices = field.selector === 'balance' ? ['loan-at-close', 'balance-at-period'] : ['actual', 'amortizing-constant'];
  return typeof selector === 'string' && choices.includes(selector) ? selector : 'selector unavailable';
}

/** Quick and indexed statements have different sibling selector locations. */
export function coverageSelector(doc: ParsedUWFile, id: string, path: string): string | undefined {
  const field = coverageFields.find(item => item.id === id);
  if (!field) return undefined;
  const sibling = path === `/frontmatter/quick_metrics/${id}` ? `${path}_${field.selector}`
    : path.endsWith('/value') ? path.slice(0, -5) + field.selector : undefined;
  let value: unknown;
  if (sibling) {
    try { value = resolvePointer(doc, sibling); }
    catch { /* Requested checks can refer to absent entries. */ }
  }
  return selectorLabel(field, value);
}

function row(field: Field, value: unknown, selector: unknown, locale?: SupportedLocale, prefix = ''): Row {
  return [`${prefix}${field.name} (${field.basis}, ${selectorLabel(field, selector)})`, field.selector === 'balance'
    ? formatPercent(value, { locale, decimals: 6 }) : formatRatio(value, { locale, decimals: 4 })];
}

export function quickCoverage(metrics: Record<string, unknown>, locale?: SupportedLocale): Row[] {
  return coverageFields.filter(({ id }) => metrics[id] != null)
    .map(field => row(field, metrics[field.id], metrics[`${field.id}_${field.selector}`], locale));
}

export function debtCoverage(doc: ParsedUWFile, locale?: SupportedLocale): Row[] {
  const block = getSection(doc, 'debt_structure');
  if (block) return loanCoverage(block.content, locale);
  const rows: Row[] = [];
  for (const [variant, entry] of Object.entries(doc.sections.debt_structure ?? {})) {
    for (const [label, value] of loanCoverage(entry.content, locale)) {
      rows.push([`${variant} · ${label}`, value]);
    }
  }
  return rows;
}

function loanCoverage(debt: Record<string, unknown>, locale?: SupportedLocale): Row[] {
  const rows: Row[] = [];
  function append(group: unknown, prefix: string, shock = false) {
    if (!group || typeof group !== 'object') return;
    for (const field of coverageFields) {
      if (shock && field.selector === 'balance') continue;
      const entries = (group as Record<string, unknown>)[field.id];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (entry?.value != null) rows.push(row(field, entry.value, entry[field.selector], locale, prefix));
      }
    }
  }
  const sizing = debt?.sizing_metrics as Record<string, unknown> | undefined;
  append(sizing, 'Underwritten ');
  append(sizing?.inplace, 'In-place ');
  const stress = debt?.stress_dscr as Record<string, unknown> | undefined;
  for (const bps of [100, 200, 300]) append(stress?.[`plus_${bps}bps`], `+${bps} bps `, true);
  return rows;
}
