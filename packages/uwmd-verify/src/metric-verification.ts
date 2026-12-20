// Stated-metric verification against the metric dictionary (RFC 0083 §2).
//
// A lender with only the standard: the reader, the safe-expression evaluator,
// the §VIII.5 quantizer and the normative metric dictionary
// (`spec/metrics/builtin.json`, shipped as `BUILTIN_METRIC_DICTIONARY`). No
// packs, defaults, cascade or prior results; nothing is inferred. Each numeric
// statement of a dictionary metric is recomputed from the document's own
// stated inputs and compared at its source precision (RFC 0079), giving one
// result per statement: `verified`, `failed`, or `unverifiable` with a reason.
//
// This promotes `conformance/metrics/verifier.mjs`, which now calls it; the
// semantics are that fixture's, unchanged. Browser-safe; performs no I/O.

import { daysInMonth, parseISODate } from './calc/day-count.js';
import { evaluateExact } from './calc/exact-evaluator.js';
import { ExactDecimal, minorUnits } from './calc/exact.js';
import { parseExpression, type Expr } from './calc/parser.js';
import { getStatedDecimals } from './calc/stated-precision.js';
import { BUILTIN_METRIC_DICTIONARY } from './metric-dictionary.js';
import { blockPayload, numericSource } from './parser.js';
import { SIZE_INTENSIVES, type MetricDictionary, type MetricDictionaryCalculation, type MetricDictionarySize } from './protocol.js';
import { ruleSetFor } from './rule-sets.js';
import { resolveSectionBlock } from './section-resolution.js';
import { toBuiltinAssetClass, type ParsedUWFile, type UWBlock } from './types.js';
import { readYamlScalar } from './yaml-scalar.js';
import { SIZE_CONTRACT } from './size-contract.js';

// ─── Public types ────────────────────────────────────────────────────────────

/** A dictionary entry a statement is checked against. */
export type StatedMetricDefinition = MetricDictionaryCalculation | MetricDictionarySize;

/**
 * Why a statement could not be checked. Calc refusals carry their `CALC-*` code.
 * `REQ-06`: the document view carries no source token for the
 * statement (RFC 0079 compares at the stated precision) and the caller supplied
 * none.
 */
export type StatedMetricUnverifiableReason =
  | 'missing_or_invalid_size'
  | 'missing_or_null_input'
  | 'nonfinite_or_nonnumeric_result'
  | 'no_numeric_statement'
  | 'REQ-06'
  | 'evaluation_error'
  | (string & {});

/** The outcome of checking one numeric statement. */
export interface StatedMetricOutcome {
  state: 'verified' | 'failed' | 'unverifiable';
  /** The recomputed value at the comparison precision; null when unverifiable. */
  computed: number | null;
  /** The stated value as compared (quantized only when stated past `round_to`). */
  comparison?: number;
  /** Decimal places of the comparison: `min(max(stated, minimum), round_to)`. */
  comparison_decimals?: number;
  reason?: StatedMetricUnverifiableReason;
}

/** One numeric statement of a dictionary metric and its outcome. */
export interface StatedMetricEvidence extends StatedMetricOutcome {
  /** The dictionary metric id. */
  id: string;
  /** Where the document states it, e.g. `quick_metrics.dscr` or `valuation[base].cap_rate`. */
  path: string;
  stated: number;
  /** Decimal places of the stated source token, when the source carries one. */
  stated_decimals?: number;
}

/** Every numeric statement of the document's dictionary metrics, checked. */
export interface StatedMetricsReport {
  /**
   * The rule set the statements were checked under: the record's declared
   * Format version (`uw_version`), Protocol §XII.5 (RFC 0111 D5).
   */
  rule_set: string;
  asset_class: string;
  counts: { verified: number; failed: number; unverifiable: number };
  evidence: StatedMetricEvidence[];
}

/** Where a document states metrics, beyond frontmatter `quick_metrics`. */
export interface StatedMetricBindings {
  /** Section roots at which a metric's canonical id is a statement of it. */
  output_sections: readonly string[];
  array_entries?: Readonly<Record<string, { value: string; selector: string }>>;
  /** Further addresses (`section.path`) that state a metric, by metric id. */
  aliases?: Readonly<Record<string, readonly string[]>>;
}

