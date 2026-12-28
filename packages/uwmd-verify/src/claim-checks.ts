// RFC 0136. Only assertions and requested computations, never scope or readiness.
import { resolveRoleBlock } from './block-roles.js';
import { blocks, coverageChecks, isCoverage, limitIssue, read, retired } from './coverage-checks.js';
import { CalcError } from './calc/errors.js';
import { evaluateExact } from './calc/exact-evaluator.js';
import { ExactDecimal, minorUnits } from './calc/exact.js';
import { parseExpression, type Expr } from './calc/parser.js';
import { diagnostic, type Diagnostic } from './diagnostics.js';
import { statedMetricSubjects, type StatedMetricDefinition } from './metric-verification.js';
import { finite, pointerOf } from './pro-forma-address.js';
import { ruleSetFor } from './rule-sets.js';
import { resolveSectionBlock } from './section-resolution.js';
import type { ParsedUWFile, UWBlock } from './types.js';

export interface AssessmentRequest {
  check: string;
  path?: string;
  mode?: 'compare' | 'compute';
  period?: string;
}
export interface AssessmentCheck {
  check: string;
  path: string;
  state: 'verified' | 'failed' | 'unverifiable' | 'not_present' | 'not_applicable';
  diagnostics: Diagnostic[];
  period?: string;
  computed?: number;
  stated?: number;
  origins?: string[];
  predicate?: string;
}

