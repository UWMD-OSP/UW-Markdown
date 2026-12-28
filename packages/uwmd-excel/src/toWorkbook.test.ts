import { evaluateExcelFormula, isXlError } from '../../../test/excel-formula.mjs';
import { bindRecordDecimal } from '@uwmd/verify';
// Workbook conversion + calc-integrity tests across all supported asset classes.
//
// The headline contract: every derived-metric formula in the workbook, when
// evaluated against the workbook's own named-range values, equals what
// `evaluateCalc()` produces against the same .uw.md — to 6 decimals. This is the
// Excel↔evaluator parity invariant. The operating statement is also checked to
// FOOT: signed income lines sum to the stored EGI, expense lines sum to the
// stored opex, and EGI − opex equals the stored NOI. (An earlier version summed
// income without signs, double-counting vacancy; that test only checked formula
// text, not results, so it missed the bug. This one computes results.)

import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import ExcelJS from 'exceljs';
import {
  blockPayload,
  parseUWFile,
  evaluateCalc,
  emitExcelFormula,
  quantizeDecimal,
  resolveRoundTo,
} from '@uwmd/core';
import type { CalcEvaluationContext, UWBlock } from '@uwmd/core';
import { toWorkbook, UnsupportedAssetClassError } from './toWorkbook.js';
import { buildNamedRangeMap, SUBTOTAL_RANGES } from './layout.js';
import type { WorkbookLayout } from './layout.js';
import { MULTIFAMILY_LAYOUT } from './multifamily.js';
import { OFFICE_LAYOUT } from './office.js';
import { RETAIL_LAYOUT } from './retail.js';
import { INDUSTRIAL_LAYOUT } from './industrial.js';
import { SELF_STORAGE_LAYOUT } from './self-storage.js';
import { HOSPITALITY_LAYOUT } from './hospitality.js';
import { SENIOR_HOUSING_LAYOUT } from './senior-housing.js';
import { STUDENT_HOUSING_LAYOUT } from './student-housing.js';
import { LAND_LAYOUT } from './land.js';
import { DATA_CENTER_LAYOUT } from './data-center.js';
import { MANUFACTURED_HOUSING_LAYOUT } from './manufactured-housing.js';
import {
  MIXED_USE_LAYOUT,
  MIXED_USE_COMPONENT_SPECS,
  buildMixedUseNamedRangeMap,
  mixedUseName,
} from './mixed-use.js';
import { getLayoutForAssetClass, SUPPORTED_ASSET_CLASSES } from './layouts.js';

/**
 * A deliberately synthetic asset class that is not — and must never become — a
 * member of the `AssetClass` union, so the "no layout for this class" tests stay
 * valid once every real class ships a workbook layout.
 */
const UNREGISTERED_CLASS = '__unregistered_test_class__';


// Evaluate only the emitted arithmetic/IF subset used by these pack tests.
// A blank named cell is represented by null; Excel distinguishes blank from 0.
function excelValue(formula: string): number | null {
  const expression = formula.replaceAll('<>""', '!==null').replaceAll('=""', '===null').replaceAll('""', 'null').replace(/(?<![<>=!])=(?!=)/g, '===');
  expect(/^[\d. +\-*/(),!=>nullIFORROUND]+$/.test(expression.replace(/"(actual|amortizing-constant|loan-at-close|balance-at-period)"/g, '0').replaceAll('"purchase-price"', '0').replaceAll('"underwritten-value"', '0').replaceAll('"total-project-cost"', '0')), expression).toBe(true);
  // eslint-disable-next-line no-new-func
  return new Function('IF', 'OR', 'ROUND', `return (${expression});`)(
    (test: boolean, yes: number | null, no: number | null) => test ? yes : no,
    (...tests: boolean[]) => tests.some(Boolean),
    quantizeDecimal,
  ) as number | null;
}

const EXAMPLES = resolve(__dirname, '../../../examples');

const CASES: ReadonlyArray<{ file: string; layout: WorkbookLayout }> = [
  { file: 'Parkview-Apts-Glendale-AZ.uwx.md', layout: MULTIFAMILY_LAYOUT },
  // The RFC 0026 worked example: a multifamily deal financed by a four-layer
  // stack. It runs the standard multifamily suite here; its Capital Stack
  // sheet is asserted separately below.
  { file: 'Agave-Court-Apts-Scottsdale-AZ.uwx.md', layout: MULTIFAMILY_LAYOUT },
  { file: 'Riverside-Office-Phoenix-AZ.uwx.md', layout: OFFICE_LAYOUT },
  { file: 'Cactus-Crossing-Retail-Mesa-AZ.uwx.md', layout: RETAIL_LAYOUT },
  { file: 'Ironwood-Logistics-Industrial-Tolleson-AZ.uwx.md', layout: INDUSTRIAL_LAYOUT },
  { file: 'Sonoran-Self-Storage-Peoria-AZ.uwx.md', layout: SELF_STORAGE_LAYOUT },
  { file: 'Saguaro-Select-Hotel-Tempe-AZ.uwx.md', layout: HOSPITALITY_LAYOUT },
  { file: 'Ocotillo-Senior-Living-Chandler-AZ.uwx.md', layout: SENIOR_HOUSING_LAYOUT },
  { file: 'Mill-Ave-Commons-Student-Tempe-AZ.uwx.md', layout: STUDENT_HOUSING_LAYOUT },
  { file: 'Sundance-Ranch-Land-Buckeye-AZ.uwx.md', layout: LAND_LAYOUT },
];

async function roundTrip(file: string): Promise<ExcelJS.Workbook> {
  const raw = await readFile(resolve(EXAMPLES, file), 'utf8');
  const parsed = parseUWFile(raw);
  const wb = await toWorkbook(parsed);
  const buf = await wb.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buf as ArrayBuffer);
  return reloaded;
}

function cellAt(wb: ExcelJS.Workbook, address: string): ExcelJS.Cell | null {
  const bang = address.lastIndexOf('!');
  if (bang < 0) return null;
  let sheetName = address.slice(0, bang);
  const ref = address.slice(bang + 1);
  if (sheetName.startsWith("'") && sheetName.endsWith("'")) {
    sheetName = sheetName.slice(1, -1).replace(/''/g, "'");
  }
  const ws = wb.getWorksheet(sheetName);
  return ws ? ws.getCell(ref) : null;
}

function namedScalar(wb: ExcelJS.Workbook, name: string): number | string | null {
  const ranges = wb.definedNames.getRanges(name);
  if (!ranges.ranges.length) return null;
  const cell = cellAt(wb, ranges.ranges[0]);
  const v = cell?.value;
  return typeof v === 'number' || typeof v === 'string' ? v : null;
}

