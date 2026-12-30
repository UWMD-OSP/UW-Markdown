"""RFC 0138 native statements. Evidence stays local to its physical Envelope home."""
from fractions import Fraction

from uwmd_binding_sources import finite
from uwmd_calc_errors import CalcError
from uwmd_claims import _homes, _limit, _MISSING, _plain, _read
from uwmd_exact import bounded, civil, day_fraction, decimal, fixed, minor_units, monthly_boundary
from uwmd_validation_selection import select_section

QUICK = '/frontmatter/quick_metrics'
CONV = '/frontmatter/conventions'
SPLIT = ('dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf')
RETIRED = ('dscr', 'debt_yield', 'dscr_underwritten', 'dscr_inplace', 'debt_yield_inplace')
OPERATING = ('real_estate_taxes', 'insurance', 'management_fees', 'payroll_benefits',
             'utilities', 'repairs_maintenance', 'contract_services', 'marketing_advertising',
             'administrative', 'professional_fees')
SERVICES = {
    'actual': ('annual_debt_service', 'scheduled_service', 'scheduled_posting_basis'),
    'amortizing-constant': ('amortizing_sizing_annual_debt_service', 'amortizing_sizing_service',
                            'amortizing_sizing_posting_basis'),
}
BALANCES = {'loan-at-close': 'loan_amount', 'balance-at-period': 'opening_balance'}
SUBTOTAL = {'noi': 'net_operating_income', 'ncf': 'net_cash_flow'}
SHOCKS = ('plus_100bps', 'plus_200bps', 'plus_300bps')


def income_class(asset):
    from uwmd_validation_core import BUILTINS
    return not asset or (asset != 'land' and asset in BUILTINS)


