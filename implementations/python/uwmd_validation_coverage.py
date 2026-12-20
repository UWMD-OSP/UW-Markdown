"""RFC 0138 structural admission. Native checks own missing evidence and arithmetic."""
from uwmd_binding_sources import finite
from uwmd_exact import monthly_boundary
from uwmd_numeric import calendar_date
from uwmd_pro_forma import convention_choice, effective_conventions, invalid_record_choices, valid_conventions
from uwmd_validation_selection import current_blocks

SELECTORS = {"dscr_noi": "dscr_debt_service", "dscr_ncf": "dscr_debt_service",
             "debt_yield_noi": "balance", "debt_yield_ncf": "balance"}
LINES = ("real_estate_taxes", "insurance", "management_fees", "payroll_benefits", "utilities",
         "repairs_maintenance", "contract_services", "marketing_advertising", "administrative",
         "professional_fees", "replacement_reserves", "ti_lc", "recurring_capital_expenditures")
_ABSENT = object()


def _selector(key, value):
    return convention_choice("debt_yield_balance" if key == "balance" else key, value)


def _closed(obj, keys, path, reject):
    for key in obj:
        if key not in keys:
            reject(path + "." + key)


def _period(obj, path, reject, availability):
    if not isinstance(obj, dict):
        return reject(path)
    _closed(obj, ("start", "end_exclusive", "point_in_time"), path, reject)
    start, end, point = obj.get("start"), obj.get("end_exclusive"), obj.get("point_in_time")
    if not calendar_date(start):
        reject(path + ".start")
    if not calendar_date(end) or calendar_date(start) and (
            start.startswith("9999") or monthly_boundary(start, 12) != end):
        reject(path + ".end_exclusive")
    if point not in ("closing", "stabilization") or availability is not _ABSENT and availability != point:
        reject(path + ".point_in_time")


def _statements(obj, path, kind, reject):
    if not isinstance(obj, dict):
        return reject(path)
    allowed = {key: selector for key, selector in SELECTORS.items()
               if kind != "shock" or selector == "dscr_debt_service"}
    if kind != "sizing":
        if not allowed.keys() & obj.keys():
            reject(path)
        keys = {"income", "expenses", "net_operating_income", "net_cash_flow", "annual_debt_service",
                "amortizing_sizing_annual_debt_service", "scheduled_posting_basis", "amortizing_sizing_posting_basis",
                "scheduled_service", "amortizing_sizing_service"}
        if kind == "inplace":
            keys.update(("coverage_period", "loan_amount", "opening_balance"))
        _closed(obj, set(allowed) | keys, path, reject)

        def local(key):
            reject(path + "." + key)

        _model(obj, local)
        _numbers(obj, ("loan_amount", "opening_balance", "annual_debt_service", "amortizing_sizing_annual_debt_service"), local)
        _service_evidence(obj, local)
    for key, selector in allowed.items():
        if key not in obj:
            continue
        rows, home = obj[key], path + "." + key
        if not isinstance(rows, list) or not rows:
            reject(home)
            continue
        seen = set()
        for i, row in enumerate(rows):
            at = f"{home}[{i}]"
            if not isinstance(row, dict):
                reject(at)
                continue
            _closed(row, ("value", selector), at, reject)
            if not finite(row.get("value")):
                reject(at + ".value")
            if selector not in row:
                continue
            choice = row[selector]
            if not _selector(selector, choice) or choice in seen:
                reject(at + "." + selector)
            else:
                seen.add(choice)


def _schedule(rows, path, reject, segment=False):
    if not isinstance(rows, list) or not rows:
        return reject(path)
    if path == "amortizing_sizing_service" and not any(
            isinstance(row, dict) and finite(row.get("scheduled_principal")) and row["scheduled_principal"] > 0
            for row in rows):
        reject(path)
    principal, signed = ("principal", "annual_rate") if segment else ("scheduled_principal", "interest")
    for i, row in enumerate(rows):
        at = f"{path}[{i}]"
        if not isinstance(row, dict):
            reject(at)
            continue
        _closed(row, {"start", "end_exclusive", principal, signed} | (set() if segment else {"segments"}), at, reject)
        start, end = row.get("start"), row.get("end_exclusive")
        if not calendar_date(start):
            reject(at + ".start")
        if not calendar_date(end) or calendar_date(start) and start >= end:
            reject(at + ".end_exclusive")
        if not finite(row.get(principal)) or row[principal] < 0:
            reject(at + "." + principal)
        if not finite(row.get(signed)):
            reject(at + "." + signed)
        if not segment and "segments" in row:
            _schedule(row["segments"], at + ".segments", reject, True)


def _numbers(obj, keys, reject, prefix=""):
    for key in keys:
        if obj.get(key) is not None and not finite(obj[key]):
            reject(prefix + key)


