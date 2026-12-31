// RFC 0138. Statement homes and evidence are independent of dictionary formulas.
import { hasBlockShape } from './block-kind.js';
import { resolveRoleBlock } from './block-roles.js';
import { monthlyBoundary } from './calc/accrual.js';
import { dayFraction, isDayCountConvention, parseISODate } from './calc/day-count.js';
import { ExactDecimal as Q, minorUnits } from './calc/exact.js';
import type { AssessmentCheck, AssessmentRequest } from './claim-checks.js';
import { diagnostic, type Diagnostic } from './diagnostics.js';
import { numericSource } from './parser.js';
import { finite, pointerOf } from './pro-forma-address.js';
import { toBuiltinAssetClass, type ParsedUWFile, type UWBlock } from './types.js';

export function blocks(parsed: ParsedUWFile, section: string): [string, UWBlock][] {
  const entry = parsed.sections[section];
  const base = pointerOf(['sections', section]);
  if (!entry) return [];
  return hasBlockShape(entry)
    ? [[base, entry as UWBlock]]
    : Object.entries(entry as Record<string, UWBlock>).map(([key, block]) => [
        base + pointerOf([key]),
        block,
      ]);
}

// Retain the first absent ancestor and the exact token, including trailing zeroes.
export function read(root: unknown, path: string) {
  if (path !== '' && (!path.startsWith('/') || /~(?![01])/.test(path)))
    throw new TypeError('Invalid JSON pointer');
  let value = root;
  let at = '';
  let token: string | undefined;
  for (const part of path.split('/').slice(1)) {
    at += `/${part}`;
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (
      !value ||
      typeof value !== 'object' ||
      !Object.hasOwn(value, key) ||
      (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key))
    )
      return { at, value: undefined };
    const parent = value;
    value = (parent as Record<string, unknown>)[key];
    token = finite(value) ? numericSource(parent, key, value) : undefined;
    if (value === null) break;
  }
  return { at, value, token };
}

export function limitIssue(path: string, token?: string) {
  let resource = 'output_digits';
  let limit = 38;
  if (token !== undefined) {
    const [mantissa, power = '0'] = token.toLowerCase().split('e');
    const exponent = Number(power);
    if (token.length > 128) {
      resource = 'token_bytes';
      limit = 128;
    } else if (Math.abs(exponent) > 128) {
      resource = 'exponent_magnitude';
      limit = 128;
    } else if ((mantissa.split('.')[1]?.length ?? 0) - exponent > 18) {
      resource = 'scale';
      limit = 18;
    } else resource = 'coefficient_digits';
  }
  return diagnostic('NUM-03', path, { resource, limit });
}

/** Why a currency has no posting scale. The rule quotes the code, and an empty code still names one. */
export function currencyIssue(code: unknown) {
  const path = '/frontmatter/currency_code';
  return code == null
    ? diagnostic('REQ-02', path, { expected_type: 'string' })
    : diagnostic('REQ-05', path, { rule: String(code) || '""' });
}

export const splitIds =['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf'];
export const isCoverage = (key: string) => splitIds.includes(key);
export const retired = new Set([
  'dscr',
  'debt_yield',
  'dscr_underwritten',
  'dscr_inplace',
  'debt_yield_inplace',
]);
const quick = '/frontmatter/quick_metrics';
const conventions = '/frontmatter/conventions';
const services = ['actual', 'amortizing-constant'];
const balances = ['loan-at-close', 'balance-at-period'];
const placements = ['above-noi', 'below-noi'];
const zero = new Q(0n);
const lines = [
  'real_estate_taxes',
  'insurance',
  'management_fees',
  'payroll_benefits',
  'utilities',
  'repairs_maintenance',
  'contract_services',
  'marketing_advertising',
  'administrative',
  'professional_fees',
];
const incomeFields = { noi: 'net_operating_income', ncf: 'net_cash_flow' };
type Basis = keyof typeof incomeFields;
type Amount = Q | undefined;
const issue = (path: string, constraint: string) => diagnostic('NUM-02', path, { constraint });
const mismatch = (path: string, expected: string, actual: string) =>
  diagnostic('CHK-01', path, { expected, actual });