class _Evidence:
    """A single comparison's dependencies, separate from adjacent claims."""
    def __init__(self, engine):
        self.engine = engine
        self.issues = []

    def issue(self, code, path, **params):
        item = self.engine.diagnostic(code, path, params)
        if item not in self.issues:
            self.issues.append(item)

    def inherit_limits(self, other):
        # A missing line allows a conditional quote. Invalid decimal evidence
        # cannot be laundered through a quoted subtotal.
        self.issues.extend(d for d in other.issues if d['code'] in ('NUM-02', 'NUM-03', 'REQ-06'))

    def require(self, path, kind='number'):
        value, at = _read(self.engine.model, path)
        if value is _MISSING or value is None:
            self.issue('REQ-03' if value is None else 'REQ-02', at,
                       expected_type=kind if at == path else 'object')
            return None
        return value

    def choice(self, path, allowed):
        value = self.engine.get(path)
        if value not in allowed:
            self.issue('REQ-01', path, allowed=list(allowed))
            return None
        return value

    def number(self, path, nonnegative=False):
        value = self.require(path)
        if value is None:
            return None
        token = self.engine.tokens.get(path)
        if not finite(value):
            self.issue('NUM-02', path, constraint='decimal_grammar')
        elif token is None or float(token) != value:
            self.issue('REQ-06', path, precision_source=path)
        else:
            try:
                amount = decimal(token)[0]
            except CalcError:
                self.issue('NUM-03', path, **_limit(token))
                return None
            if not nonnegative or amount >= 0:
                return amount
            self.issue('NUM-02', path, constraint='nonnegative')
        return None

    def quote(self, path):
        for issue in self.engine.limits.get(path, ()):
            if issue['code'] in ('NUM-03', 'REQ-06') or (
                    issue['code'] == 'NUM-02' and issue['params']['constraint'] != 'interval_order'):
                self.issues.append(issue)
        return self.number(path)

    def positive(self, amount, path):
        if amount == 0:
            self.issue('NUM-01', path, denominator_path=path)
        elif amount is not None and amount < 0:
            self.issue('NUM-02', path, constraint='positive_denominator')
        else:
            return amount
        return None

    def currency(self):
        code = self.engine.get('/frontmatter/currency_code')
        try:
            return minor_units(code)
        except CalcError as error:
            self.issue(error.code, '/frontmatter/currency_code', **(
                dict(expected_type='string') if code is None else dict(rule=str(code))))
            return None

    def window(self, base):
        path = base + '/coverage_period'
        if self.require(path, 'object') is None:
            return None
        start = self.require(path+'/start', 'string')
        end = self.require(path+'/end_exclusive', 'string')
        point = self.require(path+'/point_in_time', 'string')
        if point is not None and point not in ('closing', 'stabilization'):
            self.issue('REQ-02', path+'/point_in_time', expected_type='string')
            return None
        if None in (start, end, point):
            return None
        try:
            expected = monthly_boundary(start, 12)
        except CalcError:
            self.issue('NUM-02', path+'/start', constraint='calendar_date')
            return None
        if end != expected:
            self.issue('NUM-02', path+'/end_exclusive', constraint='interval_order')
            return None
        return start, end, point

    def interval(self, path, cursor, last=None):
        """Read one interval; `last` is the bound the final interval must reach."""
        dates = []
        for key in ('start', 'end_exclusive'):
            value = self.require(path+'/'+key, 'string')
            if value is None:
                return None
            try:
                dates.append(civil(value))
            except CalcError:
                self.issue('NUM-02', path+'/'+key, constraint='calendar_date')
                return None
        start, end = dates
        if start != cursor:
            self.issue('NUM-02', path+'/start', constraint='interval_order')
        if end <= start or last not in (None, end):
            self.issue('NUM-02', path+'/end_exclusive', constraint='interval_order')
        return start, end

    def emit(self, path, name=None, **extra):
        state = 'failed' if any(d['code'] == 'CHK-01' for d in self.issues) else (
            'unverifiable' if self.issues else 'verified')
        item = dict(check=name or path.rsplit('/', 1)[1], path=path, state=state,
                    diagnostics=self.issues, **extra)
        # A schedule carries two checks at one path: its interest and its sum.
        self.engine.checks[(path, name) if name == 'interest' else path] = item
        return item

    def compare(self, path, value, name=None, *, aggregate=None, **extra):
        """Compare at authored precision for ratios, currency posting scale for amounts."""
        item = self.emit(path, name, **extra)
        target = self.engine.get(path)
        if aggregate is None and finite(target):
            item['stated'] = target
        elif aggregate is not None:
            item['stated'] = float(aggregate)
        if aggregate is None and target is None and not self.issues and path not in self.engine.requests:
            del self.engine.checks[path]
            return
        statement = aggregate
        if aggregate is None and target is not None:
            statement = self.number(path)
        if name in SPLIT:
            ceiling, minimum, unit = (4, 2, 'x') if name.startswith('dscr') else (6, 3, '%')
        else:
            ceiling = minimum = self.currency()
            unit = '$'
        if self.issues or value is None:
            item['state'] = 'unverifiable'
            return
        token = self.engine.tokens.get(path)
        scale = decimal(token)[1] if statement is not None and aggregate is None else ceiling
        places = min(ceiling, max(minimum, scale))
        try:
            expected = fixed(value, places)
            if statement is None:
                item['state'] = 'not_present'
            else:
                actual = fixed(statement, places) if aggregate is not None or scale > places else _plain(token)
                if aggregate is not None:
                    item['stated'] = float(actual)
                if Fraction(actual) != Fraction(expected):
                    self.issue('CHK-01', path, expected=expected, actual=actual, unit=unit)
                    item['state'] = 'failed'
            item['computed'] = float(expected)
        except CalcError:
            self.issue('NUM-03', path, **_limit(None))
            item['state'] = 'unverifiable'