export interface VerifyStatedMetricsOptions {
  /**
   * The dictionary to verify against. Defaults to the dictionary of the
   * record's rule set (RFC 0111), the builtin dictionary for Format 3.0.
   */
  dictionary?: MetricDictionary;
  /**
   * Where statements live. Defaults to the dictionary's `statement_bindings`
   * (RFC 0099), so every bound home of a metric is checked.
   */
  bindings?: StatedMetricBindings;
  /**
   * Source decimals by unvaried address (`section.path`, or
   * `quick_metrics.<id>`), for statements whose numeric spelling the parsed
   * document does not carry: a view built from UW Lite anchors, or a document
   * decoded from an envelope or another representation (`fromUWEnvelope`),
   * which has no `rawJson` or frontmatter source text. Takes precedence over
   * the source. A rounded statement with no precision from either is
   * `unverifiable` with reason `REQ-06`.
   */
  statedDecimals?: ReadonlyMap<string, number>;
}

/**
 * The builtin dictionary's normative statement-binding registry (RFC 0099):
 * each metric's own id at the output section roots, plus its aliases. It is
 * closed; no binding is inferred from a field name. Module-level, not part of
 * the public surface.
 */
export const DEFAULT_STATED_METRIC_BINDINGS: StatedMetricBindings = BUILTIN_METRIC_DICTIONARY.statement_bindings;

// ─── Verification ────────────────────────────────────────────────────────────

/**
 * Verify one stated value of one dictionary metric. Inputs are the document's
 * stated fields only; a missing or null input, a nonfinite result or a calc
 * refusal is `unverifiable`, never a default. `statedDecimals` is the source
 * precision of the statement (RFC 0079); omitting it for a rounded metric is a
 * caller error, reported as `CALC-TYPE-001`.
 */
export function verifyStatedMetric(
  metric: StatedMetricDefinition,
  parsed: ParsedUWFile,
  stated: unknown,
  sectionVariants?: Readonly<Record<string, string>>,
  statedDecimals?: number,
): StatedMetricOutcome {
  return checkStatement(metric, parsed, stated, sectionVariants, statedDecimals, 'caller_error');
}

/**
 * RFC 0100: the registered `property` sizes (Protocol §XIII, primary and
 * secondary) a formula divides by directly, for the given classes. A metric with
 * one is `positive_size_denominator`. Module-level, not part of the public surface.
 */
export function sizeDenominators(formula: string, assetClasses: readonly string[]): string[] {
  const sizes = new Set(assetClasses.flatMap((cls) => {
    const builtin = toBuiltinAssetClass(cls);
    const size = builtin ? SIZE_INTENSIVES[builtin] : undefined;
    return size ? [size.path, ...size.secondary] : [];
  }));
  const found = new Set<string>();
  const walk = (expr: Expr): void => {
    switch (expr.kind) {
      case 'binary':
        if (expr.op === '/' && expr.right.kind === 'path' && expr.right.head === 'property'
          && expr.right.segments.length === 1 && sizes.has(expr.right.segments[0]!)) {
          found.add(`property.${expr.right.segments[0]}`);
        }
        if (expr.op === '/' && expr.right.kind === 'path' && expr.right.head === 'components'
          && assetClasses.includes('mixed_use') && Object.hasOwn(SIZE_CONTRACT.components, expr.right.segments.join('.'))) {
          found.add(`components.${expr.right.segments.join('.')}`);
        }
        walk(expr.left); walk(expr.right); return;
      case 'unary': walk(expr.operand); return;
      case 'cond': walk(expr.test); walk(expr.consequent); walk(expr.else); return;
      case 'call': for (const arg of expr.args) walk(arg); return;
      default: return;
    }
  };
  walk(parseExpression(formula));
  return [...found];
}

/**
 * `missingPrecision` says what an absent `statedDecimals` means for a rounded
 * metric: a caller error at the comparison API (RFC 0079, `CALC-TYPE-001`), or
 * a document whose source tokens are unavailable (`REQ-06`).
 */