// Keep each dependency's requirements local. A fallback must never erase a
// failed subtotal comparison or make unrelated evidence a prerequisite.
class Evidence {
  constructor(
    readonly doc: ParsedUWFile,
    readonly issues: Diagnostic[] = [],
  ) {}
  value(path: string) {
    return read(this.doc, path).value;
  }
  missing(path: string, type = 'number') {
    const { at, value } = read(this.doc, path);
    this.issues.push(
      diagnostic(value === null ? 'REQ-03' : 'REQ-02', at, { expected_type: at === path ? type : 'object' }),
    );
  }
  choice(path: string, allowed: string[]) {
    const v = this.value(path);
    if (typeof v === 'string' && allowed.includes(v)) return v;
    this.issues.push(diagnostic('REQ-01', path, { allowed }));
  }
  number(path: string, nonnegative = false): Amount {
    const { value, token } = read(this.doc, path);
    if (value == null) this.missing(path);
    else if (!finite(value)) this.issues.push(issue(path, 'decimal_grammar'));
    else if (token === undefined) this.issues.push(diagnostic('REQ-06', path, { precision_source: path }));
    else {
      try {
        const x = Q.parse(token);
        if (!nonnegative || x.n >= 0n) return x;
        this.issues.push(issue(path, 'nonnegative'));
      } catch {
        this.issues.push(limitIssue(path, token));
      }
    }
  }
  positive(path: string, x: Amount = this.number(path)) {
    if (!x || x.n > 0n) return x;
    this.issues.push(
      x.n === 0n
        ? diagnostic('NUM-01', path, { denominator_path: path })
        : issue(path, 'positive_denominator'),
    );
  }
  compare(
    path: string,
    expected: Amount,
    check = path.split('/').at(-1)!,
    unit = '$',
    compute = false,
    aggregate?: Amount,
  ): AssessmentCheck {
    const c: AssessmentCheck = { check, path, state: 'unverifiable', diagnostics: this.issues };
    const v = this.value(path);
    if (finite(v)) c.stated = v;
    const actual = aggregate ?? (v == null && compute ? undefined : this.number(path));
    if (aggregate) c.stated = Number(aggregate.n) / Number(aggregate.d);
    const scale = actual?.canonical?.split('.')[1]?.length ?? 0;
    let places = unit === 'x' ? 4 : 6;
    if (unit === '$') {
      const code = this.doc.frontmatter.currency_code;
      try {
        places = minorUnits(code);
      } catch {
        this.issues.push(currencyIssue(code));
      }
    } else if (actual) places = Math.min(places, Math.max(check.startsWith('debt_yield_') ? 3 : 2, scale));
    if (this.issues.length || !expected) return c;
    try {
      const wanted = expected.fixed(places);
      const posted = actual?.fixed(places);
      c.computed = Number(wanted);
      c.state = !actual ? 'not_present' : posted === wanted ? 'verified' : 'failed';
      if (c.state === 'failed')
        this.issues.push(
          diagnostic('CHK-01', path, {
            expected: wanted,
            actual: (scale <= places && actual?.canonical) || posted,
            unit,
          }),
        );
    } catch {
      this.issues.push(limitIssue(path));
    }
    return c;
  }
}
function operations(doc: ParsedUWFile, base: string, checks: AssessmentCheck[], asset?: unknown) {
  const expenses = `${base}/expenses`;
  const detail = new Evidence(doc);
  let sum = zero;
  for (const key of lines) sum = sum.add(detail.number(`${expenses}/${key}/value`, true) ?? zero);
  const b = `${expenses}/operating_ex_reserves`;
  const complete = !detail.issues.length;
  const operating = new Evidence(doc);
  const amount = complete ? sum : operating.number(b, true);
  operating.issues.push(...detail.issues.filter((d) => d.code.startsWith('NUM-') || d.code === 'REQ-06'));
  function report(e: Evidence, path: string, value: Amount) {
    if (e.value(path) != null) checks.push(new Evidence(doc, [...e.issues]).compare(path, value));
    else if (e.issues.length)
      checks.push({ path, check: path.split('/').at(-1)!, state: 'unverifiable', diagnostics: e.issues });
  }
  if (complete || asset === 'multifamily') report(detail, b, complete ? sum : undefined);
  const placement = operating.choice(`${conventions}/reserves_placement`, placements);
  const reserve = `${expenses}/replacement_reserves/value`;
  const above = placement === 'above-noi';
  const r = above ? operating.number(reserve, true) : zero;
  const total = !operating.issues.length && placement && amount && r ? amount.add(r) : undefined;
  const o = `${expenses}/total_operating_expenses`;
  if (operating.value(o) != null) report(operating, o, total);
  const egi = operating.number(`${base}/income/effective_gross_income`);
  const noi = egi && total && egi.add(total.neg());
  const cash = new Evidence(doc, [...operating.issues]);
  const below = above ? zero : cash.number(reserve, true);
  const ti = cash.number(`${expenses}/ti_lc/value`, true);
  const capex = cash.number(`${expenses}/recurring_capital_expenditures/value`, true);
  const ncf = noi && below && ti && capex && noi.add(below.neg()).add(ti.neg()).add(capex.neg());
  return { noi, ncf, errors: { noi: operating.issues, ncf: cash.issues }, report };
}

