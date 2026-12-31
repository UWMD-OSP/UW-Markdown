// Generic .uw.md → ExcelJS workbook converter.
//
// All asset-class-specific layout decisions (which inputs become named ranges,
// which formulas appear, how the operating statement is shaped) live in the
// per-asset-class layout module, selected by `frontmatter.asset_class` via the
// layout registry. This file is the engine.
//
// Calc-integrity rule: derived-metric formulas reference workbook-scope named
// ranges that resolve to the same values `evaluateCalc()` reads, so Excel and
// the calc engine produce identical numbers. Income deductions carry sign:-1 so
// `EGI = SUM(income lines)` foots to the stored effective_gross_income, and
// `NOI = EGI − total opex` foots to the stored net_operating_income.

import ExcelJS from 'exceljs';
import { warnStatementOmissions } from './omitted-amounts.js';
import { writeCustomCalculations, type ToWorkbookOptions } from './custom-calculations.js';
import {
  blockPayload,
  CalcError,
  evaluate,
  evaluateCalc,
  emitCalcExcelFormula,
  ExcelEmitError,
  getExprDependencies,
  parseExpression,
  resolveSectionBlock,
} from '@uwmd/core';
import type { ParsedUWFile, CalcEvaluationContext, ModuleCalcDecl, UWBlock } from '@uwmd/core';
import {
  buildDerivedMetrics,
  coverageInputs,
  statementExpenses,
  excelFormatFor,
  SUBTOTAL_RANGES,
  SUBTOTAL_STATUS,
  type WorkbookLayout,
  type NamedInput,
  type DerivedMetric,
} from './layout.js';
import { buildMixedUseNamedRangeMap, mixedUseName } from './mixed-use.js';
import { writeCapitalStackSheet } from './capital-stack.js';
import { getLayoutForAssetClass, SUPPORTED_ASSET_CLASSES } from './layouts.js';
import { buildWorkbookContract, writeMcpSheet } from './mcpSheet.js';

/** Thrown when no workbook layout is registered for the deal's asset class. */
export class UnsupportedAssetClassError extends Error {
  readonly asset_class: string;
  constructor(asset_class: string) {
    super(
      `No workbook layout for asset_class "${asset_class}". Supported: ${SUPPORTED_ASSET_CLASSES.join(', ')}.`,
    );
    this.name = 'UnsupportedAssetClassError';
    this.asset_class = asset_class;
  }
}

// Excel number formats keyed by the layout's `format` discriminator.
const NUMBER_FORMATS: Record<string, string> = {
  decimal: '#,##0.00',
  currency: '$#,##0',
  percent:  '0.00%',
  ratio:    '0.00"x"',
  count:    '#,##0',
  text:     '@',
};

function fmtFor(kind: string): string {
  return NUMBER_FORMATS[kind] ?? '#,##0';
}

function colLetter(col: number): string {
  let n = col;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function abs(sheet: string, row: number, col: number): string {
  const needsQuotes = /[^A-Za-z0-9_]/.test(sheet);
  const sheetRef = needsQuotes ? `'${sheet.replace(/'/g, "''")}'` : sheet;
  return `${sheetRef}!$${colLetter(col)}$${row}`;
}

// ─── Section selection (Protocol §VIII.2, RFC 0066) ──────────────────────────
//
// Named inputs are read from the block the calc engine reads: the pack's
// declared role, then RFC 0040's generic order. A section with no selectable
// block is a refusal. It is written as an explicit #VALUE! (§VIII.2c's
// invalid-identity value) and never left blank, because Excel reads a blank as
// zero. A metric whose own selection refuses shows #VALUE! where the calc
// engine reports ok: false. Each named input stands for one block, so a metric
// that would read a different block than its input refuses the export instead.

type SectionRead = { block: UWBlock | null } | { refused: string };
type Refusal = { refused: string };
type DeclaredRoles = NonNullable<ModuleCalcDecl['section_roles']>;

function refusalOf(e: unknown): Refusal {
  if (e instanceof CalcError) return { refused: `${e.proto.code}: ${e.proto.message}` };
  throw e;
}

/** The sections a calculation reads, by the head of each dotted dependency. */
function sectionsRead(parsed: ParsedUWFile, decl: ModuleCalcDecl): string[] {
  // A ternary reads its test and only its selected branch. In particular, a
  // stated year-1 cash flow does not read an ambiguous debt_structure fallback.
  const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };
  const deps = new Set<string>();
  const collect = (expr: ReturnType<typeof parseExpression>): void => {
    if (expr.kind === 'cond') {
      collect(expr.test);
      // Resolve only the test's section choices, so an unused branch can refuse
      // without blocking a metric computed from the selected branch.
      const variants: Record<string, string> = {};
      for (const dep of getExprDependencies(expr.test)) {
        const section = dep.split('.')[0]!;
        const block = resolveSectionBlock(parsed, section, { sectionRoles: decl.section_roles });
        if (block?.annotation.variant) variants[section] = block.annotation.variant;
      }
      const test = evaluate(expr.test, { ...ctx, sectionVariants: variants });
      if (test === true) collect(expr.consequent);
      else if (test === false) collect(expr.else);
      return;
    }
    if (expr.kind === 'binary') { collect(expr.left); collect(expr.right); return; }
    if (expr.kind === 'unary') { collect(expr.operand); return; }
    if (expr.kind === 'call') { expr.args.forEach(collect); return; }
    for (const dep of getExprDependencies(expr)) deps.add(dep);
  };
  collect(parseExpression(decl.formula));
  const heads = [...deps]
    .map((dep) => dep.split('.')[0]!)
    .filter((head) => Object.hasOwn(parsed.sections, head));
  return [...new Set(heads)];
}