function checkCoverageFormula(wb: ExcelJS.Workbook, decl: { id: string; label: string },
  values: Record<string, number | string | null>, expected: unknown): boolean {
  if (!['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf'].includes(decl.id)) return false;
  const sheet = wb.getWorksheet('Underwriting')!;
  const formula = sheet.getCell(`B${rowByLabel(sheet).get(decl.label)}`).formula;
  const value = evaluateExcelFormula(formula, values);
  expect(isXlError(value) && value.error === '#N/A' ? null : value, decl.id).toBe(expected);
  return true;
}

function namedNumber(wb: ExcelJS.Workbook, name: string): number | null {
  const value = namedScalar(wb, name);
  return typeof value === 'number' ? value : null;
}

function rowByLabel(ws: ExcelJS.Worksheet): Map<string, number> {
  const m = new Map<string, number>();
  ws.eachRow((row, idx) => {
    const v = row.getCell(1).value;
    if (typeof v === 'string') m.set(v, idx);
  });
  return m;
}

describe('layout registry', () => {
  it('supports the registered workbook-layout classes', () => {
    expect([...SUPPORTED_ASSET_CLASSES].sort()).toEqual([
      'data_center',
      'hospitality',
      'industrial',
      'land',
      'manufactured_housing',
      'mixed_use',
      'multifamily',
      'office',
      'retail',
      'self_storage',
      'senior_housing',
      'student_housing',
    ]);
  });

  it('returns null for an unregistered class', () => {
    expect(getLayoutForAssetClass(UNREGISTERED_CLASS)).toBeNull();
  });

  it('toWorkbook throws UnsupportedAssetClassError for an unregistered class', async () => {
    const parsed = parseUWFile(
      [
        '---',
        "uw_version: \"3.0\"",
        'deal_id: "x"',
        'deal_name: "X"',
        `asset_class: "${UNREGISTERED_CLASS}"`,
        '---',
        '# X',
      ].join('\n'),
    );
    await expect(toWorkbook(parsed)).rejects.toBeInstanceOf(UnsupportedAssetClassError);
  });
});

// The office example states additional income excluded from its EGI. Its
// refusal and synthetic footing/round-trip coverage live in office.test.ts.
for (const { file, layout } of CASES.filter(({ layout }) => layout.assetClass !== 'office')) {
  describe(`toWorkbook — ${layout.assetClass} (${file})`, () => {
    it('writes every named input as a named range holding the stored value', async () => {
      const wb = await roundTrip(file);
      const raw = await readFile(resolve(EXAMPLES, file), 'utf8');
      const parsed = parseUWFile(raw);

      for (const input of layout.namedInputs) {
        const sec = parsed.sections[input.source.section] as { content: Record<string, unknown> };
        let cur: unknown = input.source.section === 'conventions' ? parsed.frontmatter.conventions : sec?.content;
        for (const p of input.source.path.split('.')) {
          cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[p] : undefined;
        }
        // The shared income-class pack definition binds the stated year-1 leveraged flow.
        // Select its year label independently of array ordering; this is an
        // input oracle, not a calculation of the cash-on-cash return.
        if (input.name === 'levered_cash_flow_y1') {
          const flows = sec?.content['annual_cash_flows'] as Record<string, unknown>[] | undefined;
          cur = flows?.find((row) => row['year'] === 1)?.['net_cash_flow_levered'];
        }
        const expected = typeof cur === 'number' || typeof cur === 'string' ? cur : null;
        expect(namedScalar(wb, input.name), `${input.name}`).toBe(expected);
      }
    });

    it('operating statement foots: signed income → EGI, expenses → opex, EGI − opex → NOI', async () => {
      const wb = await roundTrip(file);
      const raw = await readFile(resolve(EXAMPLES, file), 'utf8');
      const parsed = parseUWFile(raw);
      const noi = (parsed.sections['noi_model'] as { content: Record<string, unknown> }).content;
      const income = noi['income'] as Record<string, number>;
      const expenses = noi['expenses'] as Record<string, number>;
      const storedEGI = income['effective_gross_income'];
      const storedOpex = expenses['total_operating_expenses'];
      const storedNOI = noi['net_operating_income'] as number;

      const ws = wb.getWorksheet('Operating Statement')!;
      const labelToRow = rowByLabel(ws);

      // income line cells (already signed by the engine) sum to stored EGI
      let incomeSum = 0;
      for (const line of layout.incomeLines) {
        const row = labelToRow.get(line.label);
        expect(row, `${line.label} row`).toBeTruthy();
        const v = ws.getCell(`B${row}`).value;
        expect(typeof v).toBe('number');
        incomeSum += v as number;
      }
      expect(incomeSum).toBeCloseTo(storedEGI, 6);

      let opexSum = 0;
      for (const line of layout.expenseLines) {
        const row = labelToRow.get(line.label);
        expect(row, `${line.label} row`).toBeTruthy();
        const v = ws.getCell(`B${row}`).value;
        expect(typeof v).toBe('number');
        opexSum += v as number;
      }
      expect(opexSum).toBeCloseTo(storedOpex, 6);

      // the footing invariant the converter relies on for parity
      expect(storedEGI - storedOpex).toBeCloseTo(storedNOI, 6);
    });

    it('every derived metric matches evaluateCalc exactly (Excel↔evaluator parity)', async () => {
      const wb = await roundTrip(file);
      const raw = await readFile(resolve(EXAMPLES, file), 'utf8');
      const parsed = parseUWFile(raw);
      const noi = (parsed.sections['noi_model'] as { content: Record<string, unknown> }).content;
      const income = noi['income'] as Record<string, number>;
      const expenses = noi['expenses'] as Record<string, number>;

      // values keyed by named-range name: inputs read from the workbook,
      // subtotals from the (footing) stored values.
      const values: Record<string, number | string | null> = {};
      for (const input of layout.namedInputs) {
        const n = input.format === 'text' ? namedScalar(wb, input.name) : namedNumber(wb, input.name);
        if (input.name === 'hotel_metrics_market_revpar' || input.name.startsWith('hotel_brand_') || input.name.startsWith('hotel_food_beverage_')) expect(n, `${input.name} absent in this example`).toBeNull();
        else if (input.source.section !== 'conventions' && !['net_cash_flow', 'opening_balance', 'amortizing_sizing_annual_debt_service', 'levered_cash_flow_y1', 'equity_total', 'underwritten_value', 'ltv_basis', 'ltv_total_project_cost', 'rent_collected', 'economic_potential'].includes(input.name)) expect(n, `${input.name} resolved`).not.toBeNull();
        values[input.name] = n;
      }
      for (const line of layout.incomeLines) {
        if (line.name) {
          const n = namedNumber(wb, line.name);
          expect(n, `${line.name} resolved`).not.toBeNull();
          values[line.name] = n as number;
        }
      }
      values[SUBTOTAL_RANGES.egi] = income['effective_gross_income'];
      values[SUBTOTAL_RANGES.opex] = expenses['total_operating_expenses'];
      values[SUBTOTAL_RANGES.noi] = noi['net_operating_income'] as number;

      const map = buildNamedRangeMap(layout);
      const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };

      for (const decl of layout.pack.calculations ?? []) {
        const direct = evaluateCalc(decl, ctx);
        expect(direct.ok, `${decl.id} evaluateCalc`).toBe(true);
        if (decl.id === 'ltv' && direct.value === null) {
          expect(namedNumber(wb, 'ltv_basis')).toBeNull();
          continue;
        }

        if (checkCoverageFormula(wb, decl, values, direct.value)) continue;
        let formula = emitExcelFormula(decl.formula, { namedRanges: map });
        for (const name of Object.keys(values)) {
          formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), JSON.stringify(values[name]));
        }
        const excelLike = excelValue(formula);
        // Excel's cell holds ROUND(expr, round_to) because the emitter wraps it
        // (§VIII.5), so the simulated result is quantized the same way. Parity is
        // then *exact* rather than approximate: one identical rounding rule on
        // both sides, which is the whole point of having a quantization boundary.
        const excelCell = excelLike === null ? null : quantizeDecimal(excelLike, resolveRoundTo(decl));
        expect(excelCell, decl.id).toBe(direct.value as number);
      }
    });

    it('writes a Pipeline Log sheet with one row per pipeline_log entry', async () => {
      const wb = await roundTrip(file);
      const raw = await readFile(resolve(EXAMPLES, file), 'utf8');
      const parsed = parseUWFile(raw);
      const ws = wb.getWorksheet('Pipeline Log')!;
      expect(ws.rowCount).toBe(1 + parsed.pipeline_log.length);
    });
  });
}

