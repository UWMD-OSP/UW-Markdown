"""Independent accepted expression execution over the current Python Document.

A stated calculation is evaluated read-only. This is no underwriting generator,
metric-completeness claim, validation fallback or Verifier-tier advertisement.
"""
from fractions import Fraction
from uwmd_exact import bounded, decimal, fixed, minor_units
import math
import re

from uwmd_calc_errors import CalcError, CalcUnavailable
from uwmd_calc_builtins import BUILTINS, call_builtin, number
from uwmd_expressions import ExpressionError, parse_expression
from uwmd_periods import PERIOD_SERIES, PeriodError, parse_period_selector, select_period_row
from uwmd_reader import APPEND, PARALLEL
from uwmd_source_lifecycle import source_superseded
from uwmd_source_validation import BLOCK_ROLES
from uwmd_numeric import quantize

_BLOCKED = frozenset(("constructor", "prototype", "__proto__"))
_ROLES = frozenset(BLOCK_ROLES)
_RESERVED = frozenset(("_meta", "_notes", "_role", "_overrides"))
_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")


def _type(message):
    raise CalcError("CALC-TYPE-001", message)


def parse_context(value):
    """Existing exact-path JSON transport; preserve explicit null and spelling."""
    if not isinstance(value, dict) or set(value) - {"sectionVariants", "overrides"}:
        _type("Calculation context requires only sectionVariants and overrides")
    for name, entries in value.items():
        if not isinstance(entries, dict):
            _type(name + " requires an object")
        for key, entry in entries.items():
            if not isinstance(key, str) or not key.strip():
                _type(name + " requires nonempty keys")
            if name == "sectionVariants":
                if key in _BLOCKED or not isinstance(entry, str) or not entry.strip():
                    _type("sectionVariants requires safe section ids and exact nonempty variants")
            elif entry is not None and type(entry) not in (str, bool, int, float):
                _type("Override requires a JSON scalar or null")
            elif type(entry) in (int, float) and not math.isfinite(number(entry)):
                _type("Override requires a finite numeric scalar")
    return value


def _period_key(key):
    # Ordinary members may have arbitrary string names. A malformed/non-period
    # name remains an ordinary missing property, not an @ selector error.
    try:
        return parse_period_selector(key)
    except PeriodError:
        return None


def _member(value, key):
    """Return the resolved value and its physical key for source-token lookup."""
    if key in _BLOCKED:
        raise CalcError("CALC-FORBIDDEN-PROP", "Forbidden property: " + key)
    if isinstance(value, dict) and key in value:
        return value[key], key
    if isinstance(value, list):
        if key == "length":
            return float(len(value)), None
        if key == "0" or key.isascii() and key.isdecimal() and not key.startswith("0"):
            if len(key) <= len(str(len(value))) and int(key) < len(value):
                return value[int(key)], key
    identity = _period_key(key)
    if identity is None:
        return None, key
    if isinstance(value, dict) and identity[0] == "year":
        actual = "year_" + str(identity[1])
        return value.get(actual), actual
    if isinstance(value, list):
        # VIII.2 ordinary member traversal is the existing first matching row
        # access. It does not acquire VIII.2a @'s all-row/duplicate admission.
        for index, row in enumerate(value):
            if not isinstance(row, dict):
                continue
            if identity[0] == "year":
                year = row.get("year")
                match = (type(year) in (int, float) and year == identity[1]
                         or isinstance(year, str) and year == str(identity[1])
                         or row.get("period") == key)
            elif identity[0] == "date":
                match = row.get("date") == identity[1] or row.get("period") == key
            else:
                match = row.get("period") == key
            if match:
                return row, str(index)
    return None, key


def _spelling(key):
    return "." + key if _IDENTIFIER.fullmatch(key) else "['" + key + "']"


def _path(reference, *, dotted_selector=False):
    result = reference.head
    for index, key in enumerate(reference.members, 1):
        result += _spelling(key)
        if reference.selector_after == index:
            result += ("." if dotted_selector else "@") + reference.selector
    return result