function assess(
  parsed: ParsedUWFile,
  request: AssessmentRequest,
  path: string,
  metric?: StatedMetricDefinition,
): AssessmentCheck {
  const { check, period } = request;
  const item: AssessmentCheck = {
    check,
    path,
    state: 'unverifiable',
    diagnostics: [],
    ...(period !== undefined ? { period } : {}),
  };
  const issues = item.diagnostics;
  const target = read(parsed, path);
  if (finite(target.value)) item.stated = target.value;
  const unsupported = () => diagnostic('REQ-05', path, { rule: check });
  if (!metric) {
    const required = check === 'waterfall' ? ['distribution_waterfall'] : [];
    for (const section of required) {
      if (!parsed.sections[section])
        issues.push(diagnostic('REQ-02', `/sections/${section}`, { expected_type: 'object' }));
    }
    if (!issues.length) issues.push(unsupported());
    return item;
  }
  let statement: ExactDecimal | undefined;
  if (target.value == null) {
    if (request.mode !== 'compute') {
      issues.push(
        diagnostic(
          'REQ-02',
          target.at,
          target.at === path ? { expected_type: 'number', unit: metric.unit } : { expected_type: 'object' },
        ),
      );
      return item;
    }
  } else if (!finite(target.value)) {
    issues.push(diagnostic('NUM-02', path, { constraint: 'decimal_grammar' }));
    return item;
  } else if (target.token === undefined) {
    issues.push(diagnostic('REQ-06', path, { precision_source: path }));
    return item;
  } else {
    try {
      statement = ExactDecimal.parse(target.token);
    } catch {
      issues.push(limitIssue(path, target.token));
      return item;
    }
  }

  const parts = path.split('/');
  const sectionVariants =
    parts[1] === 'sections' && parts[3] !== 'content' && parts[4] === 'content'
      ? { [parts[2]]: parts[3].replace(/~1/g, '/').replace(/~0/g, '~') }
      : {};
  const ctx = { parsed, sectionVariants, prior_results: {}, locale: 'en-US' as const };
  const evaluate = (expr: Expr) => evaluateExact(expr, ctx, metric.section_roles, metric.id);
  const root = parseExpression(metric.formula);
  const seen = new Set<string>();
  function operand(node: Extract<Expr, { kind: 'path' }>, divisor: boolean) {
    const section = node.head;
    const homes = blocks(parsed, section);
    let block: UWBlock | null;
    try {
      block = resolveSectionBlock(parsed, section, { sectionVariants, sectionRoles: metric!.section_roles });
    } catch {
      issues.push(
        diagnostic('REQ-04', `/sections/${section}`, { candidate_paths: homes.map(([p]) => p).sort() }),
      );
      return;
    }
    if (!block) {
      issues.push(diagnostic('REQ-02', `/sections/${section}`, { expected_type: 'object' }));
      return;
    }
    const base = homes.find(([, b]) => b === block)![0];
    // VIII.2 resolves the dictionary's Y1 selector to a physical row or key.
    const segments = [...node.segments];
    if (section === 'dcf' && segments[1] === 'Y1') {
      const rows = block.content[segments[0]];
      if (Array.isArray(rows)) {
        const index = rows.findIndex((row) => row?.year === 1 || row?.year === '1' || row?.period === 'Y1');
        if (index >= 0) segments[1] = String(index);
      } else if (rows && typeof rows === 'object' && !Object.hasOwn(rows, 'Y1')) segments[1] = 'year_1';
    }
    const address = base + pointerOf(['content', ...segments]);
    const { value, at, token } = read(parsed, address);
    const basis = node.segments[0] === 'ltv_basis';
    if (value == null) {
      if (basis && value === undefined) {
        issues.push(
          diagnostic('REQ-01', at, { allowed: ['purchase-price', 'underwritten-value', 'total-project-cost'] }),
        );
      } else {
        const expected_type = at !== address ? 'object' : basis ? 'string' : 'number';
        issues.push(diagnostic(value === null ? 'REQ-03' : 'REQ-02', at, { expected_type }));
      }
    } else if (finite(value)) {
      try {
        evaluate(node);
      } catch (error) {
        issues.push(
          error instanceof CalcError && error.proto.code === 'REQ-06'
            ? diagnostic('REQ-06', at, { precision_source: at })
            : limitIssue(at, token),
        );
        return;
      }
      if (divisor && value === 0) issues.push(diagnostic('NUM-01', at, { denominator_path: at }));
      if (divisor && value < 0) issues.push(diagnostic('NUM-02', at, { constraint: 'positive_denominator' }));
    } else if (!basis) issues.push(diagnostic('NUM-02', at, { constraint: 'decimal_grammar' }));
  }

  // input_paths includes mutually exclusive alternatives. Follow the selected
  // branch, or the guard's evidence when it explicitly returns null.
  function visit(node: Expr, divisor = false): void {
    if (divisor && node.kind !== 'path' && node.kind !== 'cond') {
      const count = issues.length;
      visit(node);
      if (count !== issues.length) return;
      try {
        const value = evaluate(node);
        if (value instanceof ExactDecimal) {
          if (value.n === 0n) issues.push(diagnostic('NUM-01', path, { denominator_path: path }));
          if (value.n < 0n) issues.push(diagnostic('NUM-02', path, { constraint: 'positive_denominator' }));
        }
      } catch {
        // The final evaluation owns unsupported expressions and budget errors.
      }
      return;
    }
    if (node.kind === 'path') {
      const key = pointerOf([node.head, ...node.segments, String(divisor)]);
      if (!seen.has(key)) operand(node, divisor);
      seen.add(key);
    } else if (node.kind === 'cond') {
      let test: ReturnType<typeof evaluateExact>;
      try {
        test = evaluate(node.test);
      } catch {
        visit(node.test);
        return;
      }
      const arm = test ? node.consequent : node.else;
      if (test === null || (arm.kind === 'literal' && arm.value === null)) {
        if (node.test.kind === 'binary' && node.test.op === '>') {
          visit(node.test.left, true);
          visit(node.test.right);
        } else visit(node.test);
        if (node.consequent.kind === 'literal' && node.consequent.value === null) visit(node.else);
      } else visit(arm, divisor);
    } else if (node.kind === 'binary') {
      visit(node.left);
      visit(node.right, node.op === '/');
    } else if (node.kind === 'call') {
      for (const arg of node.args) visit(arg, divisor);
    } else if (node.kind === 'unary') visit(node.operand, divisor);
  }
  visit(root);
  let ceiling = metric.round_to;
  if (ceiling === undefined) {
    const currency = parsed.frontmatter.currency_code;
    try {
      ceiling = minorUnits(currency);
    } catch {
      issues.push(
        currency == null
          ? diagnostic('REQ-02', '/frontmatter/currency_code', { expected_type: 'string' })
          : diagnostic('REQ-05', '/frontmatter/currency_code', { rule: currency }),
      );
    }
  }
  if (issues.length) {
    item.diagnostics = [...new Map(issues.map((d) => [JSON.stringify(d), d])).values()];
    return item;
  }
  try {
    const value = evaluate(root);
    if (!(value instanceof ExactDecimal)) {
      issues.push(unsupported());
      return item;
    }
    const scale = statement?.canonical?.split('.')[1]?.length ?? 0;
    const places =
      ceiling == null
        ? null
        : statement
          ? Math.min(ceiling, Math.max(metric.minimum_stated_decimals, scale))
          : ceiling;
    const expected = places === null ? value.canonical! : value.fixed(places);
    item.computed = Number(expected);
    if (!statement) item.state = 'not_present';
    else {
      const actual = places !== null && scale > places ? statement.fixed(places) : statement.canonical!;
      item.state =
        ExactDecimal.parse(expected).compare(ExactDecimal.parse(actual)) === 0n ? 'verified' : 'failed';
      if (item.state === 'failed')
        issues.push(diagnostic('CHK-01', path, { expected, actual, unit: metric.unit }));
    }
  } catch (error) {
    issues.push(error instanceof CalcError && error.proto.code === 'NUM-03' ? limitIssue(path) : unsupported());
  }
  return item;
}