// ─── Format §4.5 — gross_potential_rent is an object ─────────────────────────
//
// §4.5 states `noi_model.income.gross_potential_rent` as `{ value, source,
// per_unit_monthly, per_sqft_annually, rationale }`. A layout line on the bare
// path reads the object, so the cell is written empty and EGI stops footing.
// The office layout and the Riverside example both stated a scalar, so the
// footing test above passed while a template-shaped office document lost its
// GPR. These pin the layout side and the example side independently.

describe('toWorkbook — gross_potential_rent read as the §4.5 object', () => {
  it('every layout GPR line reads the object value, never the object', () => {
    for (const { layout } of CASES) {
      const gpr = layout.incomeLines.find((l) => l.path.split('.')[0] === 'gross_potential_rent');
      if (gpr) expect(gpr.path, layout.assetClass).toBe('gross_potential_rent.value');
    }
  });

  it('every worked example that states noi_model GPR states the object', async () => {
    for (const { file } of CASES) {
      const parsed = parseUWFile(await readFile(resolve(EXAMPLES, file), 'utf8'));
      const income = (parsed.sections['noi_model'] as { content: Record<string, unknown> } | undefined)
        ?.content['income'] as Record<string, unknown> | undefined;
      if (income?.['gross_potential_rent'] === undefined) continue;
      expect(income['gross_potential_rent'], file).toMatchObject({ value: expect.any(Number) });
    }
  });

  it('the office workbook GPR cell holds the numeric value and EGI foots', async () => {
    const file = 'Riverside-Office-Phoenix-AZ.uwx.md';
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, file), 'utf8'));
    const income = (parsed.sections['noi_model'] as { content: Record<string, unknown> }).content[
      'income'
    ] as Record<string, unknown>;
    expect(income['gross_potential_rent']).toMatchObject({ value: 935000, source: 'market' });

    // Exercise the same rent/vacancy statement without the two additional
    // members; the authored example's contradictory totals must refuse export.
    delete income['expense_reimbursements'];
    delete income['other_income'];
    const generated = await toWorkbook(parsed);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await generated.xlsx.writeBuffer());
    const ws = wb.getWorksheet('Operating Statement')!;
    const rows = rowByLabel(ws);
    const gprCell = ws.getCell(`B${rows.get('Gross Potential Rent')}`).value;
    const vacancyCell = ws.getCell(`B${rows.get('(Less) Vacancy Loss')}`).value;
    expect(gprCell).toBe(935000);
    expect(vacancyCell).toBe(-252450);
    expect((gprCell as number) + (vacancyCell as number)).toBe(income['effective_gross_income']);
  });
});

// ─── Capital stack (RFC 0026) — the worked example gains the sheet ───────────
//
// The sheet's formula-level behavior is covered by capital-stack.test.ts; this
// asserts the example deal actually carries it (and that its stack-less peers
// do not), so the worked example cannot drift away from the feature it exists
// to demonstrate.

describe('toWorkbook — capital stack on the worked example', () => {
  it('the RFC 0026 example workbook carries a Capital Stack sheet with a verified-shape verdict', async () => {
    const wb = await roundTrip('Agave-Court-Apts-Scottsdale-AZ.uwx.md');
    const ws = wb.getWorksheet('Capital Stack');
    expect(ws).toBeTruthy();
    const labels = new Map<string, number>();
    ws!.eachRow((row, idx) => {
      const v = row.getCell(1).value;
      if (typeof v === 'string') labels.set(v, idx);
    });
    // one row per tranche, the SUM total, and the live verdict
    for (const label of ['senior', 'mezz', 'pref', 'common', 'Total Capitalization', 'Verdict']) {
      expect(labels.has(label), label).toBe(true);
    }
  });

  it('a stack-less example produces no Capital Stack sheet', async () => {
    const wb = await roundTrip('Parkview-Apts-Glendale-AZ.uwx.md');
    expect(wb.getWorksheet('Capital Stack')).toBeUndefined();
  });
});

// ─── Mixed-use (RFC 0019) ────────────────────────────────────────────────────
//
// Mixed-use has a different workbook shape — per-component operating statements
// plus a consolidation block — so it is not part of the single-statement CASES
// loop above. It gets its own parity/footing suite here. The excel suite gains
// these tests (RFC 0019 test plan: the count must rise by ≥4); if a mixed-use
// metric were silently skipped, the present-metric parity test would still hold
// it to `evaluateCalc`, and the absent-metric test would catch an emitted row.