class _Coverage:
    def __init__(self, model, tokens, homes, diagnostic, requests=()):
        self.model, self.tokens, self.diagnostic = model, tokens, diagnostic
        self.homes = {key: [base+'/content' for base, _ in sources] for key, sources in homes.items()}
        self.asset = None
        self.supported = True
        self.requests = requests
        self.checks = {}
        self.incomes = {}
        self.used_income = set()
        self.services = {}
        self.limits = {}

    def get(self, path):
        value = _read(self.model, path)[0]
        return None if value is _MISSING else value

    def income(self, base):
        if base in self.incomes:
            return self.incomes[base]
        exp = base+'/expenses/'
        detail = _Evidence(self)
        lines = [detail.number(exp+key+'/value', True) for key in OPERATING]
        subtotal = None if detail.issues else sum(lines, Fraction())
        operating = _Evidence(self)
        operating.inherit_limits(detail)
        if subtotal is not None or self.asset == 'multifamily':
            detail.compare(exp+'operating_ex_reserves', subtotal)

        if subtotal is None:
            subtotal = operating.number(exp+'operating_ex_reserves', True)
        placement = operating.choice(CONV+'/reserves_placement', ('above-noi', 'below-noi'))
        reserve = exp+'replacement_reserves/value'
        if placement == 'above-noi':
            amount = operating.number(reserve, True)
            if amount is not None and subtotal is not None:
                subtotal += amount
        total = None if operating.issues else subtotal
        noi = _Evidence(self)
        noi.issues.extend(operating.issues)
        if self.get(exp+'total_operating_expenses') is not None:
            operating.compare(exp+'total_operating_expenses', total)
        egi = noi.number(base+'/income/effective_gross_income')
        net = None if noi.issues else egi - total
        ncf = _Evidence(self)
        ncf.issues.extend(noi.issues)
        self.limits[base+'/net_operating_income'] = list(noi.issues)
        noi.compare(base+'/net_operating_income', net)
        below = ncf.number(reserve, True) if placement == 'below-noi' else Fraction()
        ti = ncf.number(exp+'ti_lc/value', True)
        capex = ncf.number(exp+'recurring_capital_expenditures/value', True)
        cash = None if ncf.issues else net - below - ti - capex
        self.limits[base+'/net_cash_flow'] = list(ncf.issues)
        ncf.compare(base+'/net_cash_flow', cash)
        self.incomes[base] = dict(noi=net, ncf=cash)
        return self.incomes[base]

    def accrual(self, evidence, row, interval, convention):
        path = row+'/segments'
        segments = evidence.require(path, 'array')
        if not isinstance(segments, list) or not segments:
            if segments is not None:
                evidence.issue('REQ-02', path, expected_type='array')
            return None
        if not interval:
            return None
        cursor, end = interval
        amount = Fraction()
        for index in range(len(segments)):
            at = f'{path}/{index}'
            dates = evidence.interval(at, cursor, end if index == len(segments)-1 else None)
            principal = evidence.number(at+'/principal', True)
            rate = evidence.number(at+'/annual_rate')
            if dates:
                cursor = dates[1]
                if not evidence.issues:
                    factor = day_fraction(*dates, convention)
                    amount = bounded(amount + bounded(bounded(principal * rate) * factor))
        return amount if not evidence.issues else None

    def service(self, base, selector, window):
        field, schedule, posting = SERVICES[selector]
        path, rows = base+'/'+field, base+'/'+schedule
        if path in self.services:
            return self.services[path]
        addition = _Evidence(self)
        payments = addition.require(rows, 'array')
        total = Fraction()
        if payments and window is None:
            window = addition.window(base)
        if not isinstance(payments, list) or not payments:
            if payments is not None:
                addition.issue('REQ-02', rows, expected_type='array')
        elif window:
            cursor, end = civil(window[0]), civil(window[1])
            principal = stated_interest = accrued = Fraction()
            rules = _Evidence(self)
            aggregate = _Evidence(self)
            basis = rules.choice(base+'/'+posting, ('per_payment', 'period_total'))
            convention = rules.choice(CONV+'/interest_accrual', ('actual/360', 'actual/365f', '30/360us'))
            for index in range(len(payments)):
                row = f'{rows}/{index}'
                order = _Evidence(self)
                interval = order.interval(row, cursor, end if index == len(payments)-1 else None)
                addition.issues.extend(order.issues)
                if interval:
                    cursor = interval[1]
                interest = addition.number(row+'/interest')
                paid = addition.number(row+'/scheduled_principal', True)
                if paid is not None and interest is not None:
                    principal = bounded(principal + paid)
                    payment = bounded(interest + paid)
                    total = bounded(total + payment)
                evidence = _Evidence(self)
                evidence.issues.extend(rules.issues + order.issues)
                value = self.accrual(evidence, row, interval, convention)
                if basis == 'period_total':
                    evidence.number(row+'/interest')
                    aggregate.issues.extend(d for d in evidence.issues if d not in aggregate.issues)
                    if interest is not None:
                        stated_interest = bounded(stated_interest + interest)
                        if value is not None:
                            accrued = bounded(accrued + value)
                else:
                    evidence.compare(row+'/interest', value)
            if basis == 'period_total':
                aggregate.compare(rows, accrued, 'interest', aggregate=stated_interest)
            if selector == 'amortizing-constant' and principal == 0 and not addition.issues:
                addition.issue('REQ-05', rows, rule='positive_aggregate_principal')
        value = None if addition.issues else total
        self.limits[path] = list(addition.issues)
        if self.get(path) is not None:
            addition.compare(path, value)
            item = self.checks[path]
            if finite(self.get(path)):
                addition.positive(addition.number(path), path)
            addition.positive(value, rows)
            if item['state'] == 'verified' and addition.issues:
                item['state'] = 'unverifiable'
        elif payments is not None and addition.issues:
            addition.emit(rows)
        self.services[path] = value
        return value

    def unique(self, evidence, section, candidates):
        path = '/sections/'+section
        if len(candidates) == 1:
            return candidates[0]
        if candidates:
            evidence.issue('REQ-04', path, candidate_paths=sorted(p.removesuffix('/content') for p in candidates))
        else:
            evidence.issue('REQ-02', path, expected_type='object')
        return None

    def seniors(self, period, *, inplace=False):
        loans = self.homes.get('debt_structure', [])
        matching = [p for p in loans if self.get(p+'/_role') in (None, 'primary', 'senior')
                    and (not period or self.get(p+'/point_in_time') in (None, period.get('point_in_time')))]
        # Filter availability before preferring seniors. In-place quotes own their window.
        if period and not inplace:
            matching = [p for p in matching if self.get(p+'/coverage_period') == period]
        return [p for p in matching if self.get(p+'/_role') == 'senior'] or matching

    def ratio(self, name, path, selector_path, loan=None, local=None, shock=False):
        evidence = _Evidence(self)
        if not self.supported:
            evidence.issue('REQ-05', path, rule=name)
            evidence.emit(path, name)
            return
        target = self.get(path)
        if target is not None and evidence.number(path) is None:
            evidence.emit(path, name, **({'stated': target} if finite(target) else {}))
            return
        dscr = name.startswith('dscr')
        basis = name.rsplit('_', 1)[1]
        selector = evidence.choice(selector_path, tuple(SERVICES if dscr else BALANCES))
        evidence.choice(CONV+'/reserves_placement', ('above-noi', 'below-noi'))
        models = self.homes.get('noi_model', [])
        quick = loan is None
        if quick:
            periods = [self.get(p+'/coverage_period') for p in models]
            candidates = self.seniors(None)
            paired = sorted({p for period in periods if isinstance(period, dict) for p in self.seniors(period)})
            loan = self.unique(evidence, 'debt_structure', paired or candidates)
        if not loan:
            if not models:
                self.unique(evidence, 'noi_model', [])
            evidence.compare(path, None, name)
            return
        context = local if local and not shock else loan
        window = evidence.window(context)
        period = self.get(context+'/coverage_period')
        if window:
            if self.get(loan+'/point_in_time') not in (None, window[2]):
                evidence.issue('REQ-05', loan+'/point_in_time', rule='coverage_period')
            eligible = self.seniors(period, inplace=context != loan)
            if loan not in eligible:
                evidence.issue('REQ-05', loan, rule='senior')
            elif len(eligible) != 1:
                self.unique(evidence, 'debt_structure', eligible)
        source = local or loan
        if local:
            # A different quote needs its own operands. A coincident window
            # alone never turns underwritten figures into stressed evidence.
            income = source
        else:
            matching = [p for p in models if self.get(p+'/coverage_period') == period]
            income = self.unique(evidence, 'noi_model', matching or models)
            if income and (model_window := evidence.window(income)) and window and model_window != window:
                evidence.issue('NUM-02', (loan if quick else income)+'/coverage_period', constraint='interval_order')
        numerator = denominator = None
        if income:
            numerator = self.income(income)[basis]
            subtotal = income+'/'+SUBTOTAL[basis]
            self.used_income.add(subtotal)
            if numerator is None:
                if self.get(subtotal) is None:
                    evidence.issues.extend(self.limits.get(subtotal, ()))
                numerator = evidence.quote(subtotal)
        if selector and dscr:
            field, schedule, _ = SERVICES[selector]
            denominator = self.service(source, selector, window)
            at = source+'/'+schedule
            if denominator is None:
                at = source+'/'+field
                denominator = evidence.quote(at)
            denominator = evidence.positive(denominator, at)
        elif selector:
            at = source+'/'+BALANCES[selector]
            denominator = evidence.positive(evidence.number(at), at)
        value = None if evidence.issues else bounded(numerator / denominator)
        evidence.compare(path, value, name)

    def arrays(self, base, loan, local=False, shock=False):
        if local and self.supported and any(self.get(base+'/'+key) is not None
                                            for key in ('expenses', 'net_operating_income', 'net_cash_flow')):
            self.income(base)
        for name in SPLIT[:2] if shock else SPLIT:
            entries = self.get(base+'/'+name)
            if isinstance(entries, list):
                selector = 'dscr_debt_service' if name.startswith('dscr') else 'balance'
                for index in range(len(entries)):
                    row = f'{base}/{name}/{index}'
                    self.ratio(name, row+'/value', row+'/'+selector, loan, base if local else None, shock)

    def driver(self, evidence, base, family, binding=None):
        dscr = family == 'dscr'
        basis = evidence.choice(CONV+('/dscr_basis' if dscr else '/debt_yield_income'), ('noi', 'ncf'))
        selector = evidence.choice(CONV+('/dscr_debt_service' if dscr else '/debt_yield_balance'),
                                   tuple(SERVICES if dscr else BALANCES))
        if not basis:
            return
        name = family+'_'+basis
        if binding and name != binding:
            evidence.issue('CHK-01', base+'/binding_constraint', expected=name, actual=binding)
            return
        if not selector:
            return
        path = base+'/'+name
        entries = evidence.require(path, 'array')
        if not isinstance(entries, list):
            if entries is not None:
                evidence.issue('REQ-02', path, expected_type='array')
            return
        key = 'dscr_debt_service' if dscr else 'balance'
        matches = [f'{path}/{i}/value' for i, entry in enumerate(entries)
                   if isinstance(entry, dict) and entry.get(key) == selector]
        if not matches:
            evidence.issue('REQ-02', path, expected_type='array')
        elif len(matches) > 1:
            evidence.issue('REQ-04', path, candidate_paths=matches)
        else:
            evidence.number(matches[0])
            return matches[0]

    def sizing(self, base):
        sizing = self.get(base)
        if not isinstance(sizing, dict):
            return
        binding = sizing.get('binding_constraint')
        for family, headroom in [('dscr', 'headroom_dscr'), ('debt_yield', 'headroom_debt_yield_bps')]:
            for key in ('max_loan_at_'+family, headroom):
                if sizing.get(key) is not None:
                    evidence = _Evidence(self)
                    self.driver(evidence, base, family)
                    path = base+'/'+key
                    amount = evidence.number(path)
                    if not evidence.issues:
                        evidence.issue('REQ-05', path, rule=key)
                    evidence.emit(path, **({'stated': sizing[key]} if amount is not None else {}))
        if binding is None:
            return
        path = base+'/binding_constraint'
        evidence = _Evidence(self)
        if binding not in ('ltv', 'ltc', *SPLIT):
            evidence.issue('REQ-05', path, rule='binding_constraint')
            evidence.emit(path)
            return
        chosen = binding.rsplit('_', 1)[0] if binding in SPLIT else binding
        maxima = {}
        for family in ('ltv', 'ltc', 'dscr', 'debt_yield'):
            field = 'max_loan_at_'+family
            if (family != chosen and field not in sizing and sizing.get(family) is None
                    and not any(sizing.get(key) for key in SPLIT if key.startswith(family+'_'))):
                continue
            if family in ('dscr', 'debt_yield'):
                self.driver(evidence, base, family, binding if chosen == family else None)
            maxima[family] = evidence.number(base+'/'+field, True)
        if not evidence.issues:
            minimum = min(maxima, key=maxima.get)
            if maxima[chosen] != maxima[minimum]:
                prefix = base+'/max_loan_at_'
                evidence.issue('CHK-01', path, expected=_plain(self.tokens[prefix+minimum]),
                               actual=_plain(self.tokens[prefix+chosen]))
        evidence.emit(path)

    def exit(self, base):
        path = base+'/exit_value_gross'
        if self.get(path) is None and path not in self.requests:
            return
        evidence = _Evidence(self)
        basis = evidence.choice(CONV+'/exit_noi_basis', ('trailing-12', 'forward-12'))
        if self.get(base+'/exit_noi_measure') not in (None, 'noi'):
            evidence.issue('REQ-05', base+'/exit_noi_measure', rule='exit_noi_measure')
        noi = evidence.number(base+'/exit_noi')
        cap = base+'/exit_cap_rate'
        rate = evidence.positive(evidence.number(cap), cap)
        evidence.compare(path, None if evidence.issues else bounded(noi / rate))
        if basis:
            self.checks[path]['origins'] = [CONV+'/exit_noi_basis', path]

    def loan_arrays(self, loan):
        base = loan+'/sizing_metrics'
        self.arrays(base, loan)
        self.arrays(base+'/inplace', loan, local=True)
        for shock in SHOCKS:
            self.arrays(loan+'/stress_dscr/'+shock, loan, local=True, shock=True)

    def run(self):
        native = self.homes if self.supported else {}
        for base in native.get('noi_model', []):
            if any(self.get(base+'/'+key) is not None for key in ('expenses', 'net_operating_income', 'net_cash_flow')):
                self.income(base)
        for loan in self.homes.get('debt_structure', []):
            if not self.supported:
                self.loan_arrays(loan)
                continue
            for selector, (total, schedule, _) in SERVICES.items():
                if any(self.get(loan+'/'+key) is not None for key in (total, schedule)):
                    self.service(loan, selector, None)
            declared = self.get(CONV+'/ltv_basis')
            if declared is not None:
                evidence = _Evidence(self)
                path = loan+'/ltv_basis'
                actual = evidence.choice(path, ('purchase-price', 'underwritten-value', 'total-project-cost'))
                if actual and declared != actual:
                    evidence.issue('CHK-01', path, expected=declared, actual=actual)
                evidence.emit(path)
            self.sizing(loan+'/sizing_metrics')
            self.loan_arrays(loan)
        for name in SPLIT:
            path = QUICK+'/'+name
            if self.get(path) is not None or path in self.requests:
                selector = '_dscr_debt_service' if name.startswith('dscr') else '_balance'
                self.ratio(name, path, path+selector)
        for base in native.get('dcf', []):
            self.exit(base+'/exit_analysis')
        # Missing reconstruction evidence belongs only to a requested or
        # stated numerator, never to an unused sibling basis.
        for path in self.limits:
            if (path.endswith(('/net_cash_flow', '/net_operating_income')) and
                    self.get(path) is None and path not in self.used_income):
                self.checks.pop(path, None)
        return self.checks