class SectionReader {
  private readonly cache = new Map<string, SectionRead>();
  private readonly roles: DeclaredRoles;

  constructor(private readonly parsed: ParsedUWFile, decls: readonly ModuleCalcDecl[]) {
    const declared = new Map<string, Set<string>>();
    for (const decl of decls) {
      for (const [section, role] of Object.entries(decl.section_roles ?? {})) {
        declared.set(section, (declared.get(section) ?? new Set()).add(role));
      }
    }
    const roles: Record<string, string> = {};
    for (const [section, set] of declared) {
      if (set.size > 1) {
        throw new ExcelEmitError(
          'EXCEL-EMIT-PATH',
          `Pack calculations declare different roles for ${section} (${[...set].sort().join(', ')}); one workbook input cannot stand for both.`,
        );
      }
      roles[section] = [...set][0]!;
    }
    this.roles = roles as DeclaredRoles;
  }

  read(section: string): SectionRead {
    let read = this.cache.get(section);
    if (!read) {
      try {
        read = { block: resolveSectionBlock(this.parsed, section, { sectionRoles: this.roles }) };
      } catch (e) {
        read = refusalOf(e);
      }
      this.cache.set(section, read);
    }
    return read;
  }

  /**
   * The selected block's user payload, as evaluateCalc reads it (the block
   * minus its reserved members); a missing section reads as empty.
   */
  content(section: string): { content: Record<string, unknown> } | Refusal {
    const read = this.read(section);
    if ('refused' in read) return read;
    const payload = read.block ? blockPayload(read.block) : undefined;
    return { content: (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown> };
  }

  number(section: string, path: string): number | null | Refusal {
    // Use the evaluator's path traversal (including Y1), without quantization.
    const read = this.read(section);
    if ('refused' in read) return read;
    const sectionVariants = read.block?.annotation.variant ? { [section]: read.block.annotation.variant } : {};
    try {
      const v = evaluate(parseExpression(`${section}.${path}`), { parsed: this.parsed, prior_results: {}, locale: 'en-US', sectionVariants });
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    } catch (e) {
      return refusalOf(e);
    }
  }

  /** A stated string at a path (an enum such as `dc_power.billing`); null when absent or not a string. */
  text(section: string, path: string): string | null | Refusal {
    if (section === 'conventions') {
      const value = (this.parsed.frontmatter.conventions as Record<string, unknown> | undefined)?.[path];
      return typeof value === 'string' ? value : null;
    }
    const read = this.read(section);
    if ('refused' in read) return read;
    const sectionVariants = read.block?.annotation.variant ? { [section]: read.block.annotation.variant } : {};
    try {
      const v = evaluate(parseExpression(`${section}.${path}`), { parsed: this.parsed, prior_results: {}, locale: 'en-US', sectionVariants });
      return typeof v === 'string' ? v : null;
    } catch (e) {
      return refusalOf(e);
    }
  }

  /**
   * Null when the workbook's formula for `decl` reads what evaluateCalc reads;
   * a refusal when evaluateCalc refuses one of its sections. Throws when the
   * calculation reads a block other than the one its named inputs hold.
   */
  metricRefusal(decl: ModuleCalcDecl): Refusal | null {
    let sections: string[];
    try { sections = sectionsRead(this.parsed, decl); }
    catch (e) { return refusalOf(e); }
    for (const section of sections) {
      let own: UWBlock | null;
      try {
        own = resolveSectionBlock(this.parsed, section, decl.section_roles ? { sectionRoles: decl.section_roles } : {});
      } catch (e) {
        return refusalOf(e);
      }
      const input = this.read(section);
      if ('refused' in input || input.block !== own) {
        throw new ExcelEmitError(
          'EXCEL-EMIT-PATH',
          `Calculation '${decl.id}' reads a different ${section} block than the workbook's named inputs; one input cannot stand for both.`,
        );
      }
    }
    return null;
  }
}

function writeInputValue(cell: ExcelJS.Cell, value: number | null | Refusal, sign = 1): void {
  if (value !== null && typeof value === 'object') {
    cell.value = { error: '#VALUE!' };
    cell.note = value.refused;
    return;
  }
  cell.value = value === null ? null : value * sign;
}

// ─── Sheet 1: Underwriting ───────────────────────────────────────────────────

/** Deal identity header (rows 1–5); callers add their content from row 7. */
function writeDealHeader(ws: ExcelJS.Worksheet, fm: ParsedUWFile['frontmatter']): void {
  ws.getCell('A1').value = fm.deal_name ?? fm.deal_id ?? '';
  ws.getCell('A1').font = { bold: true, size: 16 };
  ws.mergeCells('A1:B1');

  const addressLine = [fm.property_address, fm.city, fm.state, fm.zip]
    .filter((p) => typeof p === 'string' && p.length > 0)
    .join(', ');
  ws.getCell('A2').value = addressLine;
  ws.getCell('A2').font = { italic: true, color: { argb: 'FF666666' } };
  ws.mergeCells('A2:B2');

  ws.getCell('A3').value = 'Asset Class';
  ws.getCell('B3').value = fm.asset_class ?? '';
  ws.getCell('A4').value = 'Status';
  ws.getCell('B4').value = fm.status ?? '';
  ws.getCell('A5').value = 'Recommendation';
  ws.getCell('B5').value = fm.recommendation ?? '';
}

function writeUnderwritingSheet(
  wb: ExcelJS.Workbook,
  parsed: ParsedUWFile,
  reader: SectionReader,
  layout: WorkbookLayout,
  derivedMetrics: readonly DerivedMetric[],
): void {
  const ws = wb.addWorksheet('Underwriting');
  ws.columns = [{ width: 32 }, { width: 22 }];

  writeDealHeader(ws, parsed.frontmatter);

  let row = 7;
  ws.getCell(`A${row}`).value = 'Inputs';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  for (const input of layout.namedInputs) {
    writeNamedInputRow(wb, ws, reader, input, row);
    row++;
  }

  row++;
  ws.getCell(`A${row}`).value = 'Derived Metrics';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  const decls = new Map((layout.pack.calculations ?? []).map((decl) => [decl.id, decl as ModuleCalcDecl]));
  for (const metric of derivedMetrics) {
    const decl = decls.get(metric.id);
    writeDerivedMetricRow(ws, metric, row, decl ? reader.metricRefusal(decl) : null);
    row++;
  }
}

function writeNamedInputRow(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  reader: SectionReader,
  input: NamedInput,
  row: number,
): void {
  ws.getCell(`A${row}`).value = input.label;
  const valueCell = ws.getCell(`B${row}`);
  if (input.format === 'text') {
    const value = reader.text(input.source.section, input.source.path);
    if (value !== null && typeof value === 'object') {
      valueCell.value = { error: '#VALUE!' };
      valueCell.note = value.refused;
    } else valueCell.value = value;
  } else writeInputValue(valueCell, reader.number(input.source.section, input.source.path));
  valueCell.numFmt = fmtFor(input.format);
  wb.definedNames.add(abs(ws.name, row, 2), input.name);
}

function writeDerivedMetricRow(
  ws: ExcelJS.Worksheet,
  metric: DerivedMetric,
  row: number,
  refusal: Refusal | null = null,
  mixed = false,
): void {
  ws.getCell(`A${row}`).value = metric.label;
  const valueCell = ws.getCell(`B${row}`);
  if (refusal) {
    valueCell.value = { error: '#VALUE!' };
    valueCell.note = refusal.refused;
  } else {
    valueCell.value = { formula: metric.formula.replace(/^=/, ''), result: undefined };
  }
  const selector = ['dscr_noi', 'dscr_ncf'].includes(metric.id) ? 'dscr_debt_service'
    : ['debt_yield_noi', 'debt_yield_ncf'].includes(metric.id) ? 'debt_yield_balance' : undefined;
  valueCell.numFmt = selector ? (metric.format === 'ratio' ? '0.0000"x"' : '0.000000%') : fmtFor(metric.format);
  if (selector) {
    const name = mixed ? mixedUseName(`conventions.${selector}`) : selector;
    ws.getColumn(3).width = 26;
    ws.getCell(`C${row}`).value = { formula: `IF(${name}="","selector unavailable",${name})` };
  }
}

// ─── Sheet 2: Operating Statement ────────────────────────────────────────────

// Exact decimal comparison only selects a source-preserving fallback when
// binary addition disagrees (0.1 + 0.2 versus 0.3). It never supplies a financial
// result, rounds an input or establishes a reconciliation tolerance.
function decimalSumMatches(values: readonly number[], stated: number): boolean {
  const terms = [...values, -stated].map(value => {
    const [mantissa, exponent = '0'] = String(value).split('e');
    const [integer, fraction = ''] = mantissa!.split('.');
    return { coefficient: BigInt(`${integer}${fraction}`), scale: fraction.length - Number(exponent) };
  });
  const scale = Math.max(...terms.map(term => term.scale));
  return terms.reduce((sum, term) => sum + term.coefficient * 10n ** BigInt(scale - term.scale), 0n) === 0n;
}

/**
 * Write one statement subtotal in one of its three exporter forms: a live
 * formula, the stated source subtotal retained as an editable input, or `#N/A`
 * when the source subtotal is absent. The two non-formula forms carry a note and
 * the column-C status text that reverse import checks (#484).
 */
function writeSubtotalCell(
  ws: ExcelJS.Worksheet,
  cell: ExcelJS.Cell,
  value: number | null | Refusal,
  formula?: string,
  note?: string,
): void {
  if (value === null) {
    cell.value = { error: '#N/A' };
    cell.note = 'Source subtotal is absent; this workbook does not calculate a replacement for the missing pack input.';
  } else if (formula) cell.value = { formula, result: undefined };
  else writeInputValue(cell, value);
  if (!formula && typeof value === 'number') {
    cell.note = note ?? 'The original source subtotal is retained as an editable input. Detail edits do not update this aggregate; edit the subtotal explicitly.';
  }
  if (value === null || (!formula && typeof value === 'number')) {
    ws.getColumn(3).width = 64;
    const status = ws.getCell(cell.row, 3);
    status.value = value === null ? SUBTOTAL_STATUS.missing : SUBTOTAL_STATUS.retained;
    status.alignment = { wrapText: true };
  }
}

function writeOperatingStatementSheet(
  wb: ExcelJS.Workbook,
  reader: SectionReader,
  layout: WorkbookLayout,
  placement?: string,
): void {
  const ws = wb.addWorksheet('Operating Statement');
  const { operating, reserve } = statementExpenses(layout, placement);
  ws.columns = [{ width: 36 }, { width: 18 }];

  // A live subtotal must reproduce the source input read by the pack. When
  // no line detail is supplied, retain the stated subtotal as an input instead
  // of manufacturing a zero from SUM(blank cells). This is an export capability
  // check, not a new document-validation requirement.
  type Subtotal = { value: number | null | Refusal; live: boolean; note?: string };
  const retainedNote = 'The live binary formula does not exactly reproduce this stated subtotal. The original unrounded source input is retained; detail edits do not update this aggregate.';
  const subtotal = (group: 'income' | 'expenses', path: string, lines: readonly { path: string; sign?: 1 | -1 }[]): Subtotal => {
    const stated = reader.number('noi_model', path);
    let sum = 0;
    let hasDetail = false;
    const terms: number[] = [];
    for (const line of lines) {
      const value = reader.number('noi_model', `${group}.${line.path}`);
      if (typeof value === 'object' && value !== null) return { value, live: false };
      if (value !== null) hasDetail = true;
      const term = (value ?? 0) * (line.sign ?? 1);
      terms.push(term);
      sum += term;
    }
    if (typeof stated === 'number' && hasDetail && stated !== sum) {
      if (decimalSumMatches(terms, stated)) return { value: stated, live: false, note: retainedNote };
      throw new ExcelEmitError('EXCEL-EMIT-PATH',
        `The workbook reconstructs noi_model.${path} as ${sum}, but the selected source states ${stated}; the live statement cannot preserve calculation parity.`);
    }
    return { value: stated, live: hasDetail && typeof stated === 'number' };
  };
  const egi = subtotal('income', 'income.effective_gross_income', layout.incomeLines);
  const opex = subtotal('expenses', 'expenses.total_operating_expenses', operating);
  const statedNoi = reader.number('noi_model', 'net_operating_income');
  let liveNoi = typeof egi.value === 'number' && typeof opex.value === 'number' && typeof statedNoi === 'number';
  let noiNote: string | undefined;
  if (liveNoi && (egi.value as number) - (opex.value as number) !== statedNoi) {
    if (decimalSumMatches([egi.value as number, -(opex.value as number)], statedNoi as number)) {
      liveNoi = false;
      noiNote = retainedNote;
    } else {
      throw new ExcelEmitError('EXCEL-EMIT-PATH',
        'The workbook cannot reconstruct noi_model.net_operating_income from the selected source subtotals without changing its stated value.');
    }
  }
  const writeSubtotal = (cell: ExcelJS.Cell, value: number | null | Refusal, formula?: string, note?: string) =>
    writeSubtotalCell(ws, cell, value, formula, note);

  // Income block — deduction lines carry sign:-1 so the cell shows a negative
  // magnitude and the EGI SUM nets correctly.
  let row = 1;
  ws.getCell(`A${row}`).value = 'Income';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  const incomeFirst = row;
  for (const line of layout.incomeLines) {
    ws.getCell(`A${row}`).value = line.label;
    const valueCell = ws.getCell(`B${row}`);
    writeInputValue(valueCell, reader.number('noi_model', `income.${line.path}`), line.sign ?? 1);
    valueCell.numFmt = fmtFor('currency');
    if (line.name) wb.definedNames.add(abs(ws.name, row, 2), line.name);
    row++;
  }
  const incomeLast = row - 1;

  const egiRow = row;
  ws.getCell(`A${egiRow}`).value = 'Effective Gross Income';
  ws.getCell(`A${egiRow}`).font = { bold: true };
  const egiCell = ws.getCell(`B${egiRow}`);
  writeSubtotal(egiCell, egi.value, egi.live ? `SUM(B${incomeFirst}:B${incomeLast})` : undefined, egi.note);
  egiCell.numFmt = fmtFor('currency');
  egiCell.font = { bold: true };
  wb.definedNames.add(abs(ws.name, egiRow, 2), SUBTOTAL_RANGES.egi);
  row += 2;

  // Expenses block
  ws.getCell(`A${row}`).value = 'Operating Expenses';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  const opexFirst = row;
  for (const line of operating) {
    ws.getCell(`A${row}`).value = line.label;
    const valueCell = ws.getCell(`B${row}`);
    writeInputValue(valueCell, reader.number('noi_model', `expenses.${line.path}`));
    valueCell.numFmt = fmtFor('currency');
    if (line.name) wb.definedNames.add(abs(ws.name, row, 2), line.name);
    row++;
  }
  const opexLast = row - 1;

  const totalOpexRow = row;
  ws.getCell(`A${totalOpexRow}`).value = 'Total Operating Expenses';
  ws.getCell(`A${totalOpexRow}`).font = { bold: true };
  const totalOpexCell = ws.getCell(`B${totalOpexRow}`);
  writeSubtotal(totalOpexCell, opex.value, opex.live ? `SUM(B${opexFirst}:B${opexLast})` : undefined, opex.note);
  totalOpexCell.numFmt = fmtFor('currency');
  totalOpexCell.font = { bold: true };
  wb.definedNames.add(abs(ws.name, totalOpexRow, 2), SUBTOTAL_RANGES.opex);
  row += 2;

  const noiRow = row;
  ws.getCell(`A${noiRow}`).value = 'Net Operating Income';
  ws.getCell(`A${noiRow}`).font = { bold: true, size: 12 };
  const noiCell = ws.getCell(`B${noiRow}`);
  writeSubtotal(noiCell, statedNoi, liveNoi ? `B${egiRow}-B${totalOpexRow}` : undefined, noiNote);
  noiCell.numFmt = fmtFor('currency');
  noiCell.font = { bold: true, size: 12 };

  // The `noi` named range — referenced by every cap-rate / DSCR / debt-yield /
  // cash-on-cash formula on the Underwriting sheet.
  wb.definedNames.add(abs(ws.name, noiRow, 2), SUBTOTAL_RANGES.noi);
  if (reserve) {
    ws.getCell(`A${noiRow + 1}`).value = reserve.label;
    const cell = ws.getCell(`B${noiRow + 1}`);
    writeInputValue(cell, reader.number('noi_model', `expenses.${reserve.path}`));
    cell.numFmt = fmtFor('currency');
  }
}

// ─── Sheet 3: Pipeline Log ───────────────────────────────────────────────────

function writePipelineLogSheet(wb: ExcelJS.Workbook, parsed: ParsedUWFile): void {
  const ws = wb.addWorksheet('Pipeline Log');
  ws.columns = [
    { header: 'Timestamp', width: 24 },
    { header: 'Actor',     width: 22 },
    { header: 'Source',    width: 22 },
    { header: 'Version',   width: 10 },
    { header: 'Stage',     width: 18 },
    { header: 'Action',    width: 40 },
  ];
  ws.getRow(1).font = { bold: true };

  for (const block of parsed.pipeline_log) {
    const c = block.content as Record<string, unknown>;
    ws.addRow([
      block.meta.provenance?.timestamp ?? '',
      block.meta.provenance?.actor     ?? '',
      block.meta.provenance?.source    ?? '',
      block.meta.lifecycle?.revision   ?? '',
      typeof c.stage  === 'string' ? c.stage  : '',
      typeof c.action === 'string' ? c.action : '',
    ]);
  }
}

// ─── Mixed-use: per-component statements + consolidation (RFC 0019) ───────────
//
// A mixed-use property has no single operating statement. Each present component
// carries its own subtotals in the `components` section, so the workbook emits
// one footing statement per component (EGI − opex = NOI) plus a consolidation
// block whose SUM of component NOIs is the property NOI — the §3a footing
// invariant, live in the sheet. Derived metrics are emitted per deal: a metric
// whose component is absent from the document, or whose intensive lacks the
// user-supplied allocation, evaluates to null and is simply not written, so the
// rows track the calc engine exactly (RFC 0019 §4).

const MIXED_USE_PROPERTY_INPUTS: ReadonlyArray<{ label: string; path: string }> = [
  { label: 'Purchase Price', path: 'valuation.purchase_price' },
  { label: 'Underwritten Value', path: 'valuation.underwritten_value' },
  { label: 'Declared LTV Basis', path: 'debt_structure.ltv_basis' },
  { label: 'LTV Total Project Cost', path: 'sources_uses.total_project_cost' },
  { label: 'Loan Amount', path: 'debt_structure.loan_amount' },
  { label: 'Annual Debt Service', path: 'debt_structure.annual_debt_service' },
  ...coverageInputs.map(({ label, source }) => ({ label, path: `${source.section}.${source.path}` })),
  { label: 'Total Invested Equity', path: 'sources_uses.equity_metrics.equity_total' },
  { label: 'Year 1 Levered Cash Flow', path: 'dcf.annual_cash_flows.Y1.net_cash_flow_levered' },
];

function splitPath(path: string): { section: string; rest: string } {
  const dot = path.indexOf('.');
  return { section: path.slice(0, dot), rest: path.slice(dot + 1) };
}

function compNumber(comp: Record<string, unknown>, field: string): number | null {
  const v = comp[field];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Pack metrics that evaluate to a finite number for this specific deal. */
function buildMixedUseDerivedMetrics(
  parsed: ParsedUWFile,
  reader: SectionReader,
  layout: WorkbookLayout,
): DerivedMetric[] {
  const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };
  const namedRanges = buildMixedUseNamedRangeMap();
  const out: DerivedMetric[] = [];
  for (const decl of (layout.pack.calculations ?? []) as ModuleCalcDecl[]) {
    const r = evaluateCalc(decl, ctx);
    if (!r.ok || typeof r.value !== 'number' || !Number.isFinite(r.value)) continue;
    reader.metricRefusal(decl); // a metric evaluateCalc computed must read its inputs' blocks
    out.push({
      id: decl.id,
      label: decl.label,
      formula: `=${emitCalcExcelFormula({ ...decl, round_to: r.round_to }, { namedRanges })}`,
      format: excelFormatFor(decl.unit),
    });
  }
  return out;
}

function writeMixedUseUnderwritingSheet(
  wb: ExcelJS.Workbook,
  parsed: ParsedUWFile,
  reader: SectionReader,
  derivedMetrics: readonly DerivedMetric[],
): void {
  const ws = wb.addWorksheet('Underwriting');
  ws.columns = [{ width: 32 }, { width: 22 }];
  writeDealHeader(ws, parsed.frontmatter);

  let row = 7;
  ws.getCell(`A${row}`).value = 'Property Inputs';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  for (const input of MIXED_USE_PROPERTY_INPUTS) {
    const { section, rest } = splitPath(input.path);
    ws.getCell(`A${row}`).value = input.label;
    const cell = ws.getCell(`B${row}`);
    if (section === 'conventions' || input.path === 'debt_structure.ltv_basis') {
      const text = reader.text(section, rest);
      cell.value = typeof text === 'object' && text !== null ? { error: '#VALUE!' } : text;
      cell.numFmt = '@';
    }
    else { writeInputValue(cell, reader.number(section, rest)); cell.numFmt = fmtFor('currency'); }
    wb.definedNames.add(abs(ws.name, row, 2), mixedUseName(input.path));
    row++;
  }

  row++;
  ws.getCell(`A${row}`).value = 'Derived Metrics';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  for (const metric of derivedMetrics) {
    writeDerivedMetricRow(ws, metric, row, null, true);
    row++;
  }
}

function writeMixedUseOperatingStatement(
  wb: ExcelJS.Workbook,
  reader: SectionReader,
  layout: WorkbookLayout,
): void {
  const ws = wb.addWorksheet('Operating Statement');
  ws.columns = [{ width: 36 }, { width: 18 }];
  const read = reader.content('components');
  const components = 'refused' in read ? {} : read.content;
  const specs = layout.mixedUse?.components ?? [];

  let row = 1;
  const noiNames: string[] = [];

  for (const spec of specs) {
    const comp = components[spec.componentClass];
    if (!comp || typeof comp !== 'object') continue; // absent use → no block
    const c = comp as Record<string, unknown>;
    const cls = spec.componentClass;

    ws.getCell(`A${row}`).value = spec.label;
    ws.getCell(`A${row}`).font = { bold: true, size: 12 };
    ws.mergeCells(`A${row}:B${row}`);
    row++;

    const egiRow = row;
    ws.getCell(`A${row}`).value = 'Effective Gross Income';
    const egiCell = ws.getCell(`B${row}`);
    egiCell.value = compNumber(c, 'effective_gross_income');
    egiCell.numFmt = fmtFor('currency');
    // Named so a reverse import reads the stated inputs by name (#411).
    wb.definedNames.add(abs(ws.name, egiRow, 2), mixedUseName(`components.${cls}.effective_gross_income`));
    row++;

    const opexRow = row;
    ws.getCell(`A${row}`).value = '(Less) Operating Expenses';
    const opexCell = ws.getCell(`B${row}`);
    const opex = compNumber(c, 'operating_expenses');
    opexCell.value = opex === null ? null : -opex; // signed deduction, foots the SUM
    opexCell.numFmt = fmtFor('currency');
    wb.definedNames.add(abs(ws.name, opexRow, 2), mixedUseName(`components.${cls}.operating_expenses`));
    row++;

    // NOI foots as a live formula; its named range is what the pack's NOI-share
    // and cap-rate formulas read, and what the consolidation SUM adds.
    const noiRow = row;
    ws.getCell(`A${row}`).value = 'Net Operating Income';
    ws.getCell(`A${row}`).font = { bold: true };
    const noiCell = ws.getCell(`B${row}`);
    noiCell.value = { formula: `SUM(B${egiRow}:B${opexRow})`, result: undefined };
    noiCell.numFmt = fmtFor('currency');
    noiCell.font = { bold: true };
    const noiName = mixedUseName(`components.${cls}.net_operating_income`);
    wb.definedNames.add(abs(ws.name, noiRow, 2), noiName);
    noiNames.push(noiName);
    row++;

    // Operating-business intermediate, surfaced per component, never blended.
    if (spec.intermediate) {
      const v = compNumber(c, spec.intermediate.field);
      if (v !== null) {
        ws.getCell(`A${row}`).value = spec.intermediate.label;
        const cell = ws.getCell(`B${row}`);
        cell.value = v;
        cell.numFmt = fmtFor('currency');
        wb.definedNames.add(
          abs(ws.name, row, 2),
          mixedUseName(`components.${cls}.${spec.intermediate.field}`),
        );
        row++;
      }
    }

    // Allocation and the intensive denominator gate the price-per metrics.
    const alloc = compNumber(c, 'allocation_pct');
    if (alloc !== null) {
      ws.getCell(`A${row}`).value = 'Allocation %';
      const cell = ws.getCell(`B${row}`);
      cell.value = alloc;
      cell.numFmt = fmtFor('percent');
      wb.definedNames.add(abs(ws.name, row, 2), mixedUseName(`components.${cls}.allocation_pct`));
      row++;
    }
    if (spec.denom) {
      const v = compNumber(c, spec.denom.field);
      if (v !== null) {
        ws.getCell(`A${row}`).value = spec.denom.label;
        const cell = ws.getCell(`B${row}`);
        cell.value = v;
        cell.numFmt = fmtFor('count');
        wb.definedNames.add(
          abs(ws.name, row, 2),
          mixedUseName(`components.${cls}.${spec.denom.field}`),
        );
        row++;
      }
    }

    row++; // blank spacer between component blocks
  }

  // Consolidation — the §3a foot: property NOI is the sum of component NOIs.
  ws.getCell(`A${row}`).value = 'Consolidated';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  ws.mergeCells(`A${row}:B${row}`);
  row++;

  ws.getCell(`A${row}`).value = 'Property Net Operating Income';
  ws.getCell(`A${row}`).font = { bold: true, size: 12 };
  const propNoi = ws.getCell(`B${row}`);
  if ('refused' in read) writeInputValue(propNoi, read);
  else if (noiNames.length > 0) propNoi.value = { formula: noiNames.join('+'), result: undefined };
  // No component block to consolidate: an empty formula is not a workbook
  // formula, so state the source NOI the single-statement way (#484).
  else writeSubtotalCell(ws, propNoi, reader.number('noi_model', 'net_operating_income'));
  propNoi.numFmt = fmtFor('currency');
  propNoi.font = { bold: true, size: 12 };
  wb.definedNames.add(abs(ws.name, row, 2), mixedUseName('noi_model.net_operating_income'));
}

async function toMixedUseWorkbook(
  parsed: ParsedUWFile,
  layout: WorkbookLayout,
  options: ToWorkbookOptions,
): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = '@uwmd/excel';
  wb.created = new Date();

