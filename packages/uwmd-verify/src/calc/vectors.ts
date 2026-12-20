import { postedInterest } from './accrual.js';
import { ExactDecimal as Q, checkScale, minorUnits } from './exact.js';
import { CalcError } from './errors.js';

type Vector = { model: string; scale: number; unit?: string; statement?: string; minimum?: number } & (
  | { operation: 'simple_interest'; inputs: Parameters<typeof postedInterest>[0] }
  | { operation: 'quantize'; inputs: { value: string } }
  | { operation: 'product'; inputs: { factors: string[] } }
  | { operation: 'coverage'; inputs: { income?: string | null; service?: string | null } }
  | { operation: 'income_identity'; inputs: { amounts: (string | null)[] } }
);

export function runVector(v: Vector) {
  let path = '/model';
  try {
    if (v.model !== 'decimal-core-1') throw new CalcError('REQ-05', 'model');
    path = '/scale';
    checkScale(v.scale, v.operation === 'quantize');
    let value: Q;
    switch (v.operation) {
      case 'simple_interest':
        path = '/unit';
        value = postedInterest(v.inputs, v.unit);
        break;
      case 'quantize':
        path = '/inputs/value';
        value = Q.parse(v.inputs.value);
        break;
      case 'product':
        value = new Q(1n);
        for (const [i, factor] of v.inputs.factors.entries()) {
          path = `/inputs/factors/${i}`;
          value = value.mul(Q.parse(factor));
        }
        break;
      case 'coverage': {
        path = '/inputs/income';
        const income = Q.parse(v.inputs.income);
        path = '/inputs/service';
        const service = Q.parse(v.inputs.service);
        if (service.n < 0n) throw new CalcError('NUM-02', 'positive_denominator');
        value = income.div(service);
        break;
      }
      case 'income_identity':
        path = '/unit';
        minorUnits(v.unit);
        value = new Q(0n);
        for (const [i, amount] of v.inputs.amounts.entries()) {
          path = `/inputs/amounts/${i}`;
          value = value.add(Q.parse(amount));
        }
        break;
      default: throw new TypeError('Unknown vector operation');
    }
    path = '/statement';
    if ((v.statement !== undefined || v.minimum !== undefined) && !value.matches(v.statement, v.minimum ?? 0, v.scale)) {
      return { state: 'failed', codes: ['CHK-01'], path };
    }
    path = '/scale';
    return { state: 'verified', codes: [], value: value.fixed(v.scale) };
  } catch (e) {
    if (!(e instanceof CalcError)) throw e;
    const { code, message, pointer } = e.proto;
    return { state: 'unverifiable', codes: [code], path: pointer ?? path, ...(code === 'NUM-02' ? { constraint: message } : {}) };
  }
}
