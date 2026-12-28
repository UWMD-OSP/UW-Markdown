// Shared workbook-layout types + helpers.
//
// A `WorkbookLayout` is the per-asset-class description of how a parsed .uw.md
// becomes an .xlsx: which operating-statement lines to show, which fields become
// workbook-scope named ranges, and which calc pack drives the derived metrics.
// The generic engine in `toWorkbook.ts` consumes a layout; it has no
// asset-class knowledge of its own.
//
// Calc-integrity rule: every named range resolves to a cell holding the same
// value `evaluateCalc()` reads, so the workbook's metrics equal the calc
// engine's to the penny. The operating statement is built so that
// `EGI = SUM(signed income lines)` and `NOI = EGI − total opex` both foot to the
// stored `effective_gross_income` / `net_operating_income`.

import { CalcError, emitCalcExcelFormula, getSizeIntensive, minorUnits } from '@uwmd/core';
import type { ModuleManifest, ModuleCalcDecl } from '@uwmd/core';

/** An operating-statement income line. */
export interface IncomeLine {
  label: string;
  /** Dot-path inside `noi_model.income` for the value. */
  path: string;
  /** Emit this row only when the selected source states its member, including null. */
  optional?: boolean;
  /** +1 for revenue, -1 for a deduction (vacancy, concessions, loss-to-lease). Default +1. */
  sign?: 1 | -1;
  /** Optional workbook-scope named range placed at this line's cell. */
  name?: string;
}

/** An operating-statement expense line. */
export interface ExpenseLine {
  label: string;
  /** Dot-path inside `noi_model.expenses` for the value. */
  path: string;
  /** Optional workbook-scope named range placed at this line's cell. */
  name?: string;
}

/** A user-editable input that surfaces as a named range on the Underwriting sheet. */
export interface NamedInput {
  /** Workbook-scope name (`purchase_price`, etc.). */
  name: string;
  label: string;
  /** Source field path on the parsed UW file. */
  source: { section: string; path: string };
  /** `text` holds a stated string (an enum such as `dc_power.billing`), never a number. */
  format: 'currency' | 'count' | 'ratio' | 'decimal' | 'text';
}

/**
 * The size-intensive named inputs for one asset class, selected through the
 * Protocol §XIII registry (RFC 0027) instead of hard-coded per layout. The
 * label map is the layout's only local knowledge: a path appears in the sheet
 * exactly when the layout names it (student and senior housing each omit the
 * secondary count their pack never reads), in registry order — primary first.
 * `mixed_use` has no entry (§XIII.2) and contributes no inputs.
 */
export function sizeNamedInputs(
  assetClass: string,
  labels: Readonly<Record<string, string>>,
): NamedInput[] {
  const entry = getSizeIntensive(assetClass);
  if (!entry) return [];
  return [entry.path, ...entry.secondary]
    .filter((path) => path in labels)
    .map((path) => ({
      name: path,
      label: labels[path]!,
      source: { section: 'property', path },
      format: 'count' as const,
    }));
}

/** A derived metric, resolved from the calc pack at build time. */
export interface DerivedMetric {
  id: string;
  label: string;
  /** Excel formula, leading "=" included. */
  formula: string;
  format: 'percent' | 'ratio' | 'currency' | 'count' | 'decimal';
}

/**
 * One use's slot in a mixed-use workbook (RFC 0019). Each present component
 * gets its own footing operating-statement block; `denom` is the intensive
 * denominator the pack divides by (units / rentable SF / beds) and `intermediate`
 * is the operating-business subtotal surfaced per component (a hotel's GOP, a
 * senior facility's labor) — never blended into one property figure (§3a).
 */
export interface MixedUseComponentSpec {
  /** Component asset class; also the `components` map key it reads. */
  componentClass: string;
  label: string;
  /** The use-level intensive denominator, if the pack defines one. */
  denom?: { field: string; label: string };
  /** The operating-business intermediate the pack passes through, if any. */
  intermediate?: { field: string; label: string };
}

/**
 * The mixed-use extension of a `WorkbookLayout`. Its presence is what tells the
 * engine to emit per-component operating statements plus a consolidation block
 * instead of the single-statement shape every other class uses.
 */
export interface MixedUseLayoutSpec {
  /** Admissible component uses, in display order. */
  components: readonly MixedUseComponentSpec[];
}

/** The full per-asset-class workbook layout. */
export interface WorkbookLayout {
  assetClass: string;
  /** The calc pack whose calculations become the derived-metrics block. */
  pack: ModuleManifest;
  incomeLines: readonly IncomeLine[];
  expenseLines: readonly ExpenseLine[];
  namedInputs: readonly NamedInput[];
  /**
   * Present only for `mixed_use`. When set, the engine builds the workbook from
   * per-component statements + a consolidation block (RFC 0019), and metrics are
   * emitted per deal (a component absent from the document contributes no rows).
   */
  mixedUse?: MixedUseLayoutSpec;
}

/** Standard named ranges for the operating-statement subtotals. */
export const SUBTOTAL_RANGES = {
  egi: 'effective_gross_income',
  opex: 'total_operating_expenses',
  noi: 'noi',
} as const;

