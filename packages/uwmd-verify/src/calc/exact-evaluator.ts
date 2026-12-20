import { CalcError } from './errors.js';
import { ExactDecimal as Q } from './exact.js';
import { resolveOperand } from './evaluator.js';
import type { Expr } from './parser.js';
import type { CalcEvaluationContext, ModuleCalcDecl } from '../protocol.js';
import { parseISODate } from './day-count.js';

type Scalar = Q | null | boolean | string;
const rational = new Set(['sum', 'avg', 'min', 'max', 'abs', 'floor', 'ceil', 'coalesce', 'if', 'round', 'is_calendar_date']);

/** Check even unreachable arms before resolving inputs. */
function preflight(root: Expr) {
  const stack = [root];
  let count = 0;
  while (stack.length) {
    if (++count > 1024) throw new CalcError('CALC-LIMIT-001', 'Expression exceeds 1024 AST nodes.');
    const node = stack.pop()!;
    switch (node.kind) {
      case 'call':
        if (!rational.has(node.name)) throw new CalcError('REQ-05', node.name);
        stack.push(...node.args);
        break;
      case 'unary': stack.push(node.operand); break;
      case 'binary': stack.push(node.left, node.right); break;
      case 'cond': stack.push(node.test, node.consequent, node.else); break;
    }
  }
}

function numeric(x: Scalar | undefined) {
  if (!(x instanceof Q)) throw new CalcError('NUM-02', 'decimal_grammar');
  return x;
}
function logical(x: Scalar | undefined) {
  if (typeof x !== 'boolean') throw new CalcError('CALC-TYPE-001', 'Expected boolean');
  return x;
}
function call(name: string, args: Scalar[]): Scalar {
  if (name === 'coalesce') return args.find(x => x !== null) ?? null;
  if (name === 'if' && args.length === 3) return logical(args[0]) ? args[1]! : args[2]!;
  if (name === 'is_calendar_date' && args.length === 1) return typeof args[0] === 'string' && !!parseISODate(args[0]);
  if (args.includes(null)) return null;
  const xs = args.map(numeric);
  if (name === 'sum' || name === 'avg') {
    const total = xs.reduce((a, b) => a.add(b), new Q(0n));
    return name === 'sum' ? total : xs.length ? total.div(new Q(BigInt(xs.length))) : null;
  }
  if (name === 'min' || name === 'max') {
    return xs.length ? xs.reduce((a, b) => (a.compare(b) < 0n) === (name === 'min') ? a : b) : null;
  }
  const [x, d] = xs;
  if (name === 'round' && xs.length === 2 && x && d) {
    if (d.d !== 1n) throw new CalcError('NUM-02', 'round_scale');
    return Q.parse(x.fixed(Number(d.n)));
  }
  if (xs.length === 1 && x) {
    if (name === 'abs') return x.n < 0n ? x.neg() : x;
    if (name === 'floor') return new Q(x.n / x.d - (x.n % x.d < 0n ? 1n : 0n));
    if (name === 'ceil') return new Q(x.n / x.d + (x.n % x.d > 0n ? 1n : 0n));
  }
  throw new CalcError('CALC-TYPE-001', `Invalid arguments for ${name}`);
}

export function evaluateExact(root: Expr, ctx: CalcEvaluationContext, roles?: ModuleCalcDecl['section_roles'], metric?: string): Scalar {
  preflight(root);
  function visit(node: Expr): Scalar {
    switch (node.kind) {
      case 'literal': return typeof node.value === 'number' ? Q.parse(node.token) : node.value;
      case 'path': case 'period_path': case 'ident': {
        const { value, token } = resolveOperand(node, ctx, roles);
        if (typeof value === 'number') return Q.parse(token);
        if (value !== null && typeof value === 'object') throw new CalcError('CALC-TYPE-001', 'Expected scalar');
        return value;
      }
      case 'call': return call(node.name, node.args.map(visit));
      case 'cond': {
        const test = visit(node.test);
        return test === null ? null : visit(logical(test) ? node.consequent : node.else);
      }
      case 'unary': {
        const x = visit(node.operand);
        return x === null ? null : node.op === '-' ? numeric(x).neg() : !logical(x);
      }
      case 'binary': {
        const op = node.op;
        // Class rules may guard a whole section before reading its fields.
        if ((op === '==' || op === '!=') && node.left.kind === 'ident' &&
            node.right.kind === 'literal' && node.right.value === null) {
          const { value } = resolveOperand(node.left, ctx, roles);
          return op === '==' ? value === null : value !== null;
        }
        const a = visit(node.left);
        if (op === '&&' || op === '||') {
          if (a === null || logical(a) === (op === '||')) return a;
          const b = visit(node.right);
          return b === null ? null : logical(b);
        }
        const b = visit(node.right);
        if (op === '==' || op === '!=') {
          const same = a instanceof Q && b instanceof Q ? a.compare(b) === 0n : a === b;
          return op === '==' ? same : !same;
        }
        if (a === null || b === null) return null;
        if (op === '+' && typeof a === 'string' && typeof b === 'string') return a + b;
        if (op === '<' || op === '>' || op === '<=' || op === '>=') {
          const c = typeof a === 'string' && typeof b === 'string' ? (a === b ? 0n : a < b ? -1n : 1n) : numeric(a).compare(numeric(b));
          return op === '<' ? c < 0n : op === '<=' ? c <= 0n : op === '>' ? c > 0n : c >= 0n;
        }
        const x = numeric(a);
        const y = numeric(b);
        if (op === '+') return x.add(y);
        if (op === '-') return x.add(y.neg());
        if (op === '*') return x.mul(y);
        if (node === root && metric && /^(dscr|debt_yield)_(noi|ncf)$/.test(metric) && y.n < 0n) throw new CalcError('NUM-02', 'positive_denominator');
        const ratio = x.div(y);
        return op === '/' ? ratio : x.add(y.mul(new Q(-(ratio.n / ratio.d))));
      }
    }
  }
  return visit(root);
}
