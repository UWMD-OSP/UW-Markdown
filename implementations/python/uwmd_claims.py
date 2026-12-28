"""RFC 0136 dictionary comparisons and explicit computations on current evidence."""
from decimal import Decimal
from fractions import Fraction
from uwmd_binding_sources import finite
from uwmd_calc import _Execution, _Inputs, _member, evaluate_expression
from uwmd_calc_errors import CalcError, CalcUnavailable
from uwmd_envelope import esc, parts
from uwmd_exact import decimal, fixed, minor_units
from uwmd_expressions import parse_expression
from uwmd_metrics import dictionary_entries
from uwmd_spec_data import metric_dictionary
from uwmd_validation_selection import current_blocks, select_section

_MISSING = object()


def _read(model, path):
    value, at = model, ''
    for key in parts(path):
        at += '/' + esc(key)
        if isinstance(value, dict):
            value = value.get(key, _MISSING)
        elif (isinstance(value, list) and key.isascii() and key.isdecimal() and
              (key == '0' or not key.startswith('0')) and len(key) <= len(str(len(value))) and int(key) < len(value)):
            value = value[int(key)]
        else:
            value = _MISSING
        if value is _MISSING or value is None:
            break
    return value, at


def _homes(document, model, section):
    base = '/sections/' + esc(section)
    entry = model['sections'].get(section, {})
    for block in current_blocks(document, section, include_external=True):
        variant = dict(block.attributes).get('variant', 'default')
        yield base if 'content' in entry else base + '/' + esc(variant), block.parsed


def _plain(token):
    # The caller has already applied the decimal-core-1 source bounds.
    value = Decimal(token)
    return format(abs(value) if value.is_zero() else value, 'f')


def _limit(token):
    if token is None:
        return dict(resource='output_digits', limit=38)
    if len(token) > 128:
        return dict(resource='token_bytes', limit=128)
    mantissa, _, power = token.lower().partition('e')
    exponent = int(power or '0')
    if abs(exponent) > 128:
        return dict(resource='exponent_magnitude', limit=128)
    if len(mantissa.partition('.')[2]) - exponent > 18:
        return dict(resource='scale', limit=18)
    return dict(resource='coefficient_digits', limit=38)