function checkStatement(
  metric: StatedMetricDefinition,
  parsed: ParsedUWFile,
  stated: unknown,
  sectionVariants: Readonly<Record<string, string>> | undefined,
  statedDecimals: number | undefined,
  missingPrecision: 'caller_error' | 'unverifiable',
  token?: string,
  binding?: SelectorBinding,
): StatedMetricOutcome {
  try {
    if (typeof stated !== 'number' || !Number.isFinite(stated)) {
      return { state: 'unverifiable', reason: 'no_numeric_statement', computed: null };
    }
    const statement = ExactDecimal.parse(token ?? String(stated));
    if (metric.null_semantics === 'finite_stated_number') {
      const block = resolveSectionBlock(parsed, 'property', { sectionVariants });
      const raw = block ? get(blockPayload(block), metric.path) : undefined;
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return { state: 'unverifiable', reason: 'missing_or_invalid_size', computed: null };
      }
    }
    if (metric.null_semantics === 'positive_size_denominator') {
      // RFC 0100: no Verifier confirms a figure against an impossible size.
      for (const path of sizeDenominators(metric.formula, metric.asset_classes)) {
        const [section, ...segments] = path.split('.');
        const block = resolveSectionBlock(parsed, section!, { sectionVariants });
        const size = get(block ? blockPayload(block) : undefined, segments.join('.'));
        if (typeof size === 'number' && size < 0) {
          return { state: 'unverifiable', reason: 'negative_size_denominator', computed: null };
        }
      }
    }
    const overrides: Record<string, string> = {};
    if (binding) {
      if (typeof binding.value !== 'string' || !binding.value) {
        return { state: 'unverifiable', reason: 'REQ-01', computed: null };
      }
      const placement = get(parsed.frontmatter, 'conventions.reserves_placement');
      if (placement !== 'above-noi' && placement !== 'below-noi') {
        return { state: 'unverifiable', reason: 'REQ-01', computed: null };
      }
      overrides[binding.input] = binding.value;
      const subject = coverageSubject(parsed, binding);
      if (typeof subject === 'string') return { state: 'unverifiable', reason: subject, computed: null };
      parsed = subject;
      sectionVariants = undefined;
    }
    // Re-root both operands together. Leave the numeric source tokens on their
    // original block, including for in-place and shock evidence.
    const formula = binding?.local
      ? metric.formula.replace(/\b(?:noi_model|debt_structure)\./g, `debt_structure.${binding.local}.`)
      : metric.formula;
    const value = evaluateExact(parseExpression(formula), {
      parsed, prior_results: {}, locale: 'en-US',
      overrides, ...(sectionVariants ? { sectionVariants } : {}),
    }, metric.section_roles, metric.id);
    if (value === null) return { state: 'unverifiable', reason: binding ? 'REQ-02' : 'missing_or_null_input', computed: null };
    if (!(value instanceof ExactDecimal)) {
      return { state: 'unverifiable', reason: 'nonfinite_or_nonnumeric_result', computed: null };
    }
    if (metric.round_to === null) {
      // Primary sizes are raw source fields, not quantized calculations.
      if (value.canonical === undefined) return { state: 'unverifiable', reason: 'REQ-06', computed: null };
      return { state: value.compare(statement) === 0n ? 'verified' : 'failed', computed: Number(value.canonical), comparison: stated };
    }
    if (statedDecimals === undefined || !Number.isSafeInteger(statedDecimals) || statedDecimals < 0) {
      return { state: 'unverifiable', reason: missingPrecision === 'caller_error' ? 'CALC-TYPE-001' : 'REQ-06', computed: null };
    }
    const ceiling = metric.round_to ?? minorUnits(parsed.frontmatter.currency_code);
    const d = Math.min(Math.max(statedDecimals, metric.minimum_stated_decimals), ceiling);
    const computed = value.fixed(d);
    const comparison = statedDecimals > ceiling ? ExactDecimal.parse(statement.fixed(ceiling)) : statement;
    return {
      state: ExactDecimal.parse(computed).compare(comparison) === 0n ? 'verified' : 'failed', computed: Number(computed),
      comparison: Number(comparison.canonical), comparison_decimals: d,
    };
  } catch (error) {
    const e = error as { proto?: { code?: string }; code?: string } | null;
    return { state: 'unverifiable', reason: e?.proto?.code ?? e?.code ?? 'evaluation_error', computed: null };
  }
}

/**
 * Check every numeric statement of the document's dictionary metrics:
 * frontmatter `quick_metrics`, each metric's canonical id at the bound output
 * section roots and its aliases, and the class's primary-size statements under
 * `property`. Every current block variant is checked separately, and a
 * statement is counted at each address, so agreeing and disagreeing copies
 * stay visible. Superseded blocks, prose and scenarios are not statements.
 *
 * Stated precision (RFC 0079) is read from the source: each block's `rawJson`
 * and the frontmatter text in `parsed.raw`. A document decoded from an
 * envelope or another representation has neither, so its rounded statements
 * are `unverifiable` (`REQ-06`) unless the caller supplies
 * `options.statedDecimals` for them. Primary sizes compare raw and need none.
 */