def _ordinary_period_alias(reference):
    # One existing member-path period spelling may use a full @ override.
    # Leaf members retain bracket spelling so literal dotted keys stay distinct.
    prefix = reference.head
    for index, key in enumerate(reference.members):
        if _period_key(key) is not None:
            return prefix + "@" + key + "".join(_spelling(leaf) for leaf in reference.members[index + 1:])
        prefix += _spelling(key)
    return None


class _Inputs:
    def __init__(self, document, context, roles, prior):
        self.document, self.context, self.roles, self.prior = document, context, roles, prior

    def section(self, section, *, period=False):
        if section.startswith("x_") or section in APPEND:
            return None
        blocks = [block for block in self.document.source.blocks
                  if block.section == section and not source_superseded(block)]
        if not blocks:
            return None
        parallel = section in PARALLEL or (any("_role" in block.parsed.value for block in blocks)
            and any("variant" in dict(block.attributes) for block in blocks))
        if parallel:
            latest = {}
            for block in blocks:
                latest[dict(block.attributes).get("variant")] = block
            if None in latest and "default" in latest:
                raise CalcUnavailable(section + ": unlabelled and literal-default identity requires the pending representation contract")
            available = {"default" if key is None else key: block for key, block in latest.items()}
        else:
            available = {dict(blocks[-1].attributes).get("variant"): blocks[-1]}
        code = "CALC-PERIOD-003" if period else "CALC-RESOLVE-002"
        def refuse(detail):
            found = ", ".join(sorted("(unkeyed)" if key is None else key for key in available))
            raise CalcError(code, section + ": " + detail + "; variants found: " + found)
        selected = None
        explicit = self.context.get("sectionVariants", {})
        if section in explicit:
            selected = available.get(explicit[section])
            if selected is None or ("_role" in selected.parsed.value and (not isinstance(selected.parsed.value["_role"], str) or selected.parsed.value["_role"] not in _ROLES)):
                refuse("explicit variant is absent or has an invalid role")
        elif not parallel:
            selected = next(iter(available.values()))
        else:
            eligible = {key: block for key, block in available.items()
                if "_role" not in block.parsed.value or isinstance(block.parsed.value["_role"], str) and block.parsed.value["_role"] in _ROLES - {"component"}}
            # Period references keep their own generic rule: no declaration role.
            preferred = None if period else self.roles.get(section)
            for role in (preferred, "primary"):
                if role is None:
                    continue
                matches = [block for block in eligible.values() if block.parsed.value.get("_role") == role]
                if len(matches) > 1:
                    refuse("consulted role " + role + " has multiple claimants")
                if matches:
                    selected = matches[0]
                    break
            if selected is None:
                selected = eligible.get("default") or eligible.get("base")
            if selected is None and len(eligible) == 1:
                selected = next(iter(eligible.values()))
            if selected is None:
                refuse("no unique eligible primary/default/base/sole statement")
        if dict(selected.attributes).get("external") == "true":
            raise CalcUnavailable(section + ": COMP-UNRESOLVED; externalized source is unavailable")
        self.source = selected.parsed
        # Expose underwriting payload, never metadata convenience wrappers.
        return {key: value for key, value in selected.parsed.value.items() if key not in _RESERVED}

    def resolve(self, reference):
        if any(key in _BLOCKED for key in (reference.head, *reference.members)):
            raise CalcError("CALC-FORBIDDEN-PROP", "Forbidden reference property")
        self.source = None
        self.keys = []
        self.is_prior = False
        period = reference.selector is not None
        if period:
            if reference.selector_after != 1 or (reference.head, reference.members[0]) not in PERIOD_SERIES:
                raise CalcError("CALC-PERIOD-001", "Unregistered period series")
            parse_period_selector(reference.selector)  # Before override, not after lookup.
        path = _path(reference)
        overrides = self.context.get("overrides", {})
        if path in overrides:
            return overrides[path]
        alternate = _path(reference, dotted_selector=True) if period else _ordinary_period_alias(reference)
        if alternate is not None and alternate in overrides:
            return overrides[alternate]
        if period:
            value = self.section(reference.head, period=True)
            if value is None:
                return None
            series = reference.members[0]
            row = select_period_row(value, reference.head, series, reference.selector)
            if row is None:
                return None
            # Selection validates the whole series. Locate that same row by identity.
            rows = value[series]
            entries = rows.items() if isinstance(rows, dict) else enumerate(rows)
            position = next(key for key, item in entries if item is row)
            self.keys.extend((series, str(position)))
            value = row
            members = reference.members[1:]
        else:
            fm = self.document.frontmatter.value
            if reference.head in fm:
                self.source = self.document.frontmatter
                self.keys.append(reference.head)
                value = fm[reference.head]
            else:
                value = self.section(reference.head)
                if value is None:
                    self.is_prior = True
                    value = self.prior.get(reference.head)
            members = reference.members
        for key in members:
            value, actual = _member(value, key)
            if actual is None:  # Computed array length has no source numeral.
                self.source = None
            else:
                self.keys.append(actual)
        # Period path is a scalar expression surface; the standalone row resolver
        # may return a row, but an expression reading only that row returns null.
        return None if period and isinstance(value, (dict, list)) else value