// Standalone dictionary reports have no supporting subtotal checks. Never
// substitute a quoted numerator there. Share the exact, unposted arithmetic.
export function reconstructedRatio(doc: ParsedUWFile, id: string, selector: string, local?: string) {
  const loan = '/sections/debt_structure/content';
  const source = local ? `${loan}/${local.replaceAll('.', '/')}` : loan;
  const model = local ? source : '/sections/noi_model/content';
  const basis = id.endsWith('_noi') ? 'noi' : 'ncf';
  const income = operations(doc, model, []);
  const numerator = income[basis];
  const e = new Evidence(doc);
  let denominator: Amount;
  if (id.startsWith('dscr_') && services.includes(selector)) {
    const period = local?.startsWith('stress_dscr.') ? loan : source;
    const rows = schedule(doc, source, selector === 'amortizing-constant', [], period);
    denominator = rows.sum ? e.positive(rows.path, rows.sum) : e.positive(rows.totalPath);
  } else if (id.startsWith('debt_yield_') && balances.includes(selector)) {
    denominator = e.positive(source + (selector === 'loan-at-close' ? '/loan_amount' : '/opening_balance'));
  } else return 'REQ-01';
  return numerator && denominator ? numerator.div(denominator)
    : (income.errors[basis][0]?.code ?? e.issues[0]?.code ?? 'REQ-02');
}

export function reconstructedIncome(parsed: ParsedUWFile): { noi?: number; ncf?: number } {
  const selected = resolveRoleBlock(parsed.sections.noi_model, 'noi_model');
  const asset =
    parsed.frontmatter.asset_class ||
    resolveRoleBlock(parsed.sections.property, 'property').block?.content.asset_class;
  if (!selected.block || asset === 'land' || (asset && !toBuiltinAssetClass(String(asset)))) return {};
  const base = `${blocks(parsed, 'noi_model').find(([, b]) => b === selected.block)![0]}/content`;
  const { noi, ncf } = operations(parsed, base, []);
  const project = (q: Q) => Number(q.n) / Number(q.d);
  return { ...(noi && { noi: project(noi) }), ...(ncf && { ncf: project(ncf) }) };
}