/**
 * Column-C status text the exporter writes beside a subtotal that is not a live
 * formula. Reverse import accepts a non-formula subtotal only beside the status
 * text for its form, so a value typed over a written formula still refuses
 * (#484). Internal to this package; not exported from the package index.
 */
export const SUBTOTAL_STATUS = {
  /** The cell holds `#N/A`: the source subtotal is absent. */
  missing: 'Unavailable: source subtotal is missing.',
  /** The cell holds the stated source subtotal as an editable numeric input. */
  retained: 'Source input: detail edits do not recalculate this subtotal.',
} as const;

/** Excel format keyed by a calc pack's unit string. */
export function excelFormatFor(unit: string | undefined): DerivedMetric['format'] {
  if (unit === 'kW') return 'decimal';
  switch (unit) {
    case '%':
      return 'percent';
    case 'x':
      return 'ratio';
    case '$':
      return 'currency';
    default:
      return 'count';
  }
}

/**
 * Build the calc-path → workbook-named-range map for a layout. Derived from the
 * layout structure so the formulas emitted from it and the named ranges the
 * engine actually creates can never drift apart:
 *   - each NamedInput contributes `${section}.${path}` → name
 *   - the three operating-statement subtotals get their standard names
 *   - any income/expense line with a `name` contributes its nested path
 */
export function buildNamedRangeMap(layout: WorkbookLayout): Map<string, string> {
  const m = new Map<string, string>();
  for (const i of layout.namedInputs) {
    m.set(`${i.source.section}.${i.source.path}`, i.name);
  }
  m.set('noi_model.income.effective_gross_income', SUBTOTAL_RANGES.egi);
  m.set('noi_model.expenses.total_operating_expenses', SUBTOTAL_RANGES.opex);
  m.set('noi_model.net_operating_income', SUBTOTAL_RANGES.noi);
  for (const l of layout.incomeLines) {
    if (l.name) m.set(`noi_model.income.${l.path}`, l.name);
  }
  for (const l of layout.expenseLines) {
    if (l.name) m.set(`noi_model.expenses.${l.path}`, l.name);
  }
  return m;
}

/**
 * Build the derived-metrics block by emitting an Excel formula for every calc in
 * the layout's pack against the layout's named-range map. Defining a metric in
 * `@uwmd/core`'s pack automatically surfaces it here.
 */
export function buildDerivedMetrics(layout: WorkbookLayout, currency?: string): DerivedMetric[] {
  const namedRanges = buildNamedRangeMap(layout);
  function formula(decl: ModuleCalcDecl): string {
    if (decl.unit === '$' && decl.round_to === undefined) {
      // Excel's N(text) embeds the refusal in the formula bar without changing
      // the #N/A result or preventing unrelated rows from being emitted.
      if (currency == null) return '=NA()+N("REQ-02: currency_code")';
      try {
        decl = { ...decl, round_to: minorUnits(currency) };
      } catch (error) {
        if (error instanceof CalcError && error.proto.code === 'REQ-05') return '=NA()+N("REQ-05: currency_code")';
        throw error;
      }
    }
    return `=${emitCalcExcelFormula(decl, { namedRanges })}`;
  }
  return (layout.pack.calculations ?? []).map((decl: ModuleCalcDecl) => ({
    id: decl.id,
    label: decl.label,
    formula: formula(decl),
    format: excelFormatFor(decl.unit),
  }));
}

/** The live SUM and the importer must use the same reserve row. */
export function statementExpenses(layout: WorkbookLayout, placement?: string) {
  const reserve = placement === 'below-noi' ? layout.expenseLines.find(line =>
    ['replacement_reserves.value', 'replacement_reserve', 'ffe_reserve'].includes(line.path)) : undefined;
  const operating = layout.expenseLines.filter(line => line !== reserve);
  const expenseFirst = 2 + layout.incomeLines.length + 3;
  const opexRow = expenseFirst + operating.length;
  return { operating, reserve, expenseFirst, opexRow, noiRow: opexRow + 2 };
}

/** Both denominators remain editable. The pack selects one per family. */
export const coverageInputs: readonly NamedInput[] = [
  { name: 'reserves_placement', label: 'Reserve placement', source: { section: 'conventions', path: 'reserves_placement' }, format: 'text' },
  { name: 'dscr_basis', label: 'DSCR sizing income', source: { section: 'conventions', path: 'dscr_basis' }, format: 'text' },
  { name: 'debt_yield_income', label: 'Debt yield sizing income', source: { section: 'conventions', path: 'debt_yield_income' }, format: 'text' },
  { name: 'dscr_debt_service', label: 'DSCR service basis', source: { section: 'conventions', path: 'dscr_debt_service' }, format: 'text' },
  { name: 'debt_yield_balance', label: 'Debt yield balance basis', source: { section: 'conventions', path: 'debt_yield_balance' }, format: 'text' },
  { name: 'net_cash_flow', label: 'Net Cash Flow', source: { section: 'noi_model', path: 'net_cash_flow' }, format: 'currency' },
  { name: 'opening_balance', label: 'Opening Balance', source: { section: 'debt_structure', path: 'opening_balance' }, format: 'currency' },
  { name: 'amortizing_sizing_annual_debt_service', label: 'Amortizing Sizing Annual DS', source: { section: 'debt_structure', path: 'amortizing_sizing_annual_debt_service' }, format: 'currency' },
];