def _kind(value):
    if type(value) in (int, float, Fraction):
        return "number"
    return type(value)


def _binary(operator, left, right, exact=False):
    if operator in ("==", "!="):
        if _kind(left) != _kind(right):
            equal = False
        elif isinstance(left, (dict, list)):
            equal = left is right
        else:
            equal = left == right
        return equal if operator == "==" else not equal
    if left is None or right is None:
        return None
    if operator in ("<", "<=", ">", ">="):
        if _kind(left) != _kind(right) or _kind(left) not in ("number", str):
            if exact:
                raise CalcError('NUM-02', 'decimal_grammar')
            _type("Comparison requires operands of the same numeric or string type")
        if isinstance(left, str):
            left, right = (value.encode("utf-16-be", errors="surrogatepass") for value in (left, right))
        return {"<": lambda: left < right, "<=": lambda: left <= right,
                ">": lambda: left > right, ">=": lambda: left >= right}[operator]()
    if operator == "+" and isinstance(left, str) and isinstance(right, str):
        return left + right
    if exact:
        if not isinstance(left, Fraction) or not isinstance(right, Fraction):
            raise CalcError('NUM-02', 'decimal_grammar')
        if operator in ('/', '%') and not right:
            raise CalcError('NUM-01', 'division_by_zero')
        if operator == '+': return bounded(left + right)
        if operator == '-': return bounded(left - right)
        if operator == '*': return bounded(left * right)
        quotient = bounded(left / right)
        return quotient if operator == '/' else bounded(left - bounded(int(quotient) * right))
    a, b = number(left), number(right)
    if operator in ("/", "%") and b == 0.0:
        raise CalcError("CALC-DIV-ZERO", "Division by zero")
    if operator == "+": return a + b
    if operator == "-": return a - b
    if operator == "*": return a * b
    if operator == "/": return a / b
    if operator == "%":
        # Existing remainder association, not Python's divisor-sign modulo.
        quotient = a / b
        integer = quotient if not math.isfinite(quotient) else float(math.trunc(quotient))
        return a - integer * b
    raise CalcError("CALC-PARSE-001", "Unknown expression operator")