function date(e: Evidence, path: string) {
  const v = e.value(path);
  if (v == null) e.missing(path, 'string');
  else if (typeof v === 'string' && parseISODate(v)) return v;
  else e.issues.push(issue(path, 'calendar_date'));
}
function windowOf(e: Evidence, base: string) {
  const path = `${base}/coverage_period`;
  if (e.value(path) == null) {
    e.missing(path, 'object');
    return;
  }
  const start = date(e, `${path}/start`);
  const end = date(e, `${path}/end_exclusive`);
  const point = e.value(`${path}/point_in_time`);
  if (point !== 'closing' && point !== 'stabilization') {
    e.missing(`${path}/point_in_time`, 'string');
    return;
  }
  if (!start || !end) return;
  if (start >= '9999' || monthlyBoundary(start, 12) !== end) {
    e.issues.push(issue(`${path}/end_exclusive`, 'interval_order'));
    return;
  }
  return { start, end, point };
}
type Window = NonNullable<ReturnType<typeof windowOf>>;
function matches(e: Evidence, base: string, w: Window) {
  const p = `${base}/coverage_period`;
  return (
    e.value(`${p}/start`) === w.start &&
    e.value(`${p}/end_exclusive`) === w.end &&
    e.value(`${p}/point_in_time`) === w.point
  );
}
function interval(e: Evidence, path: string, previous: string | undefined, last?: string) {
  const start = date(e, `${path}/start`);
  const end = date(e, `${path}/end_exclusive`);
  if (start && previous && start !== previous) e.issues.push(issue(`${path}/start`, 'interval_order'));
  if (end && ((start && end <= start) || (last && last !== end)))
    e.issues.push(issue(`${path}/end_exclusive`, 'interval_order'));
  return { start, end };
}
// Interest is an independent claim. Addition uses the signed amounts on
// the payment rows even when the accrual evidence is incomplete.
function schedule(
  doc: ParsedUWFile,
  base: string,
  sizing: boolean,
  checks: AssessmentCheck[],
  periodBase: string,
) {
  const prefix = base + (sizing ? '/amortizing_sizing' : '/scheduled');
  const path = `${prefix}_service`;
  const totalPath = base + (sizing ? '/amortizing_sizing_annual_debt_service' : '/annual_debt_service');
  const e = new Evidence(doc);
  const rows = e.value(path);
  let total = zero;
  if (!Array.isArray(rows) || !rows.length) e.missing(path, 'array');
  else {
    const w = windowOf(e, periodBase);
    let previous = w?.start;
    let principal = zero;
    const interest = new Evidence(doc);
    const posting = interest.choice(`${prefix}_posting_basis`, ['per_payment', 'period_total']);
    const convention = interest.choice(`${conventions}/interest_accrual`, [
      'actual/360',
      'actual/365f',
      '30/360us',
    ]);
    const aggregate = new Evidence(doc, [...interest.issues]);
    let accrued = zero;
    let stated = zero;
    for (let i = 0; i < rows.length; i++) {
      const row = `${path}/${i}`;
      const payment = new Evidence(doc);
      const { start, end } = interval(payment, row, previous, i === rows.length - 1 ? w?.end : undefined);
      previous = end;
      const a = new Evidence(doc, [...interest.issues, ...payment.issues]);
      const paid = payment.number(`${row}/interest`);
      if (posting === 'period_total' && !paid) aggregate.issues.push(...payment.issues);
      const amort = payment.number(`${row}/scheduled_principal`, true);
      e.issues.push(...payment.issues);
      principal = principal.add(amort ?? zero);
      stated = stated.add(paid ?? zero);
      const segments = `${row}/segments`;
      const parts = e.value(segments);
      let expected = zero;
      if (!Array.isArray(parts) || !parts.length) a.missing(segments, 'array');
      else {
        let boundary = start;
        for (let j = 0; j < parts.length; j++) {
          const segment = `${segments}/${j}`;
          const dates = interval(a, segment, boundary, j === parts.length - 1 ? end : undefined);
          boundary = dates.end;
          const p = a.number(`${segment}/principal`, true);
          const rate = a.number(`${segment}/annual_rate`);
          if (
            p &&
            rate &&
            dates.start &&
            dates.end &&
            dates.end > dates.start &&
            isDayCountConvention(convention)
          ) {
            const [days, divisor] = dayFraction(
              parseISODate(dates.start)!,
              parseISODate(dates.end)!,
              convention,
            );
            expected = expected.add(p.mul(rate).mul(new Q(BigInt(days), BigInt(divisor))));
          }
        }
      }
      if (posting === 'period_total') {
        aggregate.issues.push(...a.issues);
        accrued = accrued.add(expected);
      } else checks.push(a.compare(`${row}/interest`, expected));
    }
    if (posting === 'period_total')
      checks.push(aggregate.compare(path, accrued, 'interest', '$', false, stated));
    if (sizing && principal.n === 0n && !e.issues.length)
      e.issues.push(diagnostic('REQ-05', path, { rule: 'positive_aggregate_principal' }));
    total = stated.add(principal);
  }
  const complete = !e.issues.length;
  if (e.value(totalPath) != null) {
    const comparison = new Evidence(doc, [...e.issues]);
    const check = comparison.compare(totalPath, complete ? total : undefined);
    if (finite(check.stated) && check.stated <= 0) comparison.positive(totalPath);
    if (complete && total.n <= 0n) comparison.positive(path, total);
    if (check.state === 'verified' && comparison.issues.length) check.state = 'unverifiable';
    checks.push(check);
  } else if (!complete && rows != null) {
    checks.push({ check: path.split('/').at(-1)!, path, state: 'unverifiable', diagnostics: e.issues });
  }
  return { path, totalPath, sum: complete ? total : undefined, issues: e.issues };
}

