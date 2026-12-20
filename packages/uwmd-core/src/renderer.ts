import { coverageFields, debtCoverage, quickCoverage } from './coverage.js';
import { mapExtensionEntry } from '@uwmd/verify';
import { hasBlockShape } from './block-kind.js';
// .uw.md renderer — converts a ParsedUWFile to output formats
// Formats: json | csv | chat | summary
// PDF and DOCX require dedicated external rendering pipelines.
// Guide: docs/starter/cli.md §6.4 (non-normative starter CLI reference, RFC 0112)

import {
  type ParsedUWFile,
  type UWBlock,
  type ValidationResult,
  getSection,
  getSectionVariant,
  deepGet,
  validateUWFile,
  resolveDealSize,
  isSupportedLocale,
  isCurrencyCode,
  type SupportedLocale,
} from '@uwmd/verify';
import { REFERENCE_IMPLEMENTATION_MANIFEST } from './reference-implementation.js';
import { resolveRenderMetrics } from './render-metrics.js';
import { BUILTIN_FORMAT_RULES, formatNumberWithRules } from './format-rules.js';
import {
  formatCurrency,
  formatPercent,
  formatRatio,
  formatValue,
  formatPercentCsv,
  formatNumberCsv,
} from './format.js';

export type RenderFormat = 'json' | 'csv' | 'chat' | 'summary' | 'pdf' | 'docx';
export type RenderTier = 'screener' | 'analyst';

export interface RenderOptions {
  format: RenderFormat;
  tier?: RenderTier;
  includeSuperseded?: boolean;  // json only
  maxTokens?: number;           // chat only (approximate, default 12000)
}

export interface RenderResult {
  format: RenderFormat;
  content: string;
  estimatedTokens?: number;     // chat/summary formats
  truncated?: boolean;
}

export class UnsupportedRenderFormatError extends Error {
  readonly code = 'UNSUPPORTED_RENDER_FORMAT';
  readonly format: string;

  constructor(format: string) {
    const guidance = format === 'pdf'
      ? 'Use @uwmd/report to generate PDF output.'
      : format === 'docx'
        ? 'DOCX output is not implemented; use summary, HTML, or PDF output instead.'
        : 'Supported formats: json, csv, chat, summary.';
    super(`The core renderer does not support '${format}' output. ${guidance}`);
    this.name = 'UnsupportedRenderFormatError';
    this.format = format;
  }
}

/**
 * RFC 0001: a display render of a file whose declared `locale` this
 * implementation does not support MUST be refused, never silently produced
 * in a different locale (LOC-01 is the validator's side of the same rule).
 */
export class UnsupportedLocaleError extends Error {
  readonly code = 'LOC-01';
  readonly locale: string;

  constructor(locale: string) {
    super(`This implementation does not support display locale '${locale}' (supported: ${(REFERENCE_IMPLEMENTATION_MANIFEST.supported_locales ?? ['en-US']).join(', ')}). Content is canonical and locale-free; parsing, validation, and calc are unaffected.`);
    this.name = 'UnsupportedLocaleError';
    this.locale = locale;
  }
}

export class InvalidCurrencyCodeError extends Error {
  readonly code = 'CUR-01';
  readonly currencyCode: string;

  constructor(currencyCode: string) {
    super(`This document declares malformed currency identity '${currencyCode}'. Use three uppercase ASCII letters or omit currency_code; identity is never inferred from locale or a symbol.`);
    this.name = 'InvalidCurrencyCodeError';
    this.currencyCode = currencyCode;
  }
}

/** The file's display locale: absent = en-US; unregistered = refusal. */
function resolveRenderLocale(fm: ParsedUWFile['frontmatter']): SupportedLocale {
  const declared = fm.locale;
  if (declared == null) return 'en-US';
  if (!isSupportedLocale(declared)) throw new UnsupportedLocaleError(String(declared));
  return declared;
}

function resolveRenderCurrencyCode(fm: ParsedUWFile['frontmatter']): string | undefined {
  const declared = fm.currency_code;
  if (declared == null) return undefined;
  if (!isCurrencyCode(declared)) throw new InvalidCurrencyCodeError(String(declared));
  return declared;
}

/** Locale-aware thousands grouping for inline integer figures. */
function groupInt(n: number, locale: SupportedLocale): string {
  if (locale === 'en-US') return n.toLocaleString('en-US');
  return formatNumberWithRules(n, BUILTIN_FORMAT_RULES[locale]);
}

// ─── Router ───────────────────────────────────────────────────────────────────

export function render(parsed: ParsedUWFile, opts: RenderOptions): RenderResult {
  switch (opts.format) {
    case 'json':    return renderJson(parsed, opts);
    case 'csv':     return renderCsv(parsed);
    case 'chat':    return renderChat(parsed, opts);
    case 'summary': return renderSummary(parsed);
    case 'pdf':
    case 'docx':
      throw new UnsupportedRenderFormatError(opts.format);
    default:
      // A typed refusal, so the CLI prints it without a stack (#494).
      throw new UnsupportedRenderFormatError(String(opts.format));
  }
}

// ─── JSON — full extracted data, no prose ────────────────────────────────────