def _assess(document, model, tokens, request, metric, diagnostic):
    path, check = request['path'], request['check']
    issues = []
    item = dict(check=check, path=path, state='unverifiable', diagnostics=issues)
    if 'period' in request:
        item['period'] = request['period']

    def issue(code, at, **params):
        result = diagnostic(code, at, params)
        if result not in issues:
            issues.append(result)

    target, at = _read(model, path)
    if finite(target):
        item['stated'] = target
    if metric is None:
        required = {'waterfall': ('distribution_waterfall',)}
        for section in required.get(check, ()):
            if section not in model['sections']:
                issue('REQ-02', '/sections/' + section, expected_type='object')
        if not issues:
            issue('REQ-05', path, rule=check)
        return item

    statement = None
    if target is _MISSING or target is None:
        if request.get('mode') != 'compute':
            issue('REQ-02', at, **(dict(expected_type='number', unit=metric['unit'])
                                  if at == path else dict(expected_type='object')))
            return item
    elif not finite(target):
        issue('NUM-02', path, constraint='decimal_grammar')
        return item
    else:
        token = tokens.get(path)
        if token is None or float(token) != target:
            issue('REQ-06', path, precision_source=path)
            return item
        try:
            statement, scale = decimal(token)
        except CalcError:
            issue('NUM-03', path, **_limit(token))
            return item

    keys = parts(path)
    context = {}
    if len(keys) > 3 and keys[0] == 'sections' and keys[3] == 'content' and keys[2] != 'content':
        context = {'sectionVariants': {keys[1]: keys[2]}}
    roles = metric['section_roles']
    inputs = _Inputs(document, context, roles, {})

    size_token = None

    def operand(node, divisor):
        nonlocal size_token
        ref = node[1]
        section = ref.head
        homes = list(_homes(document, model, section))
        base = '/sections/' + section
        try:
            if inputs.section(section) is None:
                issue('REQ-02', base, expected_type='object')
                return
        except (CalcError, CalcUnavailable):
            issue('REQ-04', base, candidate_paths=sorted(p for p, _ in homes))
            return
        home = next(p for p, source in homes if source is inputs.source)
        address = home + '/content'
        parent = inputs.source.value
        for key in ref.members:
            parent, physical = _member(parent, key)
            address += '/' + esc(physical)
        value, at = _read(model, address)
        basis = ref.members[0] == 'ltv_basis'
        if value is _MISSING or value is None:
            if basis and value is _MISSING:
                issue('REQ-01', at, allowed=['purchase-price', 'underwritten-value', 'total-project-cost'])
            else:
                kind = 'object' if at != address else 'string' if basis else 'number'
                issue('REQ-03' if value is None else 'REQ-02', at, expected_type=kind)
        elif finite(value):
            try:
                _Execution(inputs, exact=True).run(node)
            except CalcError as error:
                if error.code == 'REQ-06':
                    issue('REQ-06', at, precision_source=at)
                else:
                    issue('NUM-03', at, **_limit(tokens.get(at)))
                return
            if metric['null_semantics'] == 'finite_stated_number':
                size_token = tokens[at]
            if divisor and value == 0:
                issue('NUM-01', at, denominator_path=at)
            if divisor and value < 0:
                issue('NUM-02', at, constraint='positive_denominator')
        elif not basis:
            issue('NUM-02', at, constraint='decimal_grammar')

    # A dictionary's input_paths is a union. Only require the selected arm,
    # including the evidence that caused a null guard to refuse evaluation.
    def visit(node, divisor=False):
        if divisor and node[0] not in ('reference', 'conditional'):
            count = len(issues)
            visit(node)
            if count != len(issues):
                return
            try:
                value = _Execution(inputs, exact=True).run(node)
            except (CalcError, CalcUnavailable):
                return  # final evaluation reports unsupported operations and limits
            if isinstance(value, Fraction):
                if value == 0:
                    issue('NUM-01', path, denominator_path=path)
                elif value < 0:
                    issue('NUM-02', path, constraint='positive_denominator')
            return
        if node[0] == 'reference':
            operand(node, divisor)
        elif node[0] == 'conditional':
            try:
                test = _Execution(inputs, exact=True).run(node[1])
            except (CalcError, CalcUnavailable):
                visit(node[1])
                return
            arm = node[2] if test else node[3]
            if test is None or arm[0] == 'null':
                if node[1][:2] == ('binary', '>'):
                    visit(node[1][2], True)
                    visit(node[1][3])
                else:
                    visit(node[1])
                if node[2][0] == 'null':
                    visit(node[3])
            else:
                visit(arm, divisor)
        elif node[0] == 'binary':
            visit(node[2])
            visit(node[3], node[1] == '/')
        elif node[0] == 'call':
            for arg in node[2]:
                visit(arg, divisor)
        elif node[0] == 'unary':
            visit(node[2], divisor)

    visit(parse_expression(metric['formula']))
    ceiling = metric.get('round_to')
    if 'round_to' not in metric:
        currency = model['frontmatter'].get('currency_code')
        try:
            ceiling = minor_units(currency)
        except CalcError as error:
            issue(error.code, '/frontmatter/currency_code', **(
                dict(expected_type='string') if currency is None else dict(rule=currency)))
    if issues:
        return item
    try:
        value = evaluate_expression(metric['formula'], document, context=context, roles=roles, exact=True, metric=metric['id'])
        if not isinstance(value, Fraction):
            issue('REQ-05', path, rule=check)
            return item
        places = ceiling
        if statement is not None and ceiling is not None:
            places = min(ceiling, max(metric['minimum_stated_decimals'], scale))
        expected = _plain(size_token) if places is None else fixed(value, places)
        item['computed'] = float(expected)
        if statement is None:
            item['state'] = 'not_present'
        else:
            # Format the bounded source token without changing its authored
            # scale. Only an overprecise statement crosses a rounding boundary.
            actual = fixed(statement, places) if places is not None and scale > places else _plain(token)
            item['state'] = 'verified' if Fraction(actual) == Fraction(expected) else 'failed'
            if item['state'] == 'failed':
                issue('CHK-01', path, expected=expected, actual=actual, unit=metric['unit'])
    except (CalcError, CalcUnavailable) as error:
        if isinstance(error, CalcError) and error.code == 'NUM-03':
            issue('NUM-03', path, **_limit(None))
        else:
            issue('REQ-05', path, rule=check)
    return item