export function verifyStatedMetrics(
  parsed: ParsedUWFile,
  options: VerifyStatedMetricsOptions = {},
): StatedMetricsReport {
  const {ruleSet,asset_class,statements} = statedMetricSubjects(parsed, options);
  const evidence: StatedMetricEvidence[] = statements.map(({ metric, path, stated, sectionVariants, statedDecimals, selectedLoan, token, binding }) => ({
    id: metric.id,
    path,
    stated,
    ...(statedDecimals !== undefined ? { stated_decimals: statedDecimals } : {}),
    ...checkStatement(metric, selectedLoan ? { ...parsed, sections: { ...parsed.sections, debt_structure: selectedLoan } } : parsed, stated, sectionVariants, statedDecimals, 'unverifiable', token !== undefined && Number(token) === stated ? token : undefined, binding),
  }));
  const counts = { verified: 0, failed: 0, unverifiable: 0 };
  for (const item of evidence) counts[item.state]++;
  return { rule_set: ruleSet.format_version, asset_class, counts, evidence };
}

interface SelectorBinding {
  input: string;
  value: unknown;
  home: string[];
  local?: string;
  loan?: UWBlock;
}

function selectorBinding(selector: string, value: unknown, home: string[], local?: string, loan?: UWBlock): SelectorBinding {
  return { input: selector === 'balance' ? 'conventions.debt_yield_balance' : 'conventions.dscr_debt_service',
    value, home, local, loan };
}

// Resolve the pair before evaluating either operand. A physical sizing home
// constrains the window but cannot select itself over another eligible senior.
function coverageWindow(payload: unknown): string | undefined {
  const period = get(payload, 'coverage_period');
  const start = get(period, 'start');
  const end = get(period, 'end_exclusive');
  const point = get(period, 'point_in_time');
  if (typeof start !== 'string' || typeof end !== 'string' || (point !== 'closing' && point !== 'stabilization')) return;
  const a = parseISODate(start);
  const b = parseISODate(end);
  if (!a || !b || b.year !== a.year + 1 || b.month !== a.month || b.day !== Math.min(a.day, daysInMonth(b.year, b.month))) return;
  return `${start}/${point}`;
}

function coverageSubject(parsed: ParsedUWFile, binding: SelectorBinding): ParsedUWFile | 'REQ-02' | 'REQ-04' {
  const loans = blocks(parsed.sections.debt_structure).map(([, block]) => block);
  const models = blocks(parsed.sections.noi_model).map(([, block]) => block);
  const inplace = binding.local === 'sizing_metrics.inplace';
  const anchor = binding.loan && (inplace ? get(binding.loan.content, binding.local!) : binding.loan.content);
  const window = coverageWindow(anchor);
  if (binding.loan && !window) return 'REQ-02';
  const eligible = loans.filter(loan => {
    const role = loan.content['_role'];
    const period = inplace ? window : coverageWindow(loan.content);
    const point = loan.content['point_in_time'];
    return (role === undefined || role === 'senior' || role === 'primary') && period &&
      (!window || period === window) && (point === undefined || point === period.split('/')[1]) &&
      (binding.local || models.some(model => coverageWindow(model.content) === period));
  });
  const seniors = eligible.filter(loan => loan.content['_role'] === 'senior');
  const candidates = seniors.length ? seniors : eligible;
  if (candidates.length > 1) return 'REQ-04';
  const loan = candidates[0];
  if (!loan || binding.loan && loan !== binding.loan) return 'REQ-02';
  if (binding.local) return { ...parsed, sections: { ...parsed.sections, debt_structure: loan } };
  const matching = models.filter(model => coverageWindow(model.content) === coverageWindow(loan.content));
  if (matching.length !== 1) return matching.length ? 'REQ-04' : 'REQ-02';
  return { ...parsed, sections: { ...parsed.sections, debt_structure: loan, noi_model: matching[0]! } };
}