function selection(e: Evidence, base: string, family: string, binding?: string) {
  const dscr = family === 'dscr';
  const income = e.choice(conventions + (dscr ? '/dscr_basis' : '/debt_yield_income'), ['noi', 'ncf']);
  const selector = e.choice(
    conventions + (dscr ? '/dscr_debt_service' : '/debt_yield_balance'),
    dscr ? services : balances,
  );
  if (!income) return;
  const id = `${family}_${income}`;
  if (binding && binding !== id) return id;
  if (selector) {
    const path = `${base}/${id}`;
    const rows = e.value(path);
    const key = dscr ? 'dscr_debt_service' : 'balance';
    if (!Array.isArray(rows)) e.missing(path, 'array');
    else {
      const index = rows.findIndex((_, i) => e.value(`${path}/${i}/${key}`) === selector);
      if (index < 0) e.missing(path, 'array');
      else e.number(`${path}/${index}/value`);
    }
  }
  return id;
}
function sizingDrivers(doc: ParsedUWFile, base: string, checks: AssessmentCheck[]) {
  const path = `${base}/binding_constraint`;
  const e = new Evidence(doc);
  const binding = e.value(path);
  const maxima = new Map<string, Q>();
  const family = typeof binding === 'string' && isCoverage(binding) ? binding.slice(0, -4) : binding;
  for (const key of ['ltv', 'ltc', 'dscr', 'debt_yield']) {
    const max = `${base}/max_loan_at_${key}`;
    const head = `${base}/headroom_${key}${key === 'debt_yield' ? '_bps' : ''}`;
    const split = key === 'dscr' || key === 'debt_yield';
    if (split) {
      for (const field of [max, head]) {
        if (e.value(field) == null) continue;
        const driver = new Evidence(doc);
        selection(driver, base, key);
        const value = driver.number(field);
        // No lender threshold or independent sizing formula is declared.
        if (!driver.issues.length)
          driver.issues.push(diagnostic('REQ-05', field, { rule: field.split('/').at(-1)! }));
        checks.push({
          check: field.split('/').at(-1)!,
          path: field,
          state: 'unverifiable',
          diagnostics: driver.issues,
          ...(value && { stated: Number(value.canonical) }),
        });
      }
    }
    if (typeof binding !== 'string') continue;
    const declared = split
      ? ['noi', 'ncf'].some((b) => e.value(`${base}/${key}_${b}`) != null)
      : e.value(`${base}/${key}`) != null;
    if (key !== family && !declared && e.value(max) == null && e.value(head) == null) continue;
    if (split) {
      const selected = selection(e, base, key, key === family ? binding : undefined);
      if (key === family && selected && selected !== binding)
        e.issues.push(mismatch(path, selected, binding));
    }
    const amount = e.number(max, true);
    if (amount) maxima.set(key, amount);
  }
  if (typeof binding !== 'string') return;
  const selected = maxima.get(String(family));
  if (!selected && !e.issues.length) e.issues.push(diagnostic('REQ-05', path, { rule: binding }));
  if (!e.issues.length && selected) {
    const min = [...maxima.values()].reduce((a, b) => (a.compare(b) < 0n ? a : b));
    if (selected.compare(min) !== 0n) e.issues.push(mismatch(path, min.canonical!, selected.canonical!));
  }
  checks.push({
    check: 'binding_constraint',
    path,
    diagnostics: e.issues,
    state: e.issues.some((d) => d.code === 'CHK-01')
      ? 'failed'
      : e.issues.length || !selected
        ? 'unverifiable'
        : 'verified',
  });
}