const MIXED_USE_FILE = 'Roosevelt-Row-MixedUse-Phoenix-AZ.uwx.md';

/** Read a dotted field path out of a parsed file's sections, or null. */
function sectionPathNumber(parsed: ReturnType<typeof parseUWFile>, path: string): number | null {
  const dot = path.indexOf('.');
  const section = path.slice(0, dot);
  const rest = path.slice(dot + 1);
  const sec = parsed.sections[section] as { content?: Record<string, unknown> } | undefined;
  let cur: unknown = sec?.content;
  for (const p of rest.split('.')) {
    cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[p] : undefined;
  }
  return typeof cur === 'number' && Number.isFinite(cur) ? cur : null;
}

function presentComponents(parsed: ReturnType<typeof parseUWFile>): typeof MIXED_USE_COMPONENT_SPECS {
  const comps = (parsed.sections['components'] as { content?: Record<string, unknown> } | undefined)
    ?.content ?? {};
  return MIXED_USE_COMPONENT_SPECS.filter((s) => comps[s.componentClass] != null);
}

describe(`toWorkbook — mixed_use (${MIXED_USE_FILE})`, () => {
  const MIXED_USE_PROPERTY_PATHS = [
    'valuation.purchase_price',
  'valuation.underwritten_value',
    'debt_structure.loan_amount',
    'debt_structure.annual_debt_service',
    'sources_uses.equity_metrics.equity_total',
  'dcf.annual_cash_flows.Y1.net_cash_flow_levered',
  ];

  it('registers a mixed-use layout carrying the component spec', () => {
    const layout = getLayoutForAssetClass('mixed_use');
    expect(layout).toBe(MIXED_USE_LAYOUT);
    expect(layout?.mixedUse?.components.length).toBeGreaterThanOrEqual(8);
  });

  it('writes each property input as a named range holding the stored value', async () => {
    const wb = await roundTrip(MIXED_USE_FILE);
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, MIXED_USE_FILE), 'utf8'));
    for (const path of MIXED_USE_PROPERTY_PATHS) {
      const name = mixedUseName(path);
      expect(namedNumber(wb, name), name).toBe(sectionPathNumber(parsed, path));
    }
  });

  it('per-component statements foot and component NOIs sum to the property NOI (§3a)', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, MIXED_USE_FILE), 'utf8'));
    const present = presentComponents(parsed);
    expect(present.length).toBeGreaterThanOrEqual(2);

    let noiSum = 0;
    for (const spec of present) {
      const base = `components.${spec.componentClass}`;
      const egi = sectionPathNumber(parsed, `${base}.effective_gross_income`);
      const opex = sectionPathNumber(parsed, `${base}.operating_expenses`);
      const noi = sectionPathNumber(parsed, `${base}.net_operating_income`);
      expect(egi, `${spec.componentClass} EGI`).not.toBeNull();
      expect(opex, `${spec.componentClass} opex`).not.toBeNull();
      expect(noi, `${spec.componentClass} NOI`).not.toBeNull();
      // the component statement foots: EGI − opex = NOI
      expect((egi as number) - (opex as number)).toBeCloseTo(noi as number, 6);
      noiSum += noi as number;
    }
    // the §3a property foot
    expect(noiSum).toBeCloseTo(
      sectionPathNumber(parsed, 'noi_model.net_operating_income') as number,
      6,
    );
  });

  it('the consolidation cell sums exactly the present components as a live formula', async () => {
    const wb = await roundTrip(MIXED_USE_FILE);
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, MIXED_USE_FILE), 'utf8'));
    const propName = mixedUseName('noi_model.net_operating_income');
    const ranges = wb.definedNames.getRanges(propName);
    expect(ranges.ranges.length, 'property NOI named range exists').toBe(1);
    const cell = cellAt(wb, ranges.ranges[0]);
    const formula = (cell?.value as { formula?: string } | undefined)?.formula ?? '';
    // one term per present component NOI named range, added together
    const expectedTerms = presentComponents(parsed)
      .map((s) => mixedUseName(`components.${s.componentClass}.net_operating_income`))
      .join('+');
    expect(formula).toBe(expectedTerms);
  });

  it('every emitted derived metric matches evaluateCalc exactly (Excel↔evaluator parity)', async () => {
    const wb = await roundTrip(MIXED_USE_FILE);
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, MIXED_USE_FILE), 'utf8'));
    const map = buildMixedUseNamedRangeMap();
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };

    // Every path a mixed-use formula can read, keyed by its workbook-scope name.
    // Property inputs are read back from the workbook (proving the cells hold the
    // right values); component + property-NOI subtotals come from the (footing)
    // stored document, exactly as the single-statement parity test does.
    const values: Record<string, number | string | null> = {};
    for (const [path, name] of map) {
      const v = path.startsWith('conventions.') ? namedScalar(wb, name) :
        path === 'noi_model.net_cash_flow' ||
        path === 'debt_structure.opening_balance' ||
        path === 'debt_structure.amortizing_sizing_annual_debt_service' ||
        path === 'valuation.purchase_price' ||
        path === 'valuation.underwritten_value' ||
        path === 'debt_structure.loan_amount' ||
        path === 'debt_structure.annual_debt_service' ||
        path === 'sources_uses.equity_metrics.equity_total' ||
        path === 'dcf.annual_cash_flows.Y1.net_cash_flow_levered'
          ? namedNumber(wb, name)
          : sectionPathNumber(parsed, path);
      values[name] = v;
    }

    const underwriting = wb.getWorksheet('Underwriting')!;
    const labelToRow = rowByLabel(underwriting);
    let checked = 0;

    for (const decl of MIXED_USE_LAYOUT.pack.calculations ?? []) {
      const direct = evaluateCalc(decl, ctx);
      expect(direct.ok, `${decl.id} evaluateCalc`).toBe(true);

      if (direct.value === null) {
        // absent component / un-allocated intensive → no row emitted
        expect(labelToRow.has(decl.label), `${decl.id} should be omitted`).toBe(false);
        continue;
      }

      // present metric → the workbook has its row, and its formula parities
      expect(labelToRow.has(decl.label), `${decl.id} should be emitted`).toBe(true);
      if (checkCoverageFormula(wb, decl, values, direct.value)) continue;
      let formula = emitExcelFormula(decl.formula, { namedRanges: map });
      for (const name of Object.keys(values)) {
        formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), JSON.stringify(values[name]));
      }
      if (!['cash_on_cash', 'ltv', 'total_room_revenue', 'room_revenue_per_key', 'revpar_index', 'fb_gross_margin', 'economic_occupancy'].includes(decl.id)) expect(/^[\d.+\-*/() ]+$/.test(formula), `${decl.id} sanitized: ${formula}`).toBe(true);
      // eslint-disable-next-line no-new-func
      const excelLike = excelValue(formula)!;
      const excelCell = quantizeDecimal(excelLike, resolveRoundTo(decl));
      expect(excelCell, decl.id).toBe(direct.value as number);
      checked++;
    }
    // guard against a vacuous pass: the fixture must exercise real metrics
    expect(checked).toBeGreaterThanOrEqual(8);
  });

  it('omits derived-metric rows for absent component classes', async () => {
    const wb = await roundTrip(MIXED_USE_FILE);
    const underwriting = wb.getWorksheet('Underwriting')!;
    const labels = new Set([...rowByLabel(underwriting).keys()]);
    // office/industrial/self-storage/senior/student are absent from the fixture
    for (const label of [
      'Office NOI Share',
      'Industrial NOI Share',
      'Self-Storage NOI Share',
      'Senior Housing NOI Share',
      'Student Housing NOI Share',
      'Senior Housing Total Labor Expense',
    ]) {
      expect(labels.has(label), label).toBe(false);
    }
  });

  it('writes a Pipeline Log sheet with one row per pipeline_log entry', async () => {
    const wb = await roundTrip(MIXED_USE_FILE);
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, MIXED_USE_FILE), 'utf8'));
    const ws = wb.getWorksheet('Pipeline Log')!;
    expect(ws.rowCount).toBe(1 + parsed.pipeline_log.length);
  });
});