/** Shared statement discovery. Keep structured homes before rendering legacy labels. */
export function statedMetricSubjects(parsed:ParsedUWFile, options:VerifyStatedMetricsOptions = {}) {
  // RFC 0111: the declared Format version selects the rule set; an unkept
  // version is refused, never checked under another one.
  const ruleSet = ruleSetFor(parsed);
  const dictionary = options.dictionary ?? ruleSet.metric_dictionary;
  // A dictionary carries its own registry (RFC 0099); a module dictionary without one
  // is checked at the homes of the record's rule-set dictionary.
  const bindings: StatedMetricBindings = options.bindings ?? dictionary.statement_bindings ?? ruleSet.metric_dictionary.statement_bindings;
  const precision = options.statedDecimals;
  const source = parsed.raw;
  // Each block's source JSON is tokenized once, however many statements it holds.
  const tokens = new Map<UWBlock, Map<string, string> | null>();
  const blockDecimals = (block: UWBlock, path: string, stated: number): number | undefined => {
    if (!tokens.has(block)) tokens.set(block, readBlockTokens(block));
    const numbers = tokens.get(block);
    return numbers ? decimalsAt(numbers, path, stated) : undefined;
  };
  const asset_class = parsed.frontmatter.asset_class;
  const statements: Array<{
    metric: StatedMetricDefinition;
    path: string;
    stated: number;
    statedDecimals: number | undefined;
    sectionVariants?: Record<string, string>;
    selectedLoan?: UWBlock;
    binding?: SelectorBinding;
    home?: string[];
    token?: string;
  }> = [];

  for (const metric of dictionary.calculations.filter((m) => (m.asset_classes as readonly string[]).includes(asset_class))) {
    const entry = bindings.array_entries?.[metric.id];
    const quick = (parsed.frontmatter.quick_metrics as Record<string, unknown> | undefined)?.[metric.id];
    if (typeof quick === 'number') {
      const path = `quick_metrics.${metric.id}`;
      const sibling = entry && `${metric.id}_${entry.selector}`;
      const binding = entry && sibling ? selectorBinding(entry.selector, get(parsed.frontmatter.quick_metrics, sibling),
        ['frontmatter', 'quick_metrics', sibling]) : undefined;
      statements.push({ metric, path, binding, token: numericSource(parsed.frontmatter.quick_metrics!, metric.id, quick), stated: quick, statedDecimals: precision?.get(path) ?? quickMetricDecimals(source, metric.id, quick) });
    }
    const paths = [...(entry ? [] : bindings.output_sections).map((s) => `${s}.${metric.id}`), ...(bindings.aliases?.[metric.id] ?? [])];
    for (const path of new Set(paths)) {
      const [section, ...tail] = path.split('.') as [string, ...string[]];
      for (const [variant, block] of blocks(parsed.sections[section])) {
        const payload = get(blockPayload(block), tail.join('.'));
        if (entry) {
          if (!Array.isArray(payload)) continue;
          const root = ['sections', section, ...(variant === undefined ? [] : [variant]), 'content', ...tail];
          const scope = tail.includes('inplace') || tail.includes('stress_dscr') ? tail.slice(0, -1).join('.') : undefined;
          for (const [index, row] of payload.entries()) {
            const stated = get(row, entry.value);
            if (typeof stated !== 'number') continue;
            const local = [...tail, String(index), entry.value];
            const label = `${section}${variant ? `[${variant}]` : ''}.${tail.join('.')}[${index}].${entry.value}`;
            const decimals = blockDecimals(block, local.join('.'), stated);
            statements.push({
              metric, stated, path: label, home: [...root, String(index), entry.value],
              binding: selectorBinding(entry.selector, get(row, entry.selector), [...root, String(index), entry.selector], scope, block),
              token: tokens.get(block)?.get(JSON.stringify(local)),
              statedDecimals: precision?.get(label) ?? decimals,
              ...(variant ? { sectionVariants: { [section]: variant } } : {}),
            });
          }
          continue;
        }
        const stated = payload;
        if (typeof stated !== 'number') continue;
        statements.push({
          metric,
          ...(metric.id === 'ltv' && section === 'debt_structure' ? { selectedLoan: block } : {}),
          home: ['sections', section, ...(variant === undefined ? [] : [variant]), 'content', ...tail],
          path: `${section}${variant ? `[${variant}]` : ''}.${tail.join('.')}`,
          stated,
          token: readBlockTokens(block)?.get(JSON.stringify(tail)),
          statedDecimals: precision?.get(path) ?? blockDecimals(block, tail.join('.'), stated),
          ...(variant ? { sectionVariants: { [section]: variant } } : {}),
        });
      }
    }
  }
  for (const metric of dictionary.size_intensives.filter((m) => (m.asset_classes as readonly string[]).includes(asset_class))) {
    for (const [variant, block] of blocks(parsed.sections['property'])) {
      const stated = get(blockPayload(block), metric.path);
      if (typeof stated !== 'number') continue;
      statements.push({
        metric,
        home: ['sections','property', ...(variant === undefined ? [] : [variant]), 'content', ...metric.path.split('.')],
        path: `property${variant ? `[${variant}]` : ''}.${metric.path}`,
        stated,
        token: readBlockTokens(block)?.get(JSON.stringify(metric.path.split('.'))),
        statedDecimals: precision?.get(`property.${metric.path}`) ?? blockDecimals(block, metric.path, stated),
        ...(variant ? { sectionVariants: { property: variant } } : {}),
      });
    }
  }

  return {ruleSet, asset_class, statements};
}