export function claimChecks(parsed: ParsedUWFile, requests: readonly AssessmentRequest[]): AssessmentCheck[] {
  const dict = ruleSetFor(parsed).metric_dictionary;
  const asset =
    parsed.frontmatter.asset_class ||
    resolveRoleBlock(parsed.sections.property, 'property').block?.content.asset_class;
  const subject =
    asset && asset !== parsed.frontmatter.asset_class
      ? { ...parsed, frontmatter: { ...parsed.frontmatter, asset_class: String(asset) } }
      : parsed;
  const metrics = new Map<string, StatedMetricDefinition>();
  const subjects = new Map<string, AssessmentRequest & { path: string }>();
  function add(request: AssessmentRequest) {
    const path = request.path ?? pointerOf(['frontmatter', 'quick_metrics', request.check]);
    const key = JSON.stringify([path, request.check, request.period]);
    if (!subjects.has(key) || request.mode !== 'compute') subjects.set(key, { ...request, path });
  }
  for (const metric of [...dict.calculations, ...dict.size_intensives]) {
    if (!metric.asset_classes.some((cls) => cls === asset)) continue;
    const check = metric.id;
    if (!isCoverage(check) && !retired.has(check)) metrics.set(check, metric);
  }
  // A raw size is evidence, not an independent arithmetic comparison.
  for (const { metric, home } of statedMetricSubjects(subject).statements) {
    if (home && metrics.has(metric.id) && metric.round_to !== null) add({ check: metric.id, path: pointerOf(home) });
  }

  for (const [check, value] of Object.entries(parsed.frontmatter.quick_metrics ?? {})) {
    const metric = metrics.get(check);
    if (finite(value) && metric && metric.round_to !== null) add({ check });
  }
  const native = coverageChecks(parsed, requests, asset);
  for (const item of native) subjects.delete(JSON.stringify([item.path, item.check, item.period]));
  for (const request of requests) {
    if (isCoverage(request.check)) continue;
    if (request.path && native.some(c => c.path === request.path && c.check === request.check)) continue;
    add(request);
  }
  return [...native, ...[...subjects.values()].map(request =>
    assess(parsed, request, request.path, metrics.get(request.check)),
  )];
}