describe('toWorkbook — Excel ↔ evaluateCalc parity on a stated document', () => {
  it.each(['income.effective_gross_income', 'expenses.total_operating_expenses', 'net_operating_income'])(
    'refuses a live statement that would replace the stated %s input', async path => {
      const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
      const payload = (parsed.sections['noi_model'] as UWBlock).content;
      const parts = path.split('.');
      const parent = parts.length === 1 ? payload : payload[parts[0]!] as Record<string, unknown>;
      parent[parts.at(-1)!] = Number(parent[parts.at(-1)!]) + 58_000;
      await expect(toWorkbook(parsed)).rejects.toMatchObject({
        code: 'EXCEL-EMIT-PATH', message: expect.stringContaining(`noi_model.${path}`),
      });
    },
  );

  it.each(['above-noi', 'below-noi'])('places reserves once: %s', async placement => {
    let source = await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8');
    if (placement === 'below-noi') source = source.replace('above-noi', placement)
      .replace('"total_operating_expenses": 234301', '"total_operating_expenses": 219901')
      .replace('"net_operating_income": 396635', '"net_operating_income": 411035');
    const sheet = (await toWorkbook(parseUWFile(source))).getWorksheet('Operating Statement')!;
    const rows = rowByLabel(sheet);
    const reserve = rows.get('Replacement Reserves')!;
    const total = rows.get('Total Operating Expenses')!;
    expect(sheet.getCell(`B${reserve}`).value).toBe(14400);
    expect(reserve > rows.get('Net Operating Income')!).toBe(placement === 'below-noi');
    expect(sheet.getCell(`B${total}`).formula).toContain(`:B${total - 1})`);
    expect(reserve < total).toBe(placement === 'above-noi');
  });

  it('refuses missing expense detail when the stored totals still include it', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    const payload = (parsed.sections['noi_model'] as UWBlock).content;
    delete (payload['expenses'] as Record<string, unknown>)['real_estate_taxes'];
    const capRate = MULTIFAMILY_LAYOUT.pack.calculations!.find(c => c.id === 'cap_rate')!;
    expect(evaluateCalc(capRate, { parsed, prior_results: {}, locale: 'en-US' })).toMatchObject({ ok: true, value: 0.055088 });
    // The prior export computed 176,301 of expenses instead of the stated
    // 234,301, increasing NOI by 58,000 and cap rate to 0.063144.
    await expect(toWorkbook(parsed)).rejects.toMatchObject({
      code: 'EXCEL-EMIT-PATH', message: expect.stringContaining('expenses.total_operating_expenses'),
    });
  });

  it('marks missing source NOI as uncomputed instead of reconstructing a computed metric input', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    delete (parsed.sections['noi_model'] as UWBlock).content['net_operating_income'];
    const capRate = MULTIFAMILY_LAYOUT.pack.calculations!.find(c => c.id === 'cap_rate')!;
    expect(evaluateCalc(capRate, { parsed, prior_results: {}, locale: 'en-US' })).toMatchObject({ ok: true, value: null });
    const wb = await toWorkbook(parsed);
    expect(cellAt(wb, wb.definedNames.getRanges('noi').ranges[0]!)?.value).toEqual({ error: '#N/A' });
  });

  it('retains stated subtotals for a record that supplies no line detail', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    const payload = (parsed.sections['noi_model'] as UWBlock).content;
    payload['income'] = { effective_gross_income: 630_936 };
    payload['expenses'] = { total_operating_expenses: 234_301 };
    const wb = await toWorkbook(parsed);
    expect(namedNumber(wb, SUBTOTAL_RANGES.egi)).toBe(630_936);
    expect(namedNumber(wb, SUBTOTAL_RANGES.opex)).toBe(234_301);
    // Notes and visible status survive XLSX serialization; a recipient need
    // not read repository docs to discover that detail edits are disconnected.
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await wb.xlsx.writeBuffer());
    for (const name of [SUBTOTAL_RANGES.egi, SUBTOTAL_RANGES.opex]) {
      const cell = cellAt(loaded, loaded.definedNames.getRanges(name).ranges[0]!)!;
      expect(String(cell.note)).toContain('Detail edits do not update this aggregate');
      expect(cell.worksheet.getCell(cell.row, 3).value).toContain('detail edits do not recalculate');
    }
    expect(cellAt(wb, wb.definedNames.getRanges('noi').ranges[0]!)?.value).toMatchObject({ formula: expect.any(String) });
  });

  it('retains the exact source aggregate when decimal detail only differs through binary addition', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    const payload = (parsed.sections['noi_model'] as UWBlock).content;
    payload['income'] = { gross_potential_rent: { value: 0.1 }, other_income: { value: 0.2 }, effective_gross_income: 0.3 };
    payload['expenses'] = { total_operating_expenses: 0 };
    payload['net_operating_income'] = 0.3;
    const income = payload.income as Record<string,object>;
    bindRecordDecimal(income.gross_potential_rent!,'value','0.1');
    bindRecordDecimal(income.other_income!,'value','0.2');
    bindRecordDecimal(income,'effective_gross_income','0.3');
    bindRecordDecimal(payload,'net_operating_income','0.3');
    const wb = await toWorkbook(parsed);
    const egi = cellAt(wb, wb.definedNames.getRanges(SUBTOTAL_RANGES.egi).ranges[0]!)!;
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(egi.value).toBe(0.3);
    expect(String(egi.note)).toContain('original unrounded source input is retained');
  });

  it('retains stated NOI when decimal subtraction would introduce a binary difference', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    const payload = (parsed.sections['noi_model'] as UWBlock).content;
    payload['income'] = { effective_gross_income: 0.3 };
    payload['expenses'] = { total_operating_expenses: 0.1 };
    payload['net_operating_income'] = 0.2;
    bindRecordDecimal(payload.income as object,'effective_gross_income','0.3');
    bindRecordDecimal(payload.expenses as object,'total_operating_expenses','0.1');
    bindRecordDecimal(payload,'net_operating_income','0.2');
    const wb = await toWorkbook(parsed);
    const noi = cellAt(wb, wb.definedNames.getRanges('noi').ranges[0]!)!;
    expect(0.3 - 0.1).not.toBe(0.2);
    expect(noi.value).toBe(0.2);
    expect(String(noi.note)).toContain('original unrounded source input is retained');
  });

  it('keeps Excel ↔ evaluateCalc parity on Parkview', async () => {
    const parsed = parseUWFile(await readFile(resolve(EXAMPLES, 'Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8'));
    const wb = await toWorkbook(parsed);
    const values: Record<string, number | string | null> = {};
    for (const input of MULTIFAMILY_LAYOUT.namedInputs) {
      const n = input.format === 'text' ? namedScalar(wb, input.name) : namedNumber(wb, input.name);
      if (['underwritten_value', 'opening_balance', 'net_cash_flow'].includes(input.name)) {
        // Parkview states purchase-price basis and leaves underwritten value blank.
        // explicit-basis contract remains unavailable.
        expect(n, input.name).toBeNull();
      } else {
        expect(n, input.name).not.toBeNull();
      }
      values[input.name] = n;
    }
    const payload = blockPayload(parsed.sections['noi_model'] as UWBlock) as Record<string, unknown>;
    values[SUBTOTAL_RANGES.egi] = (payload['income'] as Record<string, number>)['effective_gross_income']!;
    values[SUBTOTAL_RANGES.opex] = (payload['expenses'] as Record<string, number>)['total_operating_expenses']!;
    values[SUBTOTAL_RANGES.noi] = payload['net_operating_income'] as number;
    const map = buildNamedRangeMap(MULTIFAMILY_LAYOUT);
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };
    for (const decl of MULTIFAMILY_LAYOUT.pack.calculations ?? []) {
      const direct = evaluateCalc(decl, ctx);
      expect(direct.ok, decl.id).toBe(true);
      if (decl.id === 'ltv') expect(direct.value).toBe(0.7);
      if (checkCoverageFormula(wb, decl, values, direct.value)) continue;
      let formula = emitExcelFormula(decl.formula, { namedRanges: map });
      for (const name of Object.keys(values)) formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), JSON.stringify(values[name]));
      // eslint-disable-next-line no-new-func
      const excelCell = (() => { const value = excelValue(formula); return value === null ? null : quantizeDecimal(value, resolveRoundTo(decl)); })();
      expect(excelCell, decl.id).toBe(direct.value);
    }
  });
});