// ─── Source precision ────────────────────────────────────────────────────────
// A parsed number has lost its spelling; RFC 0079 compares at the precision
// the source states, so these read the numeric tokens the source wrote.

/**
 * Every numeric token of a JSON text, keyed by its JSON-encoded path. The text
 * is validated by `JSON.parse` first, so invalid JSON throws its `SyntaxError`;
 * this walk records token spelling only. `jsonStatedDecimals` never throws.
 */
export function jsonNumericTokens(source: string, valuePositions?: Map<string, number>): Map<string, string> {
  JSON.parse(source);
  const tokens = source.match(/"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\]:,]/g) ?? [];
  const numbers = new Map<string, string>();
  let i = 0;
  function value(path: string[]): void {
    valuePositions?.set(JSON.stringify(path), i);
    const token = tokens[i++];
    if (token === '{') {
      if (tokens[i] === '}') { i++; return; }
      do {
        const key = JSON.parse(tokens[i++] as string) as string; i++; // colon
        value([...path, key]);
      } while (tokens[i++] === ',');
    } else if (token === '[') {
      if (tokens[i] === ']') { i++; return; }
      let n = 0;
      do { value([...path, String(n++)]); } while (tokens[i++] === ',');
    } else if (token !== undefined && /^-?\d/.test(token)) {
      numbers.set(JSON.stringify(path), token);
    }
  }
  value([]);
  return numbers;
}

/** A block's numeric source tokens; null when it has no source JSON or the JSON does not parse. */
function readBlockTokens(block: Pick<UWBlock, 'rawJson'>): Map<string, string> | null {
  if (!block.rawJson) return null;
  try {
    return jsonNumericTokens(block.rawJson);
  } catch {
    return null; // no readable source tokens: the statement has no stated precision
  }
}

function decimalsAt(numbers: Map<string, string>, path: string, stated: number): number | undefined {
  // The bare block: the payload sits beside `_meta` (Format §2.4).
  const token = numbers.get(JSON.stringify(path.replace(/\[(\d+)\]/g, '.$1').split('.')));
  return token !== undefined && Number(token) === stated ? getStatedDecimals(token) : undefined;
}

/**
 * Source decimals of the statement at `path` in a block, when its token spells
 * `stated`. Undefined when the block has no source JSON or it does not parse.
 */
export function jsonStatedDecimals(block: Pick<UWBlock, 'rawJson'>, path: string, stated: number): number | undefined {
  const numbers = readBlockTokens(block);
  return numbers ? decimalsAt(numbers, path, stated) : undefined;
}

/** Source decimals of frontmatter `quick_metrics.<id>`, when its plain token spells `stated`. */
export function quickMetricDecimals(source: string, id: string, stated: number): number | undefined {
  const frontmatter = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(source)?.[1];
  if (!frontmatter) return undefined;
  let inQuick = false;
  let token: string | undefined;
  for (const line of frontmatter.split(/\r?\n/)) {
    if (/^quick_metrics\s*:/.test(line)) { inQuick = true; token = undefined; continue; }
    if (/^\S/.test(line) && !line.startsWith('#')) inQuick = false;
    if (!inQuick) continue;
    const match = /^\s+([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (match?.[1] !== id) continue;
    const scalar = readYamlScalar(match[2] as string);
    token = scalar.ok && !scalar.quoted ? scalar.text : undefined;
  }
  return token !== undefined && Number(token) === stated ? getStatedDecimals(token) : undefined;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function get(object: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((value, segment) => (value as Record<string, unknown> | null | undefined)?.[segment], object);
}

function blocks(entry: UWBlock | Record<string, UWBlock> | undefined): Array<[string | undefined, UWBlock]> {
  if (!entry) return [];
  return (entry as UWBlock).annotation ? [[undefined, entry as UWBlock]] : Object.entries(entry as Record<string, UWBlock>);
}