  const reader = new SectionReader(parsed, (layout.pack.calculations ?? []) as ModuleCalcDecl[]);
  const derivedMetrics = buildMixedUseDerivedMetrics(parsed, reader, layout);
  writeMixedUseUnderwritingSheet(wb, parsed, reader, derivedMetrics);
  writeMixedUseOperatingStatement(wb, reader, layout);
  // After the operating statement, so the NOI named range its inputs reference
  // exists. No-op for a document without a `capital_stack` section (RFC 0026).
  writeCapitalStackSheet(wb, parsed);
  writePipelineLogSheet(wb, parsed);
  writeCustomCalculations(wb, parsed, options);
  writeMcpSheet(wb, await buildWorkbookContract(parsed, layout));

  warnWorkbookOmissions(reader, layout);
  return wb;
}

/** Check only the statement blocks this layout presents, after input selection. */
function warnWorkbookOmissions(reader: SectionReader, layout: WorkbookLayout): void {
  const read = reader.content('noi_model');
  const statements = 'refused' in read ? [] : [{ content: read.content, path: 'noi_model', printed: [
    ...layout.incomeLines.map(line => `income.${line.path}`),
    ...layout.expenseLines.map(line => `expenses.${line.path}`),
  ] }];
  if (layout.mixedUse) {
    const components = reader.content('components');
    // Presented components in workbook order, then those the workbook leaves out.
    const presented = layout.mixedUse.components.map(spec => spec.componentClass);
    if (!('refused' in components)) for (const name of new Set([...presented, ...Object.keys(components.content)])) {
      const content = components.content[name];
      if (content && typeof content === 'object' && !Array.isArray(content)) {
        statements.push({ content: content as Record<string, unknown>, path: `components.${name}`, printed: [] });
      }
    }
  }
  warnStatementOmissions(statements);
}

