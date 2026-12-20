"""Independent dictionary statements under ProtocolII.2/RFC0079/0099/0100.

The dictionary is normative data, not a copied starter pack. Every current bound
home is inspected; raw expressions quantize once at authored comparison precision.
"""
from calendar import monthrange
from dataclasses import replace
from datetime import date
import re
from uwmd_binding_sources import finite
from uwmd_calc import evaluate_expression
from uwmd_calc_errors import CalcError, CalcUnavailable
from uwmd_expressions import ExpressionError
from uwmd_periods import PeriodError
from uwmd_exact import decimal, fixed, minor_units, Fraction
from uwmd_spec_data import metric_dictionary
from uwmd_validation_selection import current_blocks, field


def _precision(token, value):
    if not isinstance(token,str) or re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?',token) is None:
        raise CalcError('CALC-TYPE-001','Original decimal numeric token is required')
    if float(token)!=value:
        raise CalcError('CALC-TYPE-001','Numeric token does not describe the current statement')
    coefficient,_,exponent=token.lower().partition('e')
    return max(0,len(coefficient.partition('.')[2])-int(exponent or 0))


def _pointer(path):
    return '/'+ '/'.join(part.replace('~','~0').replace('/','~1') for part in path.split('.'))


def dictionary_entries(asset_class):
    dictionary=metric_dictionary()
    return [entry for collection in ('calculations','size_intensives')
            for entry in dictionary.get(collection,()) if asset_class in entry['asset_classes']]


def metric_value(document,entry,context=None):
    try:
        if entry['null_semantics']=='positive_size_denominator':
            # Only declared registered property/component sizes are governed by this
            # guard; ordinary signed operands retain their expression semantics.
            from uwmd_size_contract import SIZE_CONTRACT
            from uwmd_calc import _Inputs
            inputs=_Inputs(document,context or {},entry.get('section_roles',{}),{})
            for path in entry['input_paths']:
                section,_,tail=path.partition('.')
                if section in ('property','components') and tail in SIZE_CONTRACT.get(section,{}):
                    value=field(inputs.section(section),tail)
                    if finite(value) and value<0:
                        return None,'negative_size_denominator'
        value=evaluate_expression(entry['formula'],document,context=context,roles=entry.get('section_roles',{}),exact=True,metric=entry['id'])
        return (value,None) if isinstance(value,Fraction) else (None,'missing_usable_inputs')
    except (CalcError,ExpressionError,PeriodError) as error:
        return None,error.code
    except CalcUnavailable as error:
        return None,str(error)


def _window(payload):
    period = field(payload, 'coverage_period')
    start, end, point = (field(period, k) for k in ('start', 'end_exclusive', 'point_in_time'))
    if point not in ('closing', 'stabilization') or not isinstance(start, str) or not isinstance(end, str):
        return None
    try:
        first = date.fromisoformat(start)
        day = min(first.day, monthrange(first.year + 1, first.month)[1])
        if first.isoformat() == start and first.replace(year=first.year + 1, day=day).isoformat() == end:
            return start, point
    except ValueError:
        pass
    return None


def _coverage_value(document, entry, binding, selector, home, local):
    if not isinstance(selector, str) or not selector or field(
            document.frontmatter.value, 'conventions.reserves_placement') not in ('above-noi', 'below-noi'):
        return None, 'REQ-01'
    key = 'debt_yield_balance' if binding['selector'] == 'balance' else 'dscr_debt_service'
    context = {'overrides': {'conventions.' + key: selector}}
    scope = local.rsplit('.', 3)[0] if local.startswith(('stress_dscr.', 'sizing_metrics.inplace.')) else None
    inplace = scope == 'sizing_metrics.inplace'
    anchor = home[0].parsed.value if home else None
    window = _window(field(anchor, scope) if inplace else anchor)
    if home and not window:
        return None, 'REQ-02'
    models = current_blocks(document, 'noi_model')
    eligible = []
    for loan in current_blocks(document, 'debt_structure'):
        payload = loan.parsed.value
        period = window if inplace else _window(payload)
        if not period or window and window != period:
            continue
        if payload.get('_role', 'senior') not in ('senior', 'primary') or payload.get('point_in_time', period[1]) != period[1]:
            continue
        if scope or any(_window(m.parsed.value) == period for m in models):
            eligible.append(loan)
    candidates = [loan for loan in eligible if loan.parsed.value.get('_role') == 'senior'] or eligible
    if len(candidates) > 1:
        return None, 'REQ-04'
    if not candidates or home and home[0] is not candidates[0]:
        return None, 'REQ-02'
    if scope:
        formula = re.sub(r'\b(?:noi_model|debt_structure)\.', 'debt_structure.' + scope + '.', entry['formula'])
        entry = dict(entry, formula=formula)
    else:
        matching = [m for m in models if _window(m.parsed.value) == _window(candidates[0].parsed.value)]
        if len(matching) != 1:
            return None, 'REQ-04' if matching else 'REQ-02'
        candidates.extend(matching)
    subject = replace(document, source=replace(document.source, blocks=tuple(candidates)))
    value, reason = metric_value(subject, entry, context)
    return value, 'REQ-02' if reason == 'missing_usable_inputs' else reason


