"""RFC 0135 decimal-core-1. No floating point or Decimal context."""
import calendar
import datetime
from fractions import Fraction
import re

from uwmd_calc_errors import CalcError

TOKEN = re.compile(r'(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?')
LIMIT = 10**4096
MISSING = object()
# ISO 4217 List One (SIX, 2026-09-17), see Format §2.2. N.A. codes have no posting scale.
UNITS = {}
UNITS.update(dict.fromkeys('BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(), 0))
UNITS.update(dict.fromkeys('AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD'.split(), 2))
UNITS.update(dict.fromkeys('BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP'.split(), 2))
UNITS.update(dict.fromkeys('DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF'.split(), 2))
UNITS.update(dict.fromkeys('IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL'.split(), 2))
UNITS.update(dict.fromkeys('MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR'.split(), 2))
UNITS.update(dict.fromkeys('NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP'.split(), 2))
UNITS.update(dict.fromkeys('SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD'.split(), 2))
UNITS.update(dict.fromkeys('USN UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG'.split(), 2))
UNITS.update(dict.fromkeys('BHD IQD JOD KWD LYD OMR TND'.split(), 3))
UNITS.update(dict.fromkeys('CLF UYW'.split(), 4))


def minor_units(unit):
    if unit is None:
        raise CalcError('REQ-02', 'currency_code')
    if not isinstance(unit, str) or unit not in UNITS:
        raise CalcError('REQ-05', 'currency_code')
    return UNITS[unit]


def bounded(value):
    if abs(value.numerator) >= LIMIT or value.denominator >= LIMIT:
        raise CalcError('NUM-03', 'intermediate_digits')
    return value


def decimal(token):
    if token is MISSING:
        raise CalcError('REQ-02', 'absent')
    if token is None:
        raise CalcError('REQ-03', 'null')
    if not isinstance(token, str):
        raise CalcError('NUM-02', 'decimal_grammar')
    if len(token) > 128 or len(token.encode()) > 128:
        raise CalcError('NUM-03', 'token_bytes')
    match = TOKEN.fullmatch(token)
    if not match:
        raise CalcError('NUM-02', 'decimal_grammar')
    sign, whole, tail, power = match.groups('')
    exponent = int(power or '0')
    places = len(tail) - exponent
    if len(whole + tail) > 38 or abs(exponent) > 128 or places > 18:
        raise CalcError('NUM-03', 'decimal_limits')
    coefficient = int(sign + whole + tail) * 10**max(0, -places)
    places = max(0, places)
    if abs(coefficient) >= 10**38:
        raise CalcError('NUM-03', 'decimal_digits')
    return Fraction(coefficient, 10**places), places


def check_scale(places, explicit=False):
    if type(places) is not int or not (-12 if explicit else 0) <= places <= 12:
        raise CalcError('NUM-02', 'round_scale')


def fixed(value, places):
    check_scale(places, True)
    scaled = abs(value) * Fraction(10)**places
    units, remainder = divmod(scaled.numerator, scaled.denominator)
    if remainder * 2 >= scaled.denominator:
        units += 1
    units *= 10**max(0, -places)
    if units >= 10**38:
        raise CalcError('NUM-03', 'decimal_digits')
    digits = str(units).zfill(places + 1)
    if places > 0:
        digits = digits[:-places] + '.' + digits[-places:]
    return ('-' if units and value < 0 else '') + digits


def civil(text, eom=False):
    if not isinstance(text, str) or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', text):
        raise CalcError('NUM-02', 'calendar_date')
    y, m, d = map(int, text.split('-'))
    if not 1 <= m <= 12 or not 1 <= d <= calendar.monthrange(y, m)[1]:
        raise CalcError('NUM-02', 'calendar_date')
    if eom and d != calendar.monthrange(y, m)[1]:
        raise CalcError('NUM-02', 'end_of_month_anchor')
    return y, m, d


def monthly_boundary(anchor, months, end_of_month=False):
    y, m, d = civil(anchor, end_of_month)
    if type(months) is not int:
        raise CalcError('NUM-02', 'calendar_date')
    year, month = divmod(y * 12 + m - 1 + months, 12)
    if not 0 <= year <= 9999:
        raise CalcError('NUM-02', 'calendar_date')
    last = calendar.monthrange(year, month + 1)[1]
    return f'{year:04}-{month + 1:02}-{last if end_of_month else min(last, d):02}'


def ordinal(y, m, d):
    # Gregorian cycles repeat every 400 years, including year zero.
    return datetime.date(y or 400, m, d).toordinal() - (0 if y else 146097)


def day_fraction(start, end, convention):
    if convention == '30/360us':
        y, m, d = start
        y2, m2, d2 = end
        d = min(30, d)
        if d == 30:
            d2 = min(30, d2)
        return Fraction(360*(y2-y) + 30*(m2-m) + d2-d, 360)
    if convention not in ('actual/360', 'actual/365f'):
        raise CalcError('REQ-05', 'accrual_convention')
    return Fraction(ordinal(*end) - ordinal(*start), 360 if convention == 'actual/360' else 365)


def posted_interest(inputs, unit):
    places = minor_units(unit)
    previous = None
    total = Fraction()
    basis = inputs.get('posting_basis')
    path = '/inputs/posting_basis'
    try:
        if not basis:
            raise CalcError('REQ-02', 'posting_basis')
        if basis not in ('per_payment', 'period_total'):
            raise CalcError('REQ-05', 'accrual_convention')
        convention = inputs['interest_accrual']
        if convention not in ('actual/360', 'actual/365f', '30/360us'):
            path = '/inputs/interest_accrual'
            raise CalcError('REQ-05', 'accrual_convention')
        payments = inputs.get('payments', [[inputs]])
        if not payments or not all(payments):
            raise CalcError('REQ-02', 'payments')
        for i, payment in enumerate(payments):
            subtotal = Fraction()
            for j, row in enumerate(payment):
                prefix = '/inputs' + (f'/payments/{i}/{j}' if 'payments' in inputs else '')
                path = prefix + '/start'
                start = civil(row['start'], previous is None and inputs.get('end_of_month'))
                if previous and start < previous:
                    raise CalcError('NUM-02', 'interval_order')
                path = prefix + '/end_exclusive'
                previous = civil(row['end_exclusive'])
                if previous <= start:
                    raise CalcError('NUM-02', 'interval_order')
                fraction = day_fraction(start, previous, convention)
                path = prefix + '/principal'
                principal = decimal(row.get('principal', MISSING))[0]
                if principal < 0:
                    raise CalcError('NUM-02', 'nonnegative')
                path = prefix + '/annual_rate'
                rate = decimal(row.get('annual_rate', MISSING))[0]
                subtotal = bounded(subtotal + bounded(bounded(principal * rate) * fraction))
            total = bounded(total + (Fraction(fixed(subtotal, places)) if basis == 'per_payment' else subtotal))
        return Fraction(fixed(total, places)) if basis == 'period_total' else total
    except CalcError as error:
        error.path = path
        raise


def run_vector(case):
    inputs, op, scale = case['inputs'], case['operation'], case['scale']
    path = '/model'
    try:
        if case['model'] != 'decimal-core-1':
            raise CalcError('REQ-05', 'model')
        path = '/scale'
        check_scale(scale, op == 'quantize')
        if op == 'simple_interest':
            path = '/unit'
            raw = posted_interest(inputs, case.get('unit'))
        elif op == 'quantize':
            path = '/inputs/value'
            raw = decimal(inputs['value'])[0]
        elif op == 'product':
            raw = Fraction(1)
            for i, factor in enumerate(inputs['factors']):
                path = f'/inputs/factors/{i}'
                raw = bounded(raw * decimal(factor)[0])
        elif op == 'coverage':
            path = '/inputs/income'
            income = decimal(inputs.get('income', MISSING))[0]
            path = '/inputs/service'
            service = decimal(inputs.get('service', MISSING))[0]
            if service < 0:
                raise CalcError('NUM-02', 'positive_denominator')
            if not service:
                raise CalcError('NUM-01', 'division_by_zero')
            raw = bounded(income / service)
        elif op == 'income_identity':
            path = '/unit'
            minor_units(case.get('unit'))
            raw = Fraction()
            for i, amount in enumerate(inputs['amounts']):
                path = f'/inputs/amounts/{i}'
                raw = bounded(raw + decimal(amount)[0])
        else:
            raise ValueError('Unknown operation')
        path = '/statement'
        if 'minimum' in case or 'statement' in case:
            if 'statement' not in case:
                raise CalcError('REQ-06', 'stated_precision')
            stated, places = decimal(case['statement'])
            places = min(scale, max(places, case.get('minimum', 0)))
            if fixed(raw, places) != fixed(stated, places):
                return dict(state='failed', codes=['CHK-01'], path=path)
        path = '/scale'
        return dict(state='verified', value=fixed(raw, scale), codes=[])
    except CalcError as error:
        result = dict(state='unverifiable', codes=[error.code], path=getattr(error, 'path', path))
        if error.code == 'NUM-02':
            result['constraint'] = str(error)
        return result