// ─── Protocol §VIII.2 — variant-map sections (RFC 0066) ──────────────────────
//
// Parkview's one debt block, split into a senior loan (5,040,000; ADS 357,612)
// and a mezzanine loan (720,000; ADS 86,400). The workbook must read the block
// evaluateCalc reads, or refuse where it refuses: never a blank input that
// Excel would read as zero.

const PARKVIEW = 'Parkview-Apts-Glendale-AZ.uwx.md';

async function splitDebt(
  seniorRole: string,
  juniorRole: string,
  keys: { senior: string; junior: string } = { senior: 'senior-loan', junior: 'mezz-loan' },
) {
  const raw = await readFile(resolve(EXAMPLES, PARKVIEW), 'utf8');
  const open = '```json uw:section=debt_structure source=manual';
  const start = raw.indexOf(open);
  const end = raw.indexOf('\n```', raw.indexOf('\n', start)) + 4;
  const block = raw.slice(start, end);
  const tranche = (key: string, role: string, loan: number, ads: number) => block
    .replace(open, `\`\`\`json uw:section=debt_structure variant=${key} source=manual`)
    .replace('{\n', `{\n  "_role": "${role}",\n`)
    .replace('"loan_amount": 5040000', `"loan_amount": ${loan}`)
    .replace('"amortizing_sizing_annual_debt_service": 357762.04', `"amortizing_sizing_annual_debt_service": ${ads}`)
    .replace('"annual_debt_service": 296100', `"annual_debt_service": ${ads}`);
  const tranches = [
    tranche(keys.senior, seniorRole, 5_040_000, 357_612),
    tranche(keys.junior, juniorRole, 720_000, 86_400),
  ].join('\n\n');
  const parsed = parseUWFile(raw.slice(0, start) + tranches + raw.slice(end));
  delete parsed.sections['dcf']; // This scenario exercises the debt-service fallback.
  return parsed;
}

/** Every pack metric: its workbook cell against evaluateCalc on the same document. */
async function metricParity(parsed: ReturnType<typeof parseUWFile>) {
  const wb = await toWorkbook(parsed);
  const ws = wb.getWorksheet('Underwriting')!;
  const rows = rowByLabel(ws);
  const noi = blockPayload(parsed.sections['noi_model'] as UWBlock) as Record<string, unknown>;
  const values: Record<string, number | string | null> = {
    [SUBTOTAL_RANGES.egi]: (noi['income'] as Record<string, number>)['effective_gross_income']!,
    [SUBTOTAL_RANGES.opex]: (noi['expenses'] as Record<string, number>)['total_operating_expenses']!,
    [SUBTOTAL_RANGES.noi]: noi['net_operating_income'] as number,
  };
  for (const input of MULTIFAMILY_LAYOUT.namedInputs) {
    const n = input.format === 'text' ? namedScalar(wb, input.name) : namedNumber(wb, input.name);
    values[input.name] = n;
  }
  const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };
  const map = buildNamedRangeMap(MULTIFAMILY_LAYOUT);
  const out: Record<string, { calc: unknown; cell: unknown; note?: unknown }> = {};
  for (const decl of MULTIFAMILY_LAYOUT.pack.calculations ?? []) {
    const direct = evaluateCalc(decl, ctx);
    const cell = ws.getCell(`B${rows.get(decl.label)}`);
    if (!direct.ok) {
      out[decl.id] = { calc: direct.error?.code, cell: cell.value, note: cell.note };
      continue;
    }
    if (direct.value === null) {
      expect(cell.value).toMatchObject({ formula: expect.stringContaining('NA()') });
      out[decl.id] = { calc: null, cell: 'formula' };
      continue;
    }
    let formula = emitExcelFormula(decl.formula, { namedRanges: map });
    for (const name of Object.keys(values)) formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), JSON.stringify(values[name]));

    // eslint-disable-next-line no-new-func
    const excelCell = (() => { const value = excelValue(formula); return value === null ? null : quantizeDecimal(value, resolveRoundTo(decl)); })();
    expect(excelCell, decl.id).toBe(direct.value);
    out[decl.id] = { calc: direct.value, cell: (cell.value as { formula?: string })?.formula ? 'formula' : cell.value };
  }
  return { wb, out };
}