def reconstructed_ratio(document, loan, model_block, scope, name, selector):
    """Use exact native operands, never a standalone quoted numerator."""
    model = dict(frontmatter=document.frontmatter.value, sections={})
    tokens = {}

    def home(block):
        base = '/sections/' + block.section + '/content'
        model['sections'][block.section] = {'content': block.parsed.value}
        tokens.update({base + t.pointer: t.lexeme for t in block.parsed.numbers})
        return base

    loan_base = home(loan)
    source = loan_base + ('/' + scope.replace('.', '/') if scope else '')
    base = source if scope else home(model_block)
    engine = _Coverage(model, tokens, {}, lambda code, path, params: dict(code=code, path=path, params=params))
    evidence = _Evidence(engine)
    basis = name[-3:]
    numerator = engine.income(base)[basis]
    if name.startswith('dscr_') and selector in SERVICES:
        period = loan_base if scope and scope.startswith('stress_dscr.') else source
        total, schedule, _ = SERVICES[selector]
        denominator = engine.service(source, selector, evidence.window(period))
        path = source+'/'+schedule
        if denominator is None:
            path = source+'/'+total
            denominator = evidence.number(path)
    elif name.startswith('debt_yield_') and selector in BALANCES:
        path = source+'/'+BALANCES[selector]
        denominator = evidence.number(path)
    else:
        return None, 'REQ-01'
    denominator = evidence.positive(denominator, path)
    if numerator is None or denominator is None:
        issues = engine.limits[base+'/'+SUBTOTAL[basis]] or evidence.issues
        return None, issues[0]['code'] if issues else 'REQ-02'
    return bounded(numerator / denominator), None


def reconstructed_income(document):
    """Current §4.5 reconstruction for CC-05, without a stated NOI/NCF fallback."""
    selected = select_section(document, 'noi_model').block
    prop = select_section(document, 'property').block
    asset = document.frontmatter.value.get('asset_class') or (prop and prop.parsed.value.get('asset_class'))
    if selected is None or not income_class(asset):
        return dict(noi=None, ncf=None)
    model = document.projection()
    base = next(p for p, source in _homes(document, model, 'noi_model') if source is selected.parsed) + '/content'
    tokens = {base+t.pointer: t.lexeme for t in selected.parsed.numbers}
    engine = _Coverage(model, tokens, {}, lambda code, path, params: dict(code=code, path=path, params=params))
    return {key: float(value) if value is not None else None for key, value in engine.income(base).items()}


def coverage_checks(model, tokens, homes, diagnostic, requests, asset):
    engine = _Coverage(model, tokens, homes, diagnostic, requests)
    engine.asset = asset
    engine.supported = income_class(asset)
    return engine.run()