def verify_stated_metrics(document):
    asset_class=document.frontmatter.value.get('asset_class')
    dictionary=metric_dictionary()
    bindings=dictionary['statement_bindings']
    evidence=[]
    counts=dict(verified=0,failed=0,unverifiable=0)
    for entry in dictionary_entries(asset_class):
        identifier=entry['id']
        entry_binding = bindings.get('array_entries', {}).get(identifier)
        quick = 'quick_metrics.' + identifier
        front = document.frontmatter
        selector = field(front.value, quick + '_' + entry_binding['selector']) if entry_binding else None
        homes = [(quick, field(front.value, quick), front.numbers, None, selector)]
        paths=[] if entry_binding else [section+'.'+identifier for section in bindings['output_sections']]
        paths.extend(bindings['aliases'].get(identifier,()))
        seen=set()
        for path in paths:
            if path in seen: continue
            seen.add(path)
            section,_,tail=path.partition('.')
            for block in current_blocks(document,section):
                variant=dict(block.attributes).get('variant')
                label=section+('['+variant+']' if variant is not None else '')+'.'+tail
                payload = field(block.parsed.value, tail)
                if not entry_binding:
                    homes.append((label, payload, block.parsed.numbers, (block, tail), None))
                elif isinstance(payload, list):
                    for index, row in enumerate(payload):
                        suffix = f".{index}.{entry_binding['value']}"
                        homes.append((f"{label}[{index}].{entry_binding['value']}", field(row, entry_binding['value']), block.parsed.numbers,
                                      (block, tail + suffix), field(row, entry_binding['selector'])))
        if entry['null_semantics']=='finite_stated_number':
            # XIII raw-size selectors have their own registered property home,
            # not calculation output aliases or frontmatter quick_metrics.
            homes=[]
            for block in current_blocks(document,'property'):
                variant=dict(block.attributes).get('variant')
                path='property'+('['+variant+']' if variant is not None else '')+'.'+entry['path']
                homes.append((path,field(block.parsed.value, entry['path']),block.parsed.numbers,(block,entry['path']),None))
        for path,stated,tokens,home,selector in homes:
            local='quick_metrics.'+identifier if home is None else home[1]
            if not finite(stated): continue
            token=next((token.lexeme for token in tokens if token.pointer==_pointer(local)),None)
            try:
                if token is None or float(token) != stated:
                    raise CalcError('REQ-06', 'stated_precision')
                statement, s = decimal(token)
            except CalcError as error:
                counts['unverifiable'] += 1
                evidence.append(dict(id=identifier, path=path, stated=stated, state='unverifiable',
                                     computed=None, reason=error.code))
                continue
            # Check a physical home against its own operands, including component
            # variants. Numeric overrides would discard the original source tokens.
            subject = document
            context = {}
            if home is not None and (entry['null_semantics'] == 'finite_stated_number' or
                    identifier == 'land_carry_noi' and home[0].section == 'noi_model'):
                block = home[0]
                subject = replace(document, source=replace(document.source, blocks=(block,)))
                variant = dict(block.attributes).get('variant')
                if variant is not None:
                    context = {'sectionVariants': {block.section: variant}}
            if entry_binding:
                value, reason = _coverage_value(document, entry, entry_binding, selector, home, local)
            else:
                value, reason = metric_value(subject, entry, context)
            item=dict(id=identifier,path=path,stated=stated,stated_decimals=s,state='unverifiable',computed=None)
            if value is None:
                item['reason']=reason
            else:
                try:
                    r = entry['round_to'] if 'round_to' in entry else minor_units(document.frontmatter.value.get('currency_code'))
                    d = 0 if r is None else min(max(s, entry['minimum_stated_decimals']), r)
                    computed = value if r is None else fixed(value, d)
                    comparison = statement if r is None else fixed(statement, d)
                    item.update(computed=float(computed), comparison=float(comparison), comparison_decimals=d,
                                state='verified' if computed == comparison else 'failed')
                except CalcError as error:
                    item['reason'] = error.code
            counts[item['state']]+=1
            evidence.append(item)
    return dict(rule_set=document.frontmatter.value['uw_version'],asset_class=asset_class,counts=counts,evidence=evidence)