// ─── Public entry point ──────────────────────────────────────────────────────

export async function toWorkbook(parsed: ParsedUWFile, options: ToWorkbookOptions = {}): Promise<ExcelJS.Workbook> {
  const assetClass = String(parsed.frontmatter.asset_class ?? '');
  let layout = getLayoutForAssetClass(assetClass);
  if (!layout) throw new UnsupportedAssetClassError(assetClass);

  // Mixed-use has a fundamentally different workbook shape (per-component
  // statements), so it takes its own builder rather than the single-statement
  // engine below.
  if (layout.mixedUse) return toMixedUseWorkbook(parsed, layout, options);

  const derivedMetrics = buildDerivedMetrics(layout, parsed.frontmatter.currency_code);
  const reader = new SectionReader(parsed, (layout.pack.calculations ?? []) as ModuleCalcDecl[]);
  if (layout.incomeLines.some(line => line.optional)) {
    const source = reader.content('noi_model');
    layout = { ...layout, incomeLines: layout.incomeLines.filter(line => {
      if (!line.optional || 'refused' in source) return true;
      let value: unknown = source.content.income;
      for (const segment of line.path.split('.')) {
        if (!value || typeof value !== 'object' || !Object.hasOwn(value, segment)) return false;
        value = (value as Record<string, unknown>)[segment];
      }
      return true;
    }) };
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = '@uwmd/excel';
  wb.created = new Date();

  writeUnderwritingSheet(wb, parsed, reader, layout, derivedMetrics);
  writeOperatingStatementSheet(wb, reader, layout, parsed.frontmatter.conventions?.reserves_placement);
  // After the operating statement, so the NOI named range its inputs reference
  // exists. No-op for a document without a `capital_stack` section (RFC 0026).
  writeCapitalStackSheet(wb, parsed);
  writePipelineLogSheet(wb, parsed);
  // Last: the machine-readable contract (identity, producing pack, source
  // digest, metric dictionary, sibling representations, assurance boundary).
  writeCustomCalculations(wb, parsed, options);
  writeMcpSheet(wb, await buildWorkbookContract(parsed, layout));

  warnWorkbookOmissions(reader, layout);
  return wb;
}
