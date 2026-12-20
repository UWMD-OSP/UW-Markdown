import { dayFraction, daysInMonth, isDayCountConvention, parseISODate } from './day-count.js';
import { ExactDecimal as Q, minorUnits } from './exact.js';
import { CalcError } from './errors.js';

function date(value: string, eom = false) {
  const d = parseISODate(value);
  if (!d) throw new CalcError('NUM-02', 'calendar_date');
  if (eom && d.day !== daysInMonth(d.year, d.month)) throw new CalcError('NUM-02', 'end_of_month_anchor');
  return d;
}

export function monthlyBoundary(anchor: string, months: number, endOfMonth = false): string {
  const d = date(anchor, endOfMonth);
  const index = d.year * 12 + d.month - 1 + months;
  if (!Number.isInteger(index) || index < 0 || index >= 120000) throw new CalcError('NUM-02', 'calendar_date');
  const year = Math.floor(index / 12);
  const month = index % 12 + 1;
  const last = daysInMonth(year, month);
  return [year, month, endOfMonth ? last : Math.min(last, d.day)].map((n, i) => String(n).padStart(i ? 2 : 4, '0')).join('-');
}

interface Segment { principal: string; annual_rate: string; start: string; end_exclusive: string }
type Schedule = { interest_accrual: string; posting_basis?: string; end_of_month?: boolean } &
  (Segment | { payments: Segment[][] });

export function postedInterest(schedule: Schedule, currency: string | undefined): Q {
  const scale = minorUnits(currency);
  const { interest_accrual: convention, posting_basis: basis } = schedule;
  if (!basis) throw new CalcError('REQ-02', 'posting_basis', '/inputs/posting_basis');
  if (basis !== 'per_payment' && basis !== 'period_total') {
    throw new CalcError('REQ-05', 'accrual_convention', '/inputs/posting_basis');
  }
  if (!isDayCountConvention(convention)) {
    throw new CalcError('REQ-05', 'accrual_convention', '/inputs/interest_accrual');
  }
  const payments = 'payments' in schedule ? schedule.payments : [[schedule]];
  if (!payments.length) throw new CalcError('REQ-02', 'payments');
  const post = (x: Q) => Q.parse(x.fixed(scale));
  let total = new Q(0n);
  let previous = '';
  for (const [i, rows] of payments.entries()) {
    if (!rows.length) throw new CalcError('REQ-02', 'segments');
    let payment = new Q(0n);
    for (const [j, row] of rows.entries()) {
      const path = 'payments' in schedule ? `/inputs/payments/${i}/${j}` : '/inputs';
      let field = 'start';
      try {
        const start = date(row.start, !previous && schedule.end_of_month);
        if (row.start < previous) throw new CalcError('NUM-02', 'interval_order');
        field = 'end_exclusive';
        const end = date(row.end_exclusive);
        if (row.end_exclusive <= row.start) throw new CalcError('NUM-02', 'interval_order');
        previous = row.end_exclusive;
        const [days, divisor] = dayFraction(start, end, convention);
        field = 'principal';
        const p = Q.parse(row.principal);
        if (p.n < 0n) throw new CalcError('NUM-02', 'nonnegative');
        field = 'annual_rate';
        const interest = p.mul(Q.parse(row.annual_rate)).mul(new Q(BigInt(days), BigInt(divisor)));
        payment = payment.add(interest);
      } catch (e) {
        if (e instanceof CalcError) e.proto.pointer = `${path}/${field}`;
        throw e;
      }
    }
    total = total.add(basis === 'per_payment' ? post(payment) : payment);
  }
  return basis === 'period_total' ? post(total) : total;
}