def exact_call(name, args):
    if name == 'coalesce': return next((x for x in args if x is not None), None)
    if name == 'if' and len(args) == 3:
        if type(args[0]) is not bool:
            _type("Expected boolean")
        return args[1] if args[0] else args[2]
    if name == 'is_calendar_date': return call_builtin(name, args)
    if None in args: return None
    if not all(isinstance(x, Fraction) for x in args):
        raise CalcError('NUM-02', 'decimal_grammar')
    if name in ('sum', 'avg'):
        total = Fraction()
        for x in args: total = bounded(total + x)
        if name == 'sum': return total
        return bounded(total / len(args)) if args else None
    if name == 'min': return min(args, default=None)
    if name == 'max': return max(args, default=None)
    if name == 'round' and len(args) == 2:
        if args[1].denominator != 1: raise CalcError('NUM-02', 'round_scale')
        return Fraction(fixed(args[0], int(args[1])))
    if name in ('abs', 'floor', 'ceil') and len(args) == 1:
        return Fraction({'abs': abs, 'floor': math.floor, 'ceil': math.ceil}[name](args[0]))
    _type('Invalid exact arguments')


def check_exact(tree):
    stack = [tree]
    count = 0
    while stack:
        count += 1
        if count > _Execution.MAX_NODES:
            raise CalcError("CALC-LIMIT-001", "Expression exceeds host node limit")
        node = stack.pop()
        if node[0] == 'call':
            if node[1] not in ('sum','avg','min','max','round','abs','floor','ceil','coalesce','if','is_calendar_date'):
                raise CalcError('REQ-05', node[1])
            stack.extend(node[2])
        elif node[0] == 'conditional': stack.extend(node[1:])
        elif node[0] in ('binary', 'unary'): stack.extend(node[2:])