function renderJson(parsed: ParsedUWFile, opts: RenderOptions): RenderResult {
  const output: Record<string, unknown> = {
    frontmatter: parsed.frontmatter,
    sections: {},
    pipeline_log: parsed.pipeline_log.map(b => b.content),
    custom_calculations: parsed.custom_calculations.map(b => b.content),
    custom_scenarios: parsed.custom_scenarios.map(b => b.content),
    extensions: Object.fromEntries(
      Object.entries(parsed.extensions).map(([k, entry]) => [k, mapExtensionEntry(entry, block => block.content)])
    ),
  };

  for (const [id, entry] of Object.entries(parsed.sections)) {
    if (isVariantMap(entry)) {
      (output.sections as Record<string, unknown>)[id] = Object.fromEntries(
        Object.entries(entry as Record<string, UWBlock>).map(([v, b]) => [v, b.content])
      );
    } else {
      (output.sections as Record<string, unknown>)[id] = (entry as UWBlock).content;
    }
  }

  if (opts.includeSuperseded) {
    output.superseded = Object.fromEntries(
      Object.entries(parsed.superseded).map(([id, blocks]) => [id, blocks.map(b => b.content)])
    );
  }

  return { format: 'json', content: JSON.stringify(output, null, 2) };
}

// ─── CSV — flat key=value metrics row ────────────────────────────────────────

/**
 * One RFC 4180 field. The text columns that were always quoted stay quoted, with
 * embedded quotes doubled; any other field is quoted only when it holds a comma,
 * a quote or a line break, so a value can never shift the columns (#489).
 */
