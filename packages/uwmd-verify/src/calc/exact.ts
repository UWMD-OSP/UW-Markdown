import { CalcError } from './errors.js';

const limit = 10n ** 4096n;
const abs = (n: bigint) => n < 0n ? -n : n;
const ten = (n: number) => 10n ** BigInt(n);
// ISO 4217 List One (SIX, 2026-09-17), see Format §2.2. N.A. codes have no posting scale.
const units = new Map<string, number>();
for (const code of 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' ')) units.set(code, 0);
for (const code of 'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD'.split(' ')) units.set(code, 2);
for (const code of 'BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP'.split(' ')) units.set(code, 2);
for (const code of 'DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF'.split(' ')) units.set(code, 2);
for (const code of 'IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL'.split(' ')) units.set(code, 2);
for (const code of 'MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR'.split(' ')) units.set(code, 2);
for (const code of 'NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP'.split(' ')) units.set(code, 2);
for (const code of 'SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD'.split(' ')) units.set(code, 2);
for (const code of 'USN UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG'.split(' ')) units.set(code, 2);
for (const code of 'BHD IQD JOD KWD LYD OMR TND'.split(' ')) units.set(code, 3);
for (const code of 'CLF UYW'.split(' ')) units.set(code, 4);

export function minorUnits(code: unknown): number {
  if (code == null) throw new CalcError('REQ-02', 'currency_code');
  const scale = typeof code === 'string' ? units.get(code) : undefined;
  if (scale === undefined) throw new CalcError('REQ-05', 'currency_code');
  return scale;
}

export function checkScale(d: number, explicit = false): void {
  if (!Number.isInteger(d) || d < (explicit ? -12 : 0) || d > 12) throw new CalcError('NUM-02', 'round_scale');
}

function render(coefficient: bigint, d: number): string {
  const digits = abs(coefficient).toString().padStart(d + 1, '0');
  if (digits.length > 38) throw new CalcError('NUM-03', 'decimal_digits');
  return (coefficient < 0n ? '-' : '') + (d ? `${digits.slice(0, -d)}.${digits.slice(-d)}` : digits);
}

/** Reduced rational; canonical spelling only exists for source decimals. */
export class ExactDecimal {
  readonly n: bigint;
  readonly d: bigint;
  constructor(n: bigint, d = 1n, readonly canonical?: string) {
    if (!d) throw new CalcError('NUM-01', 'division_by_zero');
    let a = abs(n);
    let b = abs(d);
    while (b) [a, b] = [b, a % b];
    this.n = n / (d < 0n ? -a : a);
    this.d = abs(d) / a;
    if (abs(this.n) >= limit || this.d >= limit) throw new CalcError('NUM-03', 'intermediate_digits');
  }

  static parse(token: unknown): ExactDecimal {
    if (token === undefined) throw new CalcError('REQ-02', 'absent');
    if (token === null) throw new CalcError('REQ-03', 'null');
    if (typeof token !== 'string') throw new CalcError('NUM-02', 'decimal_grammar');
    if (token.length > 128 || new TextEncoder().encode(token).length > 128) throw new CalcError('NUM-03', 'token_bytes');
    const match = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(token);
    if (!match) throw new CalcError('NUM-02', 'decimal_grammar');
    const [, sign, whole, fraction = '', exponent = '0'] = match;
    const shift = Number(exponent) - fraction.length;
    const scale = Math.max(0, -shift);
    const digits = whole! + fraction;
    if (digits.length > 38 || Math.abs(Number(exponent)) > 128 || scale > 18) throw new CalcError('NUM-03', 'decimal_limits');
    const n = BigInt(sign! + digits) * ten(Math.max(0, shift));
    return new ExactDecimal(n, ten(scale), render(n, scale));
  }

  add(b: ExactDecimal) { return new ExactDecimal(this.n * b.d + b.n * this.d, this.d * b.d); }
  neg() { return new ExactDecimal(-this.n, this.d); }
  mul(b: ExactDecimal) { return new ExactDecimal(this.n * b.n, this.d * b.d); }
  div(b: ExactDecimal) { return new ExactDecimal(this.n * b.d, this.d * b.n); }
  compare(b: ExactDecimal) { return this.n * b.d - b.n * this.d; }

  fixed(d: number): string {
    checkScale(d, true);
    const a = abs(this.n) * ten(Math.max(d, 0));
    const factor = ten(Math.max(-d, 0));
    const b = this.d * factor;
    const q = a / b + (2n * (a % b) >= b ? 1n : 0n);
    return render((this.n < 0n ? -q : q) * factor, Math.max(d, 0));
  }

  matches(statement: string | undefined, minimum: number, ceiling: number): boolean {
    if (statement === undefined) throw new CalcError('REQ-06', 'stated_precision');
    const stated = ExactDecimal.parse(statement);
    const scale = stated.canonical!.split('.')[1]?.length ?? 0;
    const d = Math.min(Math.max(scale, minimum), ceiling);
    return this.fixed(d) === stated.fixed(d);
  }
}