describe('toWorkbook — variant-map sections (RFC 0066)', () => {
  it('reads the senior tranche the lender metrics declare; cash-on-cash refuses on both sides', async () => {
    const { wb, out } = await metricParity(await splitDebt('senior', 'junior'));
    expect(namedNumber(wb, 'loan_amount')).toBe(5_040_000);
    expect(namedNumber(wb, 'annual_debt_service')).toBe(357_612);
    expect(namedScalar(wb, 'dscr_debt_service')).toBe('amortizing-constant');
    const sheet = wb.getWorksheet('Underwriting')!;
    const row = rowByLabel(sheet).get('DSCR (NOI)');
    expect(sheet.getCell(`C${row}`).formula).toContain('dscr_debt_service');
    for (const id of ['ltv', 'dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf', 'loan_per_unit', 'loan_per_sqft']) {
      expect(out[id]?.cell, id).toBe('formula');
    }
    expect(out['cash_on_cash']).toMatchObject({ calc: 'CALC-RESOLVE-002', cell: { error: '#VALUE!' } });
    expect(String(out['cash_on_cash']?.note)).toContain('CALC-RESOLVE-002');
  });

  it('resolves a primary + junior map identically in the workbook and the engine', async () => {
    const { wb, out } = await metricParity(await splitDebt('primary', 'junior'));
    expect(namedNumber(wb, 'loan_amount')).toBe(5_040_000);
    expect(Object.values(out).every((m) => m.cell === 'formula')).toBe(true);
  });

  it('writes #VALUE!, never a blank zero, for inputs and metrics of a section that cannot be selected', async () => {
    const { wb, out } = await metricParity(await splitDebt('senior', 'senior'));
    const ranges = wb.definedNames.getRanges('loan_amount').ranges;
    expect(cellAt(wb, ranges[0]!)?.value).toEqual({ error: '#VALUE!' });
    for (const id of ['ltv', 'dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf', 'loan_per_unit', 'loan_per_sqft', 'cash_on_cash']) {
      expect(out[id], id).toMatchObject({ calc: 'CALC-RESOLVE-002', cell: { error: '#VALUE!' } });
    }
    expect(out['cap_rate']?.cell).toBe('formula');
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    expect(cellAt(reloaded, reloaded.definedNames.getRanges('loan_amount').ranges[0]!)?.value).toEqual({ error: '#VALUE!' });
  });

  it('refuses the export when a metric would read a different block than its named input', async () => {
    // `default` (junior) is what cash_on_cash's generic order reads; the senior
    // role the lender metrics declare holds the named inputs.
    const parsed = await splitDebt('senior', 'junior', { senior: 'senior-loan', junior: 'default' });
    await expect(toWorkbook(parsed)).rejects.toMatchObject({ code: 'EXCEL-EMIT-PATH' });
  });
});

describe('toWorkbook — deal-level multifamily cash-on-cash', () => {
  const fixture = resolve(__dirname, '../../../conformance/capital-stack/gd05-total-equity/deal.uwx.md');
  const decl = MULTIFAMILY_LAYOUT.pack.calculations!.find((c) => c.id === 'cash_on_cash')!;

  it('binds aggregate equity and labeled year-1 flow without sponsor/LP allocation', async () => {
    const parsed = parseUWFile(await readFile(fixture, 'utf8'));
    const wb = await toWorkbook(parsed);
    expect(namedNumber(wb, 'equity_total')).toBe(3_000_000);
    expect(namedNumber(wb, 'levered_cash_flow_y1')).toBe(600_000);
    expect(wb.definedNames.getRanges('equity_sponsor').ranges).toEqual([]);
    const ws = wb.getWorksheet('Underwriting')!;
    const cell = ws.getCell(`B${rowByLabel(ws).get(decl.label)}`);
    // A missing equity input is #N/A, never "" (ROUND("") is #VALUE!; #487).
    expect(cell.value).toMatchObject({ formula: expect.stringContaining('ROUND(IF(OR(ISBLANK(equity_total),ISNA(equity_total)),NA(),') });
    let formula = emitExcelFormula(decl.formula, { namedRanges: buildNamedRangeMap(MULTIFAMILY_LAYOUT) });
    const values = { equity_total: namedNumber(wb, 'equity_total'), levered_cash_flow_y1: namedNumber(wb, 'levered_cash_flow_y1'),
      noi: 1_300_000, annual_debt_service: namedNumber(wb, 'annual_debt_service') };
    for (const [name, value] of Object.entries(values)) formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), String(value));
    const excel = excelValue(formula)!;
    expect(quantizeDecimal(excel, 6)).toBe(evaluateCalc(decl, { parsed, prior_results: {}, locale: 'en-US' }).value);
  });

  it('does not read ambiguous debt blocks when a year-1 leveraged flow is already stated', async () => {
    const parsed = await splitDebt('senior', 'junior');
    const original = parseUWFile(await readFile(resolve(EXAMPLES, PARKVIEW), 'utf8'));
    parsed.sections['dcf'] = original.sections['dcf']!;
    const { out } = await metricParity(parsed);
    expect(out['cash_on_cash']).toMatchObject({ cell: 'formula' });
  });

  it('leaves missing aggregate equity blank, without a sponsor-only substitution', async () => {
    const parsed = parseUWFile(await readFile(fixture, 'utf8'));
    const su = (parsed.sections['sources_uses'] as UWBlock).content;
    su['equity_metrics'] = { equity_total: null };
    su['sources'] = { equity_sponsor: 3_000_000 };
    const { wb, out } = await metricParity(parsed);
    expect(namedNumber(wb, 'equity_total')).toBeNull();
    expect(out['cash_on_cash']?.calc).toBeNull();
  });
});