function exits(doc: ParsedUWFile, checks: AssessmentCheck[]) {
  for (const [home] of blocks(doc, 'dcf')) {
    const base = `${home}/content/exit_analysis`;
    const path = `${base}/exit_value_gross`;
    const e = new Evidence(doc);
    if (e.value(path) == null) continue;
    const basis = e.choice(`${conventions}/exit_noi_basis`, ['trailing-12', 'forward-12']);
    const measure = e.value(`${base}/exit_noi_measure`);
    if (measure !== undefined && measure !== 'noi')
      e.issues.push(diagnostic('REQ-05', `${base}/exit_noi_measure`, { rule: String(measure) }));
    const noi = e.number(`${base}/exit_noi`);
    const cap = e.positive(`${base}/exit_cap_rate`);
    const c = e.compare(path, noi && cap && noi.div(cap));
    if (basis) c.origins = [`${conventions}/exit_noi_basis`, path];
    checks.push(c);
  }
}
interface Target extends AssessmentRequest {
  path: string;
  selector: string;
  loan?: string;
  local?: string;
  inplace?: boolean;
}
export function coverageChecks(
  doc: ParsedUWFile,
  requests: readonly AssessmentRequest[],
  asset: unknown,
): AssessmentCheck[] {
  const checks: AssessmentCheck[] = [];
  const reader = new Evidence(doc);
  const targets: Target[] = [];
  const loans = blocks(doc, 'debt_structure').map(([p]) => `${p}/content`);
  const models = blocks(doc, 'noi_model')
    .map(([p]) => `${p}/content`)
    .filter((p) => reader.value(`${p}/_role`) !== 'component');
  const selector = (id: string) => (id.startsWith('dscr_') ? 'dscr_debt_service' : 'balance');
  for (const check of splitIds) {
    const path = `${quick}/${check}`;
    if (reader.value(path) != null) targets.push({ check, path, selector: `${path}_${selector(check)}` });
  }
  const localModels: string[] = [];
  function arrays(loan: string, base: string, local?: string, inplace = false) {
    if (local && reader.value(local) != null) localModels.push(local);
    for (const check of splitIds) {
      if (local && !inplace && !check.startsWith('dscr_')) continue;
      const path = `${base}/${check}`;
      const rows = reader.value(path);
      if (!Array.isArray(rows)) continue;
      rows.forEach((_, i) =>
        targets.push({
          check,
          path: `${path}/${i}/value`,
          selector: `${path}/${i}/${selector(check)}`,
          loan,
          local,
          inplace,
        }),
      );
    }
  }
  for (const loan of loans) {
    const sizing = `${loan}/sizing_metrics`;
    arrays(loan, sizing);
    arrays(loan, `${sizing}/inplace`, `${sizing}/inplace`, true);
    for (const shock of ['plus_100bps', 'plus_200bps', 'plus_300bps']) {
      const path = `${loan}/stress_dscr/${shock}`;
      arrays(loan, path, path);
    }
  }
  for (const r of requests) {
    if (!isCoverage(r.check)) continue;
    const path = r.path ?? `${quick}/${r.check}`;
    const existing = targets.find((t) => t.path === path && t.check === r.check);
    const duplicate = targets.find((t) => t.path === path && t.check === r.check && t.period === r.period);
    if (duplicate) {
      if (r.mode !== 'compute') duplicate.mode = 'compare';
      continue;
    }
    targets.push(
      existing
        ? { ...existing, ...r, mode: r.mode, path }
        : { ...r, path, selector: `${path}_${selector(r.check)}` },
    );
  }
  if (asset === 'land' || (asset && !toBuiltinAssetClass(String(asset)))) {
    return targets.map(({ check, path }) => ({
      check,
      path,
      state: 'unverifiable' as const,
      diagnostics: [diagnostic('REQ-05', path, { rule: check })],
    }));
  }
  exits(doc, checks);
  const incomes = new Map<string, ReturnType<typeof operations>>();
  const reported = new Set<string>();
  function income(base: string, basis: Basis, e: Evidence) {
    let result = incomes.get(base);
    if (!result) {
      result = operations(doc, base, checks, asset);
      incomes.set(base, result);
    }
    const path = `${base}/${incomeFields[basis]}`;
    const amount = result[basis];
    const errors = result.errors[basis];
    if (!reported.has(path)) {
      result.report(new Evidence(doc, errors), path, amount);
      reported.add(path);
    }
    if (amount) return amount;
    if (e.value(path) == null || errors.some((d) => d.code.startsWith('NUM-') || d.code === 'REQ-06'))
      e.issues.push(...errors);
    return e.number(path);
  }
  // Local quotes own both stated subtotals, independent of the chosen ratio.
  for (const base of [...models, ...localModels]) {
    // Format §4.5 step 1 lists composition gaps even when B itself is unstated.
    if (reader.value(`${base}/expenses`) != null) {
      incomes.set(base, operations(doc, base, checks, asset));
    }
    for (const b of ['noi', 'ncf'] as const) {
      if (reader.value(`${base}/${incomeFields[b]}`) != null) income(base, b, new Evidence(doc));
    }
  }
  const schedules = new Map<string, ReturnType<typeof schedule>>();
  function service(base: string, sizing: boolean, periodBase = base) {
    const key = base + (sizing ? '/amortizing_sizing_service' : '/scheduled_service');
    if (!schedules.has(key)) schedules.set(key, schedule(doc, base, sizing, checks, periodBase));
    return schedules.get(key)!;
  }
  for (const loan of loans) {
    sizingDrivers(doc, `${loan}/sizing_metrics`, checks);
    const ltc = `${loan}/sizing_metrics/ltc`;
    if (reader.value(ltc) != null) {
      const e = new Evidence(doc);
      const amount = e.number(`${loan}/loan_amount`, true);
      const costs = blocks(doc, 'sources_uses');
      const selected = resolveRoleBlock(doc.sections.sources_uses, 'sources_uses');
      const home = costs.find(([, block]) => block === selected.block);
      if (!home && costs.length)
        e.issues.push(
          diagnostic('REQ-04', '/sections/sources_uses', { candidate_paths: costs.map(([p]) => p).sort() }),
        );
      const cost =
        home || !costs.length
          ? e.positive(`${home?.[0] ?? '/sections/sources_uses'}/content/uses/total`)
          : undefined;
      checks.push(e.compare(ltc, amount && cost && amount.div(cost), 'ltc', '%'));
    }
    if (
      reader.value(`${loan}/scheduled_service`) != null ||
      reader.value(`${loan}/annual_debt_service`) != null
    )
      service(loan, false);
    if (
      reader.value(`${loan}/amortizing_sizing_service`) != null ||
      reader.value(`${loan}/amortizing_sizing_annual_debt_service`) != null
    )
      service(loan, true);
    const basis = reader.value(`${conventions}/ltv_basis`);
    if (typeof basis === 'string') {
      const path = `${loan}/ltv_basis`;
      const value = reader.value(path);
      const e = new Evidence(doc);
      if (value == null) e.choice(path, ['purchase-price', 'underwritten-value', 'total-project-cost']);
      else if (value !== basis) e.issues.push(mismatch(path, basis, String(value)));
      checks.push({
        check: 'ltv_basis',
        path,
        state: value == null ? 'unverifiable' : value === basis ? 'verified' : 'failed',
        diagnostics: e.issues,
      });
    }
  }
  function unique(e: Evidence, section: string, candidates: string[]) {
    const path = `/sections/${section}`;
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1)
      e.issues.push(
        diagnostic('REQ-04', path, { candidate_paths: candidates.map((p) => p.slice(0, -8)).sort() }),
      );
    else e.missing(path, 'object');
  }
  function available(l: string, w: Window) {
    const point = reader.value(`${l}/point_in_time`);
    const role = reader.value(`${l}/_role`);
    return (
      (point === undefined || point === w.point) &&
      (role === undefined || role === 'senior' || role === 'primary')
    );
  }
  function ratio(t: Target) {
    const { path, check, local, loan } = t;
    const e = new Evidence(doc);
    const dscr = check.startsWith('dscr_');
    const unit = dscr ? 'x' : '%';
    const result = (value?: Q) => {
      const c = e.compare(path, value, check, unit, t.mode === 'compute');
      if (t.period !== undefined) c.period = t.period;
      checks.push(c);
    };
    // An absent comparison or invalid statement takes precedence over operand requests.
    const target = read(doc, path);
    if (target.value == null && t.mode !== 'compute') {
      e.issues.push(
        diagnostic('REQ-02', target.at, target.at === path ? { expected_type: 'number', unit } : { expected_type: 'object' }),
      );
    } else if (target.value != null) e.number(path);
    if (e.issues.length) {
      checks.push({
        check,
        path,
        state: 'unverifiable',
        diagnostics: e.issues,
        ...(finite(target.value) && { stated: target.value }),
        ...(t.period !== undefined && { period: t.period }),
      });
      return;
    }
    if (path !== `${quick}/${check}` && !loan) {
      e.issues.push(diagnostic('REQ-05', path, { rule: check }));
      return result();
    }
    const basis = check.endsWith('_noi') ? 'noi' : 'ncf';
    const choice = e.choice(t.selector, dscr ? services : balances);
    e.choice(`${conventions}/reserves_placement`, placements);
    let model: string | undefined;
    let window: Window | undefined;
    if (loan) {
      window = windowOf(e, t.inplace ? local! : loan);
      if (!local) {
        const matching = window ? models.filter((m) => matches(e, m, window!)) : models;
        if (!matching.length && models.length) {
          const p = models[0];
          if (window && windowOf(e, p)) e.issues.push(issue(`${p}/coverage_period`, 'interval_order'));
        } else model = unique(e, 'noi_model', matching);
      }
    } else {
      const eligible = models.filter((m) => {
        const w = windowOf(new Evidence(doc), m);
        return w && loans.some((l) => matches(e, l, w) && available(l, w));
      });
      model = unique(e, 'noi_model', eligible.length ? eligible : models);
      if (model) window = windowOf(e, model);
    }
    const candidates = loans.filter((l) => {
      const role = e.value(`${l}/_role`);
      return window
        ? available(l, window) && (t.inplace || matches(e, l, window))
        : role === undefined || role === 'senior' || role === 'primary';
    });
    const seniors = candidates.filter((l) => e.value(`${l}/_role`) === 'senior');
    let selected: string | undefined;
    if (!candidates.length && loans.length) {
      const p = loan ?? loans[0];
      if (windowOf(e, p))
        e.issues.push(
          issue(
            p + (window && matches(e, p, window) ? '/point_in_time' : '/coverage_period'),
            'interval_order',
          ),
        );
    } else selected = unique(e, 'debt_structure', seniors.length ? seniors : candidates);
    if (!window && selected && !loan) windowOf(e, selected);
    if (loan && selected && selected !== loan) e.issues.push(diagnostic('REQ-05', loan, { rule: 'senior' }));
    const numerator = local ? income(local, basis, e) : model ? income(model, basis, e) : undefined;
    let denominator: Amount;
    const source = local ?? selected;
    if (source && choice) {
      if (dscr) {
        const s = service(source, choice === 'amortizing-constant', local && !t.inplace ? loan : source);
        denominator = s.sum ? e.positive(s.path, s.sum) : e.positive(s.totalPath);
        if (!s.sum && e.value(s.totalPath) == null)
          e.issues.push(...s.issues.filter((d) => d.path !== s.path || e.value(s.path) != null));
      } else
        denominator = e.positive(source + (choice === 'loan-at-close' ? '/loan_amount' : '/opening_balance'));
    }
    result(numerator && denominator && numerator.div(denominator));
  }
  for (const t of targets) ratio(t);
  for (const c of checks)
    c.diagnostics = [...new Map(c.diagnostics.map((d) => [JSON.stringify(d), d])).values()];
  return checks;
}