def _model(obj, reject):
    _numbers(obj, ("net_operating_income", "net_cash_flow"), reject)
    if "income" in obj:
        if isinstance(obj["income"], dict):
            _numbers(obj["income"], ("effective_gross_income",), reject, "income.")
        else:
            reject("income")
    expenses = obj.get("expenses", {})
    if not isinstance(expenses, dict):
        return reject("expenses")
    for key in ("operating_ex_reserves", "total_operating_expenses"):
        amount = expenses.get(key)
        if amount is not None and (not finite(amount) or amount < 0):
            reject("expenses." + key)
    for key in LINES:
        if key not in expenses:
            continue
        line = expenses[key]
        if not isinstance(line, dict):
            reject("expenses." + key)
            continue
        value = line.get("value")
        if value is not None and (not finite(value) or value < 0):
            reject("expenses." + key + ".value")


def _service_evidence(obj, reject):
    for prefix in ("scheduled", "amortizing_sizing"):
        basis, key = prefix + "_posting_basis", prefix + "_service"
        if basis in obj and obj[basis] not in ("per_payment", "period_total"):
            reject(basis)
        if key in obj:
            _schedule(obj[key], key, reject)


def _loan(obj, reject):
    _numbers(obj, ("underwritten_noi", "underwritten_ncf", "loan_amount", "opening_balance", "annual_debt_service",
                   "amortizing_sizing_annual_debt_service"), reject)
    if obj.get("ltv_basis") is not None and not convention_choice("ltv_basis", obj["ltv_basis"]):
        reject("ltv_basis")
    _service_evidence(obj, reject)
    sizing = obj.get("sizing_metrics")
    if "sizing_metrics" in obj:
        _statements(sizing, "sizing_metrics", "sizing", reject)
    if isinstance(sizing, dict):
        if "inplace" in sizing:
            inplace = sizing["inplace"]
            _statements(inplace, "sizing_metrics.inplace", "inplace", reject)
            if isinstance(inplace, dict):
                _period(inplace.get("coverage_period"), "sizing_metrics.inplace.coverage_period", reject,
                        obj.get("point_in_time", _ABSENT))
        if "binding_constraint" in sizing and sizing["binding_constraint"] not in ("ltv", "ltc", *SELECTORS):
            reject("sizing_metrics.binding_constraint")
        _numbers(sizing, ("ltv", "ltc", "max_loan_at_ltv", "max_loan_at_ltc", "max_loan_at_dscr",
                         "max_loan_at_debt_yield", "headroom_ltv_bps", "headroom_dscr", "headroom_debt_yield_bps"),
                 reject, "sizing_metrics.")
    if "stress_dscr" in obj:
        if not isinstance(obj["stress_dscr"], dict):
            return reject("stress_dscr")
        for key, shock in obj["stress_dscr"].items():
            if key not in ("plus_100bps", "plus_200bps", "plus_300bps"):
                reject("stress_dscr." + key)
            else:
                _statements(shock, "stress_dscr." + key, "shock", reject)


def coverage_rules(ledger):
    def reject(path):
        ledger.issue("COVERAGE-001", "error", section, path, "Invalid coverage declaration at " + path)

    section = "frontmatter"
    fm = ledger.document.frontmatter.value
    record = fm.get("conventions", {})
    for key in invalid_record_choices(record):
        reject("conventions." + key if key else "conventions")
    quick = fm.get("quick_metrics")
    if quick is not None and not isinstance(quick, dict):
        reject("quick_metrics")
    if isinstance(quick, dict):
        for metric, selector in SELECTORS.items():
            key = metric + "_" + selector
            if metric not in quick and key not in quick:
                continue
            if key in quick and not _selector(selector, quick[key]):
                reject("quick_metrics." + key)
    section = "dcf"
    for block in current_blocks(ledger.document, section):
        profile = block.parsed.value.get("pro_forma")
        if not isinstance(profile, dict):
            continue
        choices = profile.get("conventions", {})
        if not valid_conventions(choices):
            reject("pro_forma.conventions")
        rels = profile.get("relationships")
        for i, rel in enumerate(rels if isinstance(rels, list) else []):
            if not isinstance(rel, dict):
                continue
            local = rel.get("conventions", {})
            # Do not attribute an invalid parent declaration to its children.
            if effective_conventions(record, choices, local) is None and not valid_conventions(local):
                reject(f"pro_forma.relationships[{i}].conventions")
    for section in ("noi_model", "debt_structure"):
        for block in current_blocks(ledger.document, section):
            obj = block.parsed.value
            if "coverage_period" in obj:
                _period(obj["coverage_period"], "coverage_period", reject,
                        obj.get("point_in_time", _ABSENT) if section == "debt_structure" else _ABSENT)
            if section == "noi_model":
                _model(obj, reject)
            else:
                _loan(obj, reject)