function csvField(value: unknown, alwaysQuote = false): string {
  const text = value === undefined || value === null ? '' : String(value);
  if (!alwaysQuote && !/[",\r\n]/.test(text)) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

function renderCsv(parsed: ParsedUWFile): RenderResult {
  const fm = parsed.frontmatter;
  const qm = resolveRenderMetrics(parsed);
  const property = getSection(parsed, 'property');
  const debt = getSection(parsed, 'debt_structure');
  const _noi = getSection(parsed, 'noi_model');
  const _valuation = getSection(parsed, 'valuation');

  const pct = (v: unknown) => formatPercentCsv(v);
  const num = (v: unknown) => formatNumberCsv(v);

  const headers = [
    'deal_id', 'deal_name', 'address', 'city', 'state', 'asset_class', 'deal_stage',
    'total_units', 'year_built',
    'purchase_price', 'loan_amount', 'equity_required',
    'noi_underwritten',
    ...coverageFields.flatMap(({ id, selector }) => [selector === 'balance' ? `${id}_pct` : id, `${id}_${selector}`]),
    'ltv_pct', 'cap_rate_pct', 'irr_projected_pct',
    'loan_rate_pct', 'loan_term_years', 'amortization_years', 'io_period_months',
    'exit_cap_rate_pct', 'hold_period_years', 'equity_multiple',
    'flags', 'blocking_flags', 'recommendation',
    // RFC 0027: appended, never inserted — column order is part of the csv
    // contract, and `total_units` keeps its position and meaning above.
    'size_basis', 'size_quantity',
  ];

  const size = resolveDealSize(parsed);

  const row = [
    csvField(fm.deal_id),
    csvField(fm.deal_name, true),
    csvField(fm.property_address, true),
    csvField(fm.city),
    csvField(fm.state),
    csvField(fm.asset_class),
    csvField(fm.deal_stage),
    num(deepGet(property?.content, 'total_units')),
    num(deepGet(property?.content, 'year_built')),
    num(qm.purchase_price),
    num(qm.loan_amount),
    num(qm.equity_required),
    num(qm.noi_underwritten),
    ...coverageFields.flatMap(({ id, selector }) => [
      selector === 'balance' ? formatPercentCsv(qm[id], 6) : formatRatio(qm[id], { decimals: 4, suffix: '', nullDisplay: '' }),
      csvField(qm[`${id}_${selector}`]),
    ]),
    pct(qm.ltv),
    pct(qm.cap_rate),
    pct(qm.irr_projected),
    pct(deepGet(debt?.content, 'interest_rate') ?? deepGet(debt?.content, 'rate')),
    num(deepGet(debt?.content, 'loan_term_years') ?? deepGet(debt?.content, 'term_years')),
    num(deepGet(debt?.content, 'amortization_years')),
    num(deepGet(debt?.content, 'io_period_months')),
    pct(deepGet(getSection(parsed, 'dcf')?.content, 'assumptions.exit_cap_rate') ?? deepGet(getSection(parsed, 'dcf')?.content, 'exit_cap_rate')),
    num(deepGet(getSection(parsed, 'dcf')?.content, 'assumptions.hold_period_years') ?? deepGet(getSection(parsed, 'dcf')?.content, 'hold_period_years')),
    num(deepGet(getSection(parsed, 'dcf')?.content, 'levered_equity_multiple') ?? deepGet(getSection(parsed, 'dcf')?.content, 'summary.equity_multiple')),
    csvField((fm.flags ?? []).join('; '), true),
    csvField((fm.blocking_flags ?? []).join('; '), true),
    csvField(fm.recommendation),
    csvField(size?.basis),
    size ? num(size.quantity) : '',
  ];

  return {
    format: 'csv',
    content: `${headers.join(',')}\n${row.join(',')}`,
  };
}

// ─── Summary — one-page markdown deal sheet ───────────────────────────────────

function renderSummary(parsed: ParsedUWFile): RenderResult {
  const fm = parsed.frontmatter;
  const qm = resolveRenderMetrics(parsed);
  const property = getSection(parsed, 'property');
  const debt = getSection(parsed, 'debt_structure');
  const _noi = getSection(parsed, 'noi_model');
  const dcf = getSection(parsed, 'dcf');
  const dealCtx = getSection(parsed, 'deal_context');
  const validation = validateUWFile(parsed);

  const locale = resolveRenderLocale(fm);
  const currencyCode = resolveRenderCurrencyCode(fm);
  const pct = (v: unknown): string => formatPercent(v, { locale });
  const money = (v: unknown): string => formatCurrency(v, { locale, currencyCode });
  const val = (v: unknown): string => formatValue(v);
  const ratio = (v: unknown, decimals = 3): string => formatRatio(v, { locale, decimals });
  const unit = (v: unknown, suffix: string): string => v == null ? 'n/a' : `${val(v)}${suffix}`;

  const units = deepGet(property?.content, 'total_units');
  const yearBuilt = deepGet(property?.content, 'year_built');
  const assetSubtype = deepGet(property?.content, 'asset_subtype') ?? fm.asset_subtype;
  const buildingClass = deepGet(property?.content, 'building_class');

  // RFC 0027: state the class's own size (Protocol §XIII.1). The multifamily
  // and senior-housing primary is `total_units`, already rendered by the
  // `units` term above — skipping it there keeps those renderings byte-stable.
  const size = resolveDealSize(parsed);
  const sizeTerm = size && size.basis !== 'total_units'
    ? ` · ${groupInt(size.quantity, locale)} ${size.label}`
    : '';

  const rate = deepGet(debt?.content, 'interest_rate') ?? deepGet(debt?.content, 'rate');
  const termYears = deepGet(debt?.content, 'loan_term_years') ?? deepGet(debt?.content, 'term_years');
  const amYears = deepGet(debt?.content, 'amortization_years');
  const ioPeriod = deepGet(debt?.content, 'io_period_months');
  const loanType = deepGet(debt?.content, 'loan_type') ?? deepGet(debt?.content, 'rate_type');

  const holdPeriod = deepGet(dcf?.content, 'assumptions.hold_period_years') ?? deepGet(dcf?.content, 'hold_period_years');
  const exitCap = deepGet(dcf?.content, 'assumptions.exit_cap_rate') ?? deepGet(dcf?.content, 'exit_cap_rate');
  const equityMult = deepGet(dcf?.content, 'levered_equity_multiple') ?? deepGet(dcf?.content, 'summary.equity_multiple');

  const investmentThesis = deepGet(dealCtx?.content, 'investment_thesis') as string | undefined;
  const valueCreation = deepGet(dealCtx?.content, 'value_creation_strategy') as string | undefined;

  // Lease-up trajectory (RFC 0008): the base variant's period table, when present.
  const leaseUp = getSectionVariant(parsed, 'lease_up_schedule', 'base')
    ?? getSectionVariant(parsed, 'lease_up_schedule', 'default');
  let leaseUpBlock = '';
  if (leaseUp) {
    const c = leaseUp.content;
    const rows = (deepGet(c, 'schedule') as Record<string, unknown>[] | undefined) ?? [];
    const tableRows = rows.map(r =>
      `| ${val(r['period'])} | ${val(r['occupied_sf'])} | ${pct(r['vacancy_rate'])} | ${money(r['rent_revenue'])} | ${money(r['ti_lc_capex'])} | ${money(r['net_cash_flow'])} |`
    ).join('\n');
    leaseUpBlock = `\n## Lease-Up Schedule

**Model:** ${val(deepGet(c, 'model_type'))} (${val(deepGet(c, 'period_granularity'))}) · **Stabilization:** ${val(deepGet(c, 'stabilization_target'))} · **Stab. Occupancy:** ${pct(deepGet(c, 'stabilized_summary.occupancy_rate'))} · **Stab. NOI:** ${money(deepGet(c, 'stabilized_summary.annualized_noi'))}

| Period | Occupied SF | Vacancy | Rent Revenue | TI/LC Capex | Net Cash Flow |
|---|---|---|---|---|---|
${tableRows}

---
`;
  }

  // Cash-flow series (RFC 0034): the base variant's dated flows, when present.
  const cashFlow = getSectionVariant(parsed, 'cash_flow_series', 'base')
    ?? getSectionVariant(parsed, 'cash_flow_series', 'default');
  let cashFlowBlock = '';
  if (cashFlow) {
    const c = cashFlow.content;
    const rows = (deepGet(c, 'series') as Record<string, unknown>[] | undefined) ?? [];
    const tableRows = rows.map(r =>
      `| ${val(r['date'])} | ${money(r['amount'])} | ${val(r['kind'] ?? '')} | ${val(r['label'] ?? '')} |`
    ).join('\n');
    cashFlowBlock = `\n## Cash Flow Series

**${val(deepGet(c, 'label') ?? 'Dated cash flows')}** · **Day count:** ${val(deepGet(c, 'day_count') ?? 'actual/365f')} · **Net Total:** ${money(deepGet(c, 'stated_metrics.total_net'))} · **MOIC:** ${val(deepGet(c, 'stated_metrics.moic'))} · **XIRR:** ${pct(deepGet(c, 'stated_metrics.xirr'))}

| Date | Amount | Kind | Label |
|---|---|---|---|
${tableRows}

---
`;
  }

  const issueLines = validation.issues.length > 0
    ? validation.issues.map(i => `- **[${i.severity.toUpperCase()}]** ${i.message}`).join('\n')
    : '- No issues found';
  // Format §5.2 deal flags (RFC 0109) describe the deal, not the record.
  const dealFlagBlock = validation.deal_flags.length > 0
    ? `\n### Deal Flags (Format §5.2)\n${validation.deal_flags.map(f => `- **[${f.band.toUpperCase()} BAND]** ${f.message}`).join('\n')}\n`
    : '';

  const flagLines = (fm.flags ?? []).length > 0
    ? (fm.flags as string[]).map(f => `- \`${f}\``).join('\n')
    : '- None';

  const blockingLines = (fm.blocking_flags ?? []).length > 0
    ? (fm.blocking_flags as string[]).map(f => `- **\`${f}\`**`).join('\n')
    : '- None';

  const content = `# ${fm.deal_name ?? 'Deal Summary'}
> ${fm.property_address ?? ''} · ${fm.city ?? ''}, ${fm.state ?? ''} · ${val(assetSubtype) !== 'n/a' ? `${assetSubtype} ` : ''}${fm.asset_class ?? ''}${units ? ` · ${units} units` : ''}${sizeTerm}${yearBuilt ? ` · ${yearBuilt} vintage` : ''}

**Status:** ${fm.deal_stage ?? 'draft'} · **Recommendation:** ${fm.recommendation ?? 'pending'} · **Class:** ${val(buildingClass)}

---

## Key Metrics

| Metric | Value | | Metric | Value |
|---|---|---|---|---|
| Purchase Price | ${money(qm.purchase_price)} | | NOI (UW) | ${money(qm.noi_underwritten)} |
| Loan Amount | ${money(qm.loan_amount)} | | LTV | ${pct(qm.ltv)} |
| Equity Required | ${money(qm.equity_required)} | | Going-in Cap Rate | ${pct(qm.cap_rate)} |
| Levered IRR | ${pct(qm.irr_projected)} | | Equity Multiple | ${ratio(equityMult, 2)} |
| Exit Cap Rate | ${pct(exitCap)} | | Hold Period | ${unit(holdPeriod, ' yrs')} |

---

## Debt Structure

| | |
|---|---|
| Loan Amount | ${money(qm.loan_amount)} |
| Rate | ${pct(rate)} (${val(loanType)}) |
| Term / Amortization | ${val(termYears)} yr term / ${val(amYears)} yr am |
| IO Period | ${ioPeriod != null ? `${ioPeriod} months` : 'none'} |
| LTV | ${pct(qm.ltv)} |
${[...quickCoverage(qm, locale), ...debtCoverage(parsed, locale)].map(([label, value]) => `| ${label} | ${value} |`).join('\n')}
${units && qm.loan_amount ? `| Loan per Unit | ${money((qm.loan_amount as number) / (units as number))} |` : ''}
${qm.purchase_price && units ? `| Price per Unit | ${money((qm.purchase_price as number) / (units as number))} |` : ''}

---
${leaseUpBlock}${cashFlowBlock}${investmentThesis ? `\n## Investment Thesis\n\n${investmentThesis}\n` : ''}
${valueCreation ? `\n## Value Creation Strategy\n\n${valueCreation}\n` : ''}
## Validation

**Overall:** ${validation.overall_status.toUpperCase()}

${issueLines}
${dealFlagBlock}
### Flags
${flagLines}

### Blocking Flags
${blockingLines}

---

## Stage Readiness

${Object.entries(validation.stage_readiness).map(([stage, ready]) => `- ${ready ? '✓' : '✗'} ${stage}`).join('\n')}

---

*Deal ID: ${fm.deal_id ?? 'n/a'} · Last modified: ${fm.last_modified ?? 'n/a'} · Format: .uw.md v${fm.uw_version}*
`;

  return {
    format: 'summary',
    content,
    estimatedTokens: Math.ceil(content.length / 4),
  };
}

// ─── noi_model read paths (Format §4.5) ───────────────────────────────────────
// §4.5 places every income and expense line under `income` / `expenses`. The
// money lines are `{ value, ... }` objects; `effective_gross_income`,
// `total_operating_expenses` and `expense_ratio` are bare numbers. Only
// `net_operating_income` sits at the section's top level.

/** A `noi_model` figure at its §4.5 path: an object yields its `value`. */
function noiSpecValue(content: unknown, path: string): unknown {
  const v = deepGet(content, path);
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    return (v as Record<string, unknown>)['value'];
  }
  return v;
}

// ─── Chat — compressed AI context bundle (<16K tokens) ───────────────────────
// Designed to be dropped as a user message or system context into an AI chat.
// Includes everything needed for instant deal literacy. Sections are compressed
// from full JSON to labeled bullet points to maximize information density.

/**
 * One readable line per key risk. A risk is plain text or a structured entry
 * (`id`, `category`, `severity`, `description`, `mitigant`); a structured entry
 * reads as `<severity>: <description>`, falling back to its `id` (issue #410).
 */
function keyRisks(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((risk): string[] => {
    if (typeof risk === 'string') return risk.length > 0 ? [risk] : [];
    if (risk === null || typeof risk !== 'object') return [];
    const entry = risk as Record<string, unknown>;
    const text = typeof entry['description'] === 'string' && entry['description'].length > 0
      ? entry['description']
      : typeof entry['id'] === 'string' && entry['id'].length > 0 ? entry['id'] : undefined;
    if (text === undefined) return [];
    const severity = typeof entry['severity'] === 'string' && entry['severity'].length > 0
      ? `${entry['severity']}: `
      : '';
    return [`${severity}${text}`];
  });
}

function renderChat(parsed: ParsedUWFile, opts: RenderOptions): RenderResult {
  const maxTokens = opts.maxTokens ?? 12000;
  const fm = parsed.frontmatter;
  const qm = resolveRenderMetrics(parsed);

  const locale = resolveRenderLocale(fm);
  const currencyCode = resolveRenderCurrencyCode(fm);
  const pct = (v: unknown): string => formatPercent(v, { locale });
  const money = (v: unknown): string => formatCurrency(v, { locale, currencyCode });
  const val = (v: unknown): string => formatValue(v);
  const ratio = (v: unknown, decimals = 3): string => formatRatio(v, { locale, decimals });
  const unit = (v: unknown, suffix: string): string => v == null ? 'n/a' : `${val(v)}${suffix}`;

  const sections: string[] = [];

  // ── Header ─────────────────────────────────────────────────────────────────
  sections.push(`# CRE DEAL CONTEXT — ${fm.deal_name ?? 'Untitled'}
FILE FORMAT: .uw.md v${fm.uw_version} | DEAL ID: ${fm.deal_id ?? 'n/a'}
ADDRESS: ${fm.property_address ?? ''}, ${fm.city ?? ''} ${fm.state ?? ''} ${fm.zip ?? ''}
ASSET CLASS: ${fm.asset_class ?? 'n/a'} | STAGE: ${fm.deal_stage ?? 'n/a'} | STATUS: ${fm.status ?? 'n/a'}
RECOMMENDATION: ${fm.recommendation ?? 'pending'}
LAST MODIFIED: ${fm.last_modified ?? 'n/a'}`);

  // ── Quick metrics ──────────────────────────────────────────────────────────
  sections.push(`## KEY METRICS
Purchase Price: ${money(qm.purchase_price)} | Loan: ${money(qm.loan_amount)} | Equity: ${money(qm.equity_required)}
NOI (UW): ${money(qm.noi_underwritten)} | LTV: ${pct(qm.ltv)}
Cap Rate: ${pct(qm.cap_rate)} | IRR (levered): ${pct(qm.irr_projected)}
${quickCoverage(qm, locale).map(([label, value]) => `${label}: ${value}`).join('\n')}`);

  // ── Flags ──────────────────────────────────────────────────────────────────
  if ((fm.flags as string[] | undefined)?.length || (fm.blocking_flags as string[] | undefined)?.length) {
    sections.push(`## FLAGS
Active: ${(fm.flags as string[] | undefined)?.join(', ') || 'none'}
Blocking: ${(fm.blocking_flags as string[] | undefined)?.join(', ') || 'none'}`);
  }

  // ── Deal context narrative ──────────────────────────────────────────────────
  const dealCtx = getSection(parsed, 'deal_context');
  if (dealCtx) {
    const thesis = deepGet(dealCtx.content, 'investment_thesis');
    const rationale = deepGet(dealCtx.content, 'acquisition_rationale');
    const valueAdd = deepGet(dealCtx.content, 'value_creation_strategy');
    const holdStrat = deepGet(dealCtx.content, 'hold_strategy');
    const risks = deepGet(dealCtx.content, 'known_risks_user_identified') as unknown[];
    const opps = deepGet(dealCtx.content, 'known_opportunities_user_identified') as unknown[];
    const special = deepGet(dealCtx.content, 'special_circumstances');

    const lines: string[] = ['## DEAL CONTEXT'];
    if (thesis) lines.push(`THESIS: ${thesis}`);
    if (rationale) lines.push(`RATIONALE: ${rationale}`);
    if (valueAdd) lines.push(`VALUE CREATION: ${valueAdd}`);
    if (holdStrat) lines.push(`HOLD STRATEGY: ${holdStrat}`);
    if (special) lines.push(`SPECIAL CIRCUMSTANCES: ${special}`);
    if (risks?.length) lines.push(`IDENTIFIED RISKS: ${(risks as string[]).join('; ')}`);
    if (opps?.length) lines.push(`IDENTIFIED OPPORTUNITIES: ${(opps as string[]).join('; ')}`);

    // Also include prose (user-authored narrative)
    const ctxProse = parsed.prose['deal_context'];
    if (ctxProse && ctxProse.trim().length > 0) {
      lines.push(`\nUSER NARRATIVE:\n${ctxProse.trim()}`);
    }

    if (lines.length > 1) sections.push(lines.join('\n'));
  }

  // ── Property ───────────────────────────────────────────────────────────────
  const property = getSection(parsed, 'property');
  if (property) {
    const c = property.content;
    // RFC 0027: a class whose primary size is not `total_units` states it as
    // its own line; the multifamily/senior block is byte-identical to before.
    const size = resolveDealSize(parsed);
    const sizeLine = size && size.basis !== 'total_units'
      ? `\nSize: ${size.quantity.toLocaleString('en-US')} ${size.label} (${size.basis})`
      : '';
    sections.push(`## PROPERTY${sizeLine}
Units: ${val(deepGet(c, 'total_units'))} | Built: ${val(deepGet(c, 'year_built'))} | Renovated: ${val(deepGet(c, 'year_renovated'))}
Class: ${val(deepGet(c, 'building_class'))} | Condition: ${val(deepGet(c, 'condition'))} | Subtype: ${val(deepGet(c, 'asset_subtype'))}
NRA: ${val(deepGet(c, 'total_nra_sqft'))} sqft | Land: ${val(deepGet(c, 'land_area_acres'))} acres | Stories: ${val(deepGet(c, 'stories'))}
Parking: ${val(deepGet(c, 'parking_spaces'))} spaces (${val(deepGet(c, 'parking_type'))}) | Zoning: ${val(deepGet(c, 'zoning'))}
Deferred Maintenance Est: ${money(deepGet(c, 'deferred_maintenance_est'))}
Amenities: ${(deepGet(c, 'amenities') as string[] | undefined)?.join(', ') || 'n/a'}`);
  }

  // ── NOI Model ─────────────────────────────────────────────────────────────
  const noiBlock = getSection(parsed, 'noi_model');
  if (noiBlock) {
    const c = noiBlock.content;
    // §4.5 paths only; no ratio is derived from figures the document does not state.
    sections.push(`## NOI MODEL (${noiBlock.meta?.quality?.confidence ?? 'n/a'} confidence)
GPR: ${money(noiSpecValue(c, 'income.gross_potential_rent'))}
Vacancy Loss: ${money(noiSpecValue(c, 'income.vacancy_credit_loss'))} (${pct(noiSpecValue(c, 'income.vacancy_credit_loss.rate_applied'))})
Other Income: ${money(noiSpecValue(c, 'income.other_income'))}
EGI: ${money(noiSpecValue(c, 'income.effective_gross_income'))}
Total OpEx: ${money(noiSpecValue(c, 'expenses.total_operating_expenses'))}
NOI: ${money(deepGet(c, 'net_operating_income'))}
OpEx Ratio: ${val(noiSpecValue(c, 'expenses.expense_ratio'))}`);
  }

  // ── Debt Structure ────────────────────────────────────────────────────────
  const debtBlock = getSection(parsed, 'debt_structure');
  const coverage = debtCoverage(parsed, locale).map(([label, value]) => `${label}: ${value}`).join('\n');
  if (debtBlock) {
    const c = debtBlock.content;
    sections.push(`## DEBT STRUCTURE
Loan: ${money(deepGet(c, 'loan_amount'))} | Type: ${val(deepGet(c, 'loan_type') ?? deepGet(c, 'rate_type'))}
Rate: ${pct(deepGet(c, 'interest_rate') ?? deepGet(c, 'rate'))} | Term: ${val(deepGet(c, 'loan_term_years') ?? deepGet(c, 'term_years'))}yr | Am: ${val(deepGet(c, 'amortization_years'))}yr
IO Period: ${unit(deepGet(c, 'io_period_months'), ' months')} | Recourse: ${val(deepGet(c, 'recourse'))}
LTV: ${pct(deepGet(c, 'ltv'))}
${coverage}
Actual annual DS: ${money(deepGet(c, 'annual_debt_service'))} | Amortizing sizing DS: ${money(deepGet(c, 'amortizing_sizing_annual_debt_service'))} | Monthly DS: ${money(deepGet(c, 'monthly_debt_service'))}`);
  } else if (coverage) sections.push(`## DEBT STRUCTURE\n${coverage}`);

  // ── Valuation ────────────────────────────────────────────────────────────
  const valuationBlock = getSection(parsed, 'valuation');
  if (valuationBlock) {
    const c = valuationBlock.content;
    sections.push(`## VALUATION
Purchase Price: ${money(deepGet(c, 'purchase_price'))}
UW Value: ${money(deepGet(c, 'underwritten_value'))}
Appraised Value: ${money(deepGet(c, 'appraised_value'))} (${val(deepGet(c, 'appraisal_status'))})
Going-in Cap: ${pct(deepGet(c, 'going_in_cap_rate') ?? deepGet(c, 'cap_rate'))}
Price/Unit: ${money(deepGet(c, 'price_per_unit'))} | Price/SF: ${money(deepGet(c, 'price_per_sqft'))}`);
  }

  // ── DCF Summary ──────────────────────────────────────────────────────────
  const dcfBlock = getSection(parsed, 'dcf');
  if (dcfBlock) {
    const c = dcfBlock.content;
    const assumptions = deepGet(c, 'assumptions') as Record<string, unknown> | undefined;
    sections.push(`## DCF / HOLD PERIOD
Hold: ${val(deepGet(c, 'hold_period_years') ?? assumptions?.hold_period_years)} years
Exit Cap: ${pct(deepGet(c, 'exit_cap_rate') ?? assumptions?.exit_cap_rate)}
Rent Growth: ${pct(deepGet(c, 'rent_growth_assumption') ?? assumptions?.annual_rent_growth)}/yr
Levered IRR: ${pct(deepGet(c, 'levered_irr'))} | Unlevered IRR: ${pct(deepGet(c, 'unlevered_irr'))}
Equity Multiple: ${ratio(deepGet(c, 'levered_equity_multiple') ?? deepGet(c, 'summary.equity_multiple'), 2)}
Exit Value: ${money(deepGet(c, 'exit_value') ?? deepGet(c, 'terminal_value'))}`);

    // Year-by-year cash flows if present
    const flows = deepGet(c, 'annual_cash_flows') as unknown[] | undefined;
    if (flows?.length) {
      const flowLines = flows.slice(0, 10).map((f) => {
        const flow = f as Record<string, unknown>;
        return `  Yr${val(flow['year'])}: NOI=${money(flow['noi'] ?? flow['net_operating_income'])} | NCF(L)=${money(flow['net_cash_flow_levered'] ?? flow['levered_cash_flow'])}`;
      });
      sections.push(`### Annual Cash Flows\n${flowLines.join('\n')}`);
    }
  }

  // ── Sources & Uses ───────────────────────────────────────────────────────
  const su = getSection(parsed, 'sources_uses');
  if (su) {
    const c = su.content;
    sections.push(`## SOURCES & USES
Total Sources: ${money(deepGet(c, 'sources.total'))} | Total Uses: ${money(deepGet(c, 'uses.total'))}
Loan: ${money(deepGet(c, 'sources.senior_loan'))} | Equity: ${money(deepGet(c, 'equity_metrics.equity_total'))}
Purchase: ${money(deepGet(c, 'uses.purchase_price'))} | Closing Costs: ${money(deepGet(c, 'uses.closing_costs.total'))} | Other Reserves: ${money(deepGet(c, 'uses.other_reserves'))}`);
  }

  // ── Market Analysis (abbreviated) ────────────────────────────────────────
  const market = getSection(parsed, 'market_analysis');
  if (market) {
    const c = market.content;
    const prose = parsed.prose['market_analysis'];
    const marketLines: string[] = ['## MARKET ANALYSIS'];
    const msa = deepGet(c, 'msa') ?? deepGet(c, 'market_name');
    const submarket = deepGet(c, 'submarket');
    const marketVacancy = deepGet(c, 'market_vacancy_rate') ?? deepGet(c, 'submarket_vacancy_rate');
    const askingRent = deepGet(c, 'average_asking_rent') ?? deepGet(c, 'market_asking_rent');
    const rentGrowth = deepGet(c, 'recent_rent_growth') ?? deepGet(c, 'trailing_12mo_rent_growth');
    if (msa) marketLines.push(`MSA: ${msa}${submarket ? ` / ${submarket}` : ''}`);
    if (marketVacancy) marketLines.push(`Market Vacancy: ${pct(marketVacancy)}`);
    if (askingRent) marketLines.push(`Avg Asking Rent: ${money(askingRent)}/mo`);
    if (rentGrowth) marketLines.push(`Recent Rent Growth: ${pct(rentGrowth)}`);
    if (prose?.trim()) marketLines.push(`\n${prose.trim().slice(0, 500)}${prose.trim().length > 500 ? '…' : ''}`);
    sections.push(marketLines.join('\n'));
  }

  // ── Borrower / Sponsor ────────────────────────────────────────────────────
  const sponsor = getSection(parsed, 'borrower_sponsor');
  if (sponsor) {
    const c = sponsor.content;
    sections.push(`## BORROWER / SPONSOR
Name: ${val(deepGet(c, 'name') ?? deepGet(c, 'principal_name') ?? deepGet(c, 'borrower_name'))}
Net Worth: ${money(deepGet(c, 'net_worth'))} | Liquidity: ${money(deepGet(c, 'liquidity'))}
Experience: ${unit(deepGet(c, 'years_experience'), ' yrs')} | Prior Deals: ${val(deepGet(c, 'similar_deals_count'))}
Credit Score: ${val(deepGet(c, 'fico_score') ?? deepGet(c, 'credit_score'))}`);
  }

  // ── Validation issues ─────────────────────────────────────────────────────
  const validation = validateUWFile(parsed);
  if (validation.issues.length > 0) {
    const issueLines = validation.issues.map(i =>
      `[${i.severity.toUpperCase()}] ${i.code}${i.section ? ` (${i.section})` : ''}: ${i.message}`
    );
    sections.push(`## VALIDATION ISSUES\n${issueLines.join('\n')}`);
  }
  // Format §5.2 deal flags (RFC 0109): the deal's bands, not record defects.
  if (validation.deal_flags.length > 0) {
    const flagLines = validation.deal_flags.map(f =>
      `[${f.band.toUpperCase()} BAND] ${f.code} (${f.section}): ${f.message}`
    );
    sections.push(`## DEAL FLAGS\n${flagLines.join('\n')}`);
  }

  // ── Custom calculations ───────────────────────────────────────────────────
  if (parsed.custom_calculations.length > 0) {
    const calcLines = parsed.custom_calculations.flatMap(block => {
      const calcs = (deepGet(block.content, 'calculations') as unknown[] | undefined) ?? [block.content];
      return (calcs as Record<string, unknown>[]).map(calc =>
        `${val(calc['label'])}: ${val(calc['result'])} ${val(calc['result_unit'])} — ${val(calc['formula_description'])}`
      );
    });
    sections.push(`## CUSTOM CALCULATIONS\n${calcLines.join('\n')}`);
  }

  // ── Custom scenarios ─────────────────────────────────────────────────────
  if (parsed.custom_scenarios.length > 0) {
    const scenLines = parsed.custom_scenarios.flatMap(block => {
      const scens = (deepGet(block.content, 'scenarios') as unknown[] | undefined) ?? [block.content];
      return (scens as Record<string, unknown>[]).map(s => {
        const res = s['results'] as Record<string, unknown> | undefined;
        return `${val(s['scenario_id'])} (${val(s['type'])}): IRR=${pct(res?.['irr'])} EM=${ratio(res?.['equity_multiple'], 2)} DSCR=${val(res?.['dscr'])}`;
      });
    });
    sections.push(`## CUSTOM SCENARIOS\n${scenLines.join('\n')}`);
  }

  // ── Stress tests (abbreviated) ────────────────────────────────────────────
  const stressBlock = getSection(parsed, 'stress_tests')
    ?? getSectionVariant(parsed, 'stress_tests', 'default');
  if (stressBlock) {
    const c = stressBlock.content;
    const scenarios = deepGet(c, 'scenarios') as unknown[] | undefined;
    if (scenarios?.length) {
      const stressLines = scenarios.slice(0, 5).map(s => {
        const sc = s as Record<string, unknown>;
        return `${val(sc['name'])}: DSCR=${val(sc['dscr'])} IRR=${pct(sc['irr'])} Pass=${val(sc['passes_policy'])}`;
      });
      sections.push(`## STRESS TEST RESULTS\n${stressLines.join('\n')}`);
    }
  }

  // ── Lease-up schedule (abbreviated, base variant) ────────────────────────
  const leaseUp = getSectionVariant(parsed, 'lease_up_schedule', 'base')
    ?? getSectionVariant(parsed, 'lease_up_schedule', 'default');
  if (leaseUp) {
    const c = leaseUp.content;
    const rows = (deepGet(c, 'schedule') as Record<string, unknown>[] | undefined) ?? [];
    const shown = rows.length > 6 ? [...rows.slice(0, 3), ...rows.slice(-3)] : rows;
    const elided = rows.length > 6 ? ` (${rows.length - 6} middle periods elided)` : '';
    const rowLines = shown.map(r =>
      `${val(r['period'])}: occ_sf=${val(r['occupied_sf'])} rent=${money(r['rent_revenue'])} ncf=${money(r['net_cash_flow'])} vac=${pct(r['vacancy_rate'])}`
    );
    sections.push(`## LEASE-UP SCHEDULE (${val(deepGet(c, 'model_type'))}, ${val(deepGet(c, 'period_granularity'))})
Stabilization Target: ${val(deepGet(c, 'stabilization_target'))} | Stab. Occupancy: ${pct(deepGet(c, 'stabilized_summary.occupancy_rate'))} | Stab. NOI: ${money(deepGet(c, 'stabilized_summary.annualized_noi'))}${elided}
${rowLines.join('\n')}`);
  }

  // ── Cash-flow series (abbreviated, base variant) ─────────────────────────
  const cashFlowSummary = getSectionVariant(parsed, 'cash_flow_series', 'base')
    ?? getSectionVariant(parsed, 'cash_flow_series', 'default');
  if (cashFlowSummary) {
    const c = cashFlowSummary.content;
    const rows = (deepGet(c, 'series') as Record<string, unknown>[] | undefined) ?? [];
    const shown = rows.length > 6 ? [...rows.slice(0, 3), ...rows.slice(-3)] : rows;
    const elided = rows.length > 6 ? ` (${rows.length - 6} middle flows elided)` : '';
    const rowLines = shown.map(r =>
      `${val(r['date'])}: ${money(r['amount'])}${r['kind'] ? ` [${val(r['kind'])}]` : ''}`
    );
    sections.push(`## CASH FLOW SERIES (${val(deepGet(c, 'day_count') ?? 'actual/365f')})
Net Total: ${money(deepGet(c, 'stated_metrics.total_net'))} | MOIC: ${val(deepGet(c, 'stated_metrics.moic'))} | XIRR: ${pct(deepGet(c, 'stated_metrics.xirr'))}${elided}
${rowLines.join('\n')}`);
  }

  // ── Distribution waterfall (abbreviated, base variant) ───────────────────
  const waterfallSummary = getSectionVariant(parsed, 'distribution_waterfall', 'base')
    ?? getSectionVariant(parsed, 'distribution_waterfall', 'default');
  if (waterfallSummary) {
    const c = waterfallSummary.content;
    const tiers = (deepGet(c, 'tiers') as Record<string, unknown>[] | undefined) ?? [];
    const tierLine = tiers.map((t) => String(t['type'])).join(' → ');
    sections.push(`## DISTRIBUTION WATERFALL (LP ${pct(deepGet(c, 'equity_split.lp'))} / GP ${pct(deepGet(c, 'equity_split.gp'))})
Ladder: ${tierLine || '(none)'}
LP: ${pct(deepGet(c, 'stated_outcomes.lp.xirr'))} XIRR, ${ratio(deepGet(c, 'stated_outcomes.lp.moic'), 2)} | GP: ${pct(deepGet(c, 'stated_outcomes.gp.xirr'))} XIRR | Promote: ${money(deepGet(c, 'stated_outcomes.promote_total'))}`);
  }

  // ── Risk assessment (abbreviated) ────────────────────────────────────────
  const risk = getSection(parsed, 'risk_assessment');
  if (risk) {
    const c = risk.content;
    sections.push(`## RISK ASSESSMENT
Overall Rating: ${val(deepGet(c, 'overall_rating') ?? deepGet(c, 'risk_rating'))}
Risk Score: ${val(deepGet(c, 'risk_score'))}
Key Risks: ${keyRisks(deepGet(c, 'key_risks')).slice(0, 3).join('; ')}`);
  }

  // ── Pipeline log (last 5 entries) ────────────────────────────────────────
  if (parsed.pipeline_log.length > 0) {
    const lastEntries = parsed.pipeline_log.slice(-3);
    const logLines = lastEntries.flatMap(block => {
      const entries = deepGet(block.content, 'entries') as unknown[] | undefined;
      return (entries ?? []).slice(-5).map(e => {
        const entry = e as Record<string, unknown>;
        return `${val(entry['timestamp'])?.slice(0, 19)} ${val(entry['agent_or_actor'])} → ${val(entry['event_type'])} [${val(entry['status'])}]`;
      });
    });
    sections.push(`## PIPELINE LOG (recent)\n${logLines.join('\n')}`);
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  sections.push(`---\nDeal ID: ${fm.deal_id ?? 'n/a'} | .uw.md format v${fm.uw_version} | This file is the canonical underwriting record for this deal.`);

  // Assemble and check token budget
  let content = sections.join('\n\n');
  const estimatedTokens = Math.ceil(content.length / 4);
  let truncated = false;

  if (estimatedTokens > maxTokens) {
    // Trim to budget by dropping lower-priority sections from the end
    const budget = maxTokens * 4;
    content = `${content.slice(0, budget)}\n\n[TRUNCATED — full data in source .uw.md file]`;
    truncated = true;
  }

  return {
    format: 'chat',
    content,
    estimatedTokens: Math.ceil(content.length / 4),
    truncated,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isVariantMap(val: unknown): boolean {
  if (typeof val !== 'object' || val === null) return false;
  return !hasBlockShape(val);
}