class _Execution:
    MAX_NODES = 1024

    def __init__(self, inputs, exact=False, prior_decimals=None):
        self.prior_decimals = prior_decimals or {}
        self.exact = exact
        self.inputs, self.visited = inputs, 0

    def run(self, node, *, section_guard=False):
        self.visited += 1
        if self.visited > self.MAX_NODES:
            raise CalcError("CALC-LIMIT-001", "Expression exceeds host node limit")
        kind = node[0]
        if kind == "number": return decimal(node[1])[0] if self.exact else float(node[1])
        if kind in ("string", "boolean"): return node[1]
        if kind == "null": return None
        if kind == "reference":
            ref = node[1]
            value = self.inputs.resolve(ref)
            # Class rules may guard an entire section against null. Its member
            # operands, however, must be scalar even in equality comparisons.
            if self.exact and not section_guard and isinstance(value, (dict, list)):
                _type("Expected scalar")
            if not self.exact or type(value) not in (int, float): return value
            if self.inputs.is_prior:
                token = self.prior_decimals.get(ref.head)
                if not isinstance(token, str) or not re.fullmatch(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?', token) or float(token) != value:
                    raise CalcError('REQ-05', 'reported_decimal')
                return decimal(token)[0]
            source = self.inputs.source
            if source is not None:
                pointer = '/' + '/'.join(k.replace('~', '~0').replace('/', '~1') for k in self.inputs.keys)
                for token in source.numbers:
                    if token.pointer == pointer and float(token.lexeme) == value:
                        return decimal(token.lexeme)[0]
                raise CalcError("REQ-06", "Missing numeric source token")
            return decimal(str(value))[0]
        if kind == "call":
            name = node[1]
            if name in _BLOCKED:
                raise CalcError("CALC-FORBIDDEN-PROP", "Forbidden function property")
            if name not in BUILTINS:
                raise CalcError("CALC-RESOLVE-001", "Unknown function: " + name)
            return (exact_call if self.exact else call_builtin)(name, [self.run(argument) for argument in node[2]])
        if kind == "unary":
            value = self.run(node[2])
            if value is None:
                return None
            if node[1] == "-":
                if self.exact and not isinstance(value, Fraction):
                    raise CalcError("NUM-02", "decimal_grammar")
                return -value if self.exact else -number(value)
            if type(value) is not bool:
                _type("Logical negation requires a boolean or null")
            return not value
        if kind == "conditional":
            condition = self.run(node[1])
            if condition is None:
                return None
            if type(condition) is not bool:
                _type("Conditional requires a boolean or null")
            return self.run(node[2] if condition else node[3])
        if kind == "binary":
            operator = node[1]
            guard = (self.exact and operator in ("==", "!=") and node[2][0] == "reference"
                     and not node[2][1].members and node[3][0] == "null")
            left = self.run(node[2], section_guard=guard)
            if operator in ("&&", "||"):
                if left is None:
                    return None
                if type(left) is not bool:
                    _type("Logical operator requires booleans or null")
                if operator == "&&" and not left or operator == "||" and left:
                    return left
                right = self.run(node[3])
                if right is not None and type(right) is not bool:
                    _type("Logical operator requires booleans or null")
                return right
            return _binary(operator, left, self.run(node[3]), self.exact)
        raise CalcError("CALC-PARSE-001", "Unknown expression node")


def evaluate_expression(formula, document, *, context=None, roles=None, prior_results=None, exact=False, metric=None, prior_decimals=None):
    """Unrounded expression result; raw exceptional values stay internal."""
    context = parse_context(context if context is not None else {})
    tree = parse_expression(formula)
    if exact: check_exact(tree)
    try:
        execution = _Execution(_Inputs(document, context, roles or {}, prior_results or {}), exact, prior_decimals)
        if exact and metric in ('dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf') and tree[:2] == ('binary', '/'):
            income, service = execution.run(tree[2]), execution.run(tree[3])
            if isinstance(service, Fraction) and service < 0:
                raise CalcError('NUM-02', 'positive_denominator')
            return _binary('/', income, service, True)
        return execution.run(tree)
    except RecursionError as error:
        raise CalcError("CALC-LIMIT-001", "Expression exceeds host recursion resources") from error


def evaluate_calc(declaration, document, *, context=None, prior_results=None, prior_decimals=None):
    """Single CalcResult; source/model/context remain read-only."""
    if not isinstance(declaration, dict) or not isinstance(declaration.get("id"), str) or not declaration["id"]:
        _type("Calculation requires a nonempty authored id")
    result = {"calc_id": declaration["id"], "ok": False, "value": None}
    unit = declaration.get("unit")
    if isinstance(unit, str):
        result["unit"] = unit
    try:
        if "unit" in declaration and not isinstance(unit, str):
            _type("Calculation unit requires a string")
        model = declaration.get('model', 'binary64-fdlibm-1')
        if model not in ('decimal-core-1', 'binary64-fdlibm-1'): raise CalcError('REQ-05', 'model')
        exact = model == 'decimal-core-1'
        places = declaration.get("round_to", {"$": 2, "%": 6, "x": 4}.get(unit, 6))
        if type(places) not in (int, float) or not math.isfinite(places) or not float(places).is_integer() or not 0 <= places <= 12:
            if exact: raise CalcError("NUM-02", "round_scale")
            _type("round_to requires an integer in [0,12]")
        result["round_to"] = int(places)
        roles = declaration.get("section_roles", {})
        if not isinstance(roles, dict) or any(not isinstance(key, str) or not isinstance(role, str) or role not in _ROLES - {"component"} for key, role in roles.items()):
            _type("section_roles requires registered role values")
        value = evaluate_expression(declaration.get("formula"), document, context=context, roles=roles,
                                    prior_results=prior_results, exact=exact, metric=declaration["id"],
                                    prior_decimals=prior_decimals)
        currency = document.frontmatter.value.get('currency_code')
        if exact and unit == '$' and 'round_to' not in declaration and (value is not None or currency is not None):
            places = minor_units(currency)
            result['round_to'] = places
        if isinstance(value, Fraction):
            result['decimal'] = fixed(value, int(places))
            value = float(result['decimal'])
        elif type(value) in (int, float):
            try:
                value = quantize(value, int(places))
            except ValueError as error:
                raise CalcError("CALC-TYPE-001", "Calculation result is nonfinite or unrepresentable") from error
        if value is not None and type(value) not in (str, bool, int, float):
            _type("CalcResult requires a number, string, boolean or null")
        result.update(ok=True, value=value)
    except (CalcError, ExpressionError, PeriodError) as error:
        result["error"] = {"category": "calc", "code": error.code, "message": str(error)}
    return result