def claim_checks(document, requests, diagnostic):
    from uwmd_coverage import RETIRED, SPLIT, coverage_checks, income_class
    model = document.projection()
    front = model['frontmatter']
    prop = select_section(document, 'property').block
    asset = front.get('asset_class') or (prop.parsed.value.get('asset_class') if prop else None)
    metrics = {m['id']: m for m in dictionary_entries(asset)}
    bindings = metric_dictionary()['statement_bindings']
    tokens = {'/frontmatter' + t.pointer: t.lexeme for t in document.frontmatter.numbers}
    homes = {}
    for section in model['sections']:
        homes[section] = list(_homes(document, model, section))
        for base, source in homes[section]:
            tokens.update({base + '/content' + t.pointer: t.lexeme for t in source.numbers})
    # A caller can explicitly bind a known metric to an extension scalar.
    # Extension maps use sorted array positions, not builtin variant keys.
    for section, entry in model['extensions'].items():
        base = '/extensions/' + esc(section)
        current = current_blocks(document, section, include_external=True)
        if entry['mode'] == 'single':
            sources = [(base + '/block', current[-1].parsed)]
        else:
            by_variant = {dict(b.attributes).get('variant'): b.parsed for b in current}
            sources = [(f'{base}/blocks/{index}/block', by_variant[row['variant']])
                       for index, row in enumerate(entry['blocks'])]
        for prefix, source in sources:
            tokens.update({prefix + '/content' + t.pointer: t.lexeme for t in source.numbers})
    subjects = {}

    def add(request):
        check = request['check']
        path = request.get('path', '/frontmatter/quick_metrics/' + esc(check))
        key = path, check, request.get('period')
        if key not in subjects or request.get('mode') != 'compute':
            subjects[key] = dict(request, path=path)

    for check, metric in metrics.items():
        if check in SPLIT + RETIRED or metric.get('null_semantics') == 'finite_stated_number':
            continue
        paths = [section + '.' + check for section in bindings['output_sections']]
        paths.extend(bindings['aliases'].get(check, ()))
        for home in paths:
            section, *tail = home.split('.')
            for base, _ in homes.get(section, ()):
                path = base + '/content/' + '/'.join(map(esc, tail))
                if finite(_read(model, path)[0]):
                    add(dict(check=check, path=path))
    for check, value in (front.get('quick_metrics') or {}).items():
        metric = metrics.get(check)
        if (finite(value) and check not in SPLIT + RETIRED and metric
                and metric.get('null_semantics') != 'finite_stated_number'):
            add(dict(check=check))
    for request in requests:
        add(request)
    # The sizing home is native to every income class, even when the
    # class has no separate quick LTC card. Reuse the common exact formula.
    sizing_ltc = set()
    if income_class(asset):
        for base, _ in homes.get('debt_structure', ()):
            path = base + '/content/sizing_metrics/ltc'
            if finite(_read(model, path)[0]):
                sizing_ltc.add(path)
                add(dict(check='ltc', path=path))
    native = coverage_checks(
        model, tokens, homes, diagnostic, {path for path, check, _ in subjects if check in SPLIT}, asset)
    results = [item for path, item in native.items()
               if item['check'] not in SPLIT or finite(_read(model, path)[0])]
    for (path, check, period), request in subjects.items():
        if path in native and native[path]['check'] == check:
            target, at = _read(model, path)
            missing = target is _MISSING or target is None
            if missing and check in SPLIT and request.get('mode') != 'compute':
                params = (dict(expected_type='number', unit='x' if check.startswith('dscr') else '%')
                          if at == path else dict(expected_type='object'))
                item = dict(check=check, path=path, state='unverifiable',
                            diagnostics=[diagnostic('REQ-02', at, params)])
            elif period is not None or (missing and check in SPLIT):
                item = dict(native[path])
            else:
                continue
            if period is not None:
                item['period'] = period
            results.append(item)
            continue
        metric = None if check in SPLIT + RETIRED else metrics.get(check)
        if check == 'ltc' and path in sizing_ltc and metric is None:
            metric = next(m for m in metric_dictionary()['calculations'] if m['id'] == 'ltc')
        results.append(_assess(document, model, tokens, request, metric, diagnostic))
    return results