// Amend these synthetic source blocks before parsing so the workbook and
// verifier see the same evidence, rather than mutating projected numbers.
function withInputs(raw: string, changes: Record<string, Record<string, unknown>>) {
  const original = parseUWFile(raw);
  for (const [id, fields] of Object.entries(changes)) {
    const { rawJson } = original.sections[id] as UWBlock;
    raw = raw.replace(rawJson, JSON.stringify({ ...JSON.parse(rawJson), ...fields }));
  }
  return parseUWFile(raw);
}

// The same source-shaped aggregate-equity/Y1 contract works in every income layout,
// the RFC 0080 builtins included (their examples state no DCF, so only this
// binding exercises the stated-Y1-flow branch for them).
describe.each([...new Map([...CASES.map(c => c.layout), MIXED_USE_LAYOUT, DATA_CENTER_LAYOUT, MANUFACTURED_HOUSING_LAYOUT].filter(l => l.assetClass !== 'land').map(l => [l.assetClass, l])).values()])(
  'RFC 0079 cash-on-cash Excel binding: $assetClass', layout => {
    it.each([600_000, 0, -600_000])('emits and evaluates the stated Y1 flow %s over total equity', async flow => {
      const raw = await readFile(resolve(__dirname, '../../../conformance/capital-stack/gd05-total-equity/deal.uwx.md'), 'utf8');
      const parsed = withInputs(raw, { dcf: { annual_cash_flows: [
        { year: 2, net_cash_flow_levered: 999_999 }, { year: 1, net_cash_flow_levered: flow },
      ] } });
      parsed.frontmatter.asset_class = layout.assetClass as typeof parsed.frontmatter.asset_class;
      const wb = await toWorkbook(parsed);
      const mixed = layout.assetClass === 'mixed_use';
      const equityName = mixed ? mixedUseName('sources_uses.equity_metrics.equity_total') : 'equity_total';
      const flowName = mixed ? mixedUseName('dcf.annual_cash_flows.Y1.net_cash_flow_levered') : 'levered_cash_flow_y1';
      expect(namedNumber(wb, equityName)).toBe(3_000_000);
      expect(namedNumber(wb, flowName)).toBe(flow);
      const decl = layout.pack.calculations!.find(c => c.id === 'cash_on_cash')!;
      const ws = wb.getWorksheet('Underwriting')!;
      expect(ws.getCell(`B${rowByLabel(ws).get(decl.label)}`).value).toMatchObject({ formula: expect.stringContaining(flowName) });
      const map = mixed ? buildMixedUseNamedRangeMap() : buildNamedRangeMap(layout);
      const values = { [equityName]: 3_000_000, [flowName]: flow,
        [mixed ? mixedUseName('noi_model.net_operating_income') : 'noi']: 1_300_000,
        [mixed ? mixedUseName('debt_structure.annual_debt_service') : 'annual_debt_service']: 700_000 };
      let formula = emitExcelFormula(decl.formula, { namedRanges: map });
      for (const [name, value] of Object.entries(values)) formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), String(value));
      const direct = evaluateCalc(decl, { parsed, prior_results: {}, locale: 'en-US' });
      expect(direct.value).toBe(quantizeDecimal(flow / 3_000_000, 6));
      expect(quantizeDecimal(excelValue(formula)!, resolveRoundTo(decl))).toBe(direct.value);
    });
  },
);

// Every class reads the explicitly authored same-loan basis, with no fallback.
describe.each([...new Map([...CASES.map(c => c.layout), MIXED_USE_LAYOUT, DATA_CENTER_LAYOUT, MANUFACTURED_HOUSING_LAYOUT].map(l => [l.assetClass, l])).values()])(
  'RFC 0092 LTV Excel binding: $assetClass', layout => {
    it.each([
      { basis: 'purchase-price', value: 120000, expected: 0.75 },
      { basis: 'underwritten-value', value: 120000, expected: 0.625 },
      { basis: 'total-project-cost', value: 120000, expected: 0.5 },
      { basis: 'underwritten-value', value: null, expected: null },
      { basis: null, value: 120000, expected: null },
    ])('uses declared basis $basis with selected value $value', async scenario => {
      const raw = await readFile(resolve(__dirname, '../../../conformance/capital-stack/gd05-total-equity/deal.uwx.md'), 'utf8');
      const parsed = withInputs(raw, {
        valuation: { purchase_price: 100000, underwritten_value: scenario.value },
        debt_structure: { loan_amount: 75000, ltv_basis: scenario.basis },
        sources_uses: { total_project_cost: 150000 },
      });
      parsed.frontmatter.asset_class = layout.assetClass as typeof parsed.frontmatter.asset_class;
      const wb = await toWorkbook(parsed);
      const mixed = layout.assetClass === 'mixed_use';
      const name = (path: string, simple: string) => mixed ? mixedUseName(path) : simple;
      const valueName = name('valuation.underwritten_value','underwritten_value');
      const priceName = name('valuation.purchase_price','purchase_price');
      const loanName = name('debt_structure.loan_amount','loan_amount');
      const basisName = name('debt_structure.ltv_basis','ltv_basis');
      const costName = name('sources_uses.total_project_cost','ltv_total_project_cost');
      expect(namedNumber(wb,valueName)).toBe(scenario.value);
      expect(cellAt(wb,wb.definedNames.getRanges(basisName).ranges[0])?.value).toBe(scenario.basis);
      const decl = layout.pack.calculations!.find(c => c.id === 'ltv')!;
      const ws = wb.getWorksheet('Underwriting')!;
      const direct = evaluateCalc(decl,{parsed,prior_results:{},locale:'en-US'});
      expect(direct).toMatchObject({ok:true,value:scenario.expected});
      const metricRow = rowByLabel(ws).get(decl.label);
      if (scenario.expected === null && mixed) { expect(metricRow).toBeUndefined(); return; }
      expect(ws.getCell(`B${metricRow}`).value).toMatchObject({ formula: expect.stringContaining(basisName) });
      if (scenario.expected === null) return;
      const map = mixed ? buildMixedUseNamedRangeMap() : buildNamedRangeMap(layout);
      let formula = emitExcelFormula(decl.formula,{namedRanges:map});
      const values = { [valueName]:scenario.value,[priceName]:100000,[loanName]:75000,[basisName]:scenario.basis,[costName]:150000 };
      for(const [key,value] of Object.entries(values)) formula=formula.replace(new RegExp(`\\b${key}\\b`,'g'),JSON.stringify(value));
      expect(quantizeDecimal(excelValue(formula)!,resolveRoundTo(decl))).toBe(direct.value);
    });
  },
);
