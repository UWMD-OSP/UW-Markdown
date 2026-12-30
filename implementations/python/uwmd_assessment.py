"""RFC 0136 record admission, inventory, readiness and independent claim verdicts."""
import asyncio
from functools import lru_cache
import re

from uwmd_binding_sources import finite
from uwmd_capital_stack import DEBT
from uwmd_coverage import RETIRED, SPLIT
from uwmd_envelope import esc, parts
from uwmd_jcs import canonicalize
from uwmd_pointers import resolve_pointer
from uwmd_reader import ReaderError
from uwmd_spec_data import spec_dir, spec_json
from uwmd_validation import validate_document
from uwmd_validation_core import STAGES, _stated
from uwmd_validation_optional_shapes import _violations
from uwmd_validation_selection import current_blocks, select_section

STANDARD_SECTION_IDS = (
    "deal_context", "property", "ownership", "rent_roll", "operating_statement",
    "noi_model", "valuation", "debt_structure", "sources_uses", "dcf", "stress_tests",
    "market_analysis", "borrower_sponsor", "due_diligence", "risk_assessment",
    "compliance", "assumptions", "validation", "pipeline_log", "custom_calculations",
    "custom_scenarios", "gaps", "components", "capital_stack", "lease_up_schedule",
    "cash_flow_series", "distribution_waterfall", "reserve_accounts", "dc_capacity",
    "dc_power", "dc_revenue", "mhc_sites", "hotel_metrics", "hotel_brand", "hotel_food_beverage",
)


@lru_cache(maxsize=None)
def _registry(_directory):
    """Cache the index separately for each UWMD_SPEC_DIR."""
    registry = spec_json("diagnostics/registry.json")
    entries = {}
    for entry in registry["entries"]:
        key = entry["code"], entry["capability"]
        if key in entries:
            raise ValueError(f"Duplicate diagnostic entry {key}")
        entries[key] = entry
        entries.setdefault((entry["code"], None), entry)
    return registry["registry_version"], entries


def diagnostic(code, path, params=None, capability=None, message=None):
    _, entries = _registry(spec_dir())
    entry = entries.get((code, capability))
    if entry is None or "retired_in" in entry:
        raise ValueError(f"Unknown or retired diagnostic {code}")
    if not isinstance(path, str):
        raise ValueError("Invalid diagnostic path")
    parts(path)
    params = {} if params is None else params
    schema = entry["params_schema"]
    if _violations(params, schema, schema):
        raise ValueError(f"Invalid diagnostic parameters for {code}")
    result = {key: entry[key] for key in ("code", "domain", "capability", "severity", "reason", "action")}
    result.update(path=path, params=params)
    if message is not None:
        result["message"] = message
    return result


def _sorted_diagnostics(items):
    unique = {}
    for item in items:
        key = item["path"], item["code"], item["capability"], item.get("period", ""), canonicalize(item["params"])
        unique[key] = item
    return [unique[key] for key in sorted(unique)]


def _blocks(model, section):
    entry = model["sections"].get(section)
    if entry is None:
        return
    path = "/sections/" + esc(section)
    if "content" in entry:
        yield path, entry["content"]
    else:
        for variant, block in entry.items():
            yield path + "/" + esc(variant), block["content"]


_RATIO = re.compile(r"^(?:coverage|dscr|ltv|ltc|debt_yield|loan_per)(?:_|$)")


def _debt_evidence(value, path):
    if not isinstance(value, (list, dict)):
        return
    for key, child in (value.items() if isinstance(value, dict) else enumerate(value)):
        key = str(key)
        if key.startswith("_"):
            continue
        pointer = path + "/" + esc(key)
        if finite(child) and (
            _RATIO.match(key)
            or key in ("loan_amount", "debt_proceeds", "loan_balance") and child > 0
            or key in ("annual_debt_service", "monthly_debt_service", "debt_service", "debt_payment")
            and child != 0
        ):
            yield pointer
        else:
            yield from _debt_evidence(child, pointer)


def _exclude(checks, scope, conflicts, applies):
    predicate = "/frontmatter/" + scope
    affected = [check for check in checks if applies(check["check"])]
    conflicts.extend(check["path"] for check in affected if check.get("stated") is not None)
    issues = _sorted_diagnostics(diagnostic("CHK-02", predicate, dict(conflicting_path=path))
                                 for path in conflicts)
    if issues:
        checks.append(dict(check=scope, path=predicate, state="failed", diagnostics=issues))
    for check in affected:
        check.pop("computed", None)
        check.update(predicate=predicate, diagnostics=issues,
                     state="failed" if issues else "not_applicable")


def _retired_issues(model):
    homes = [("/frontmatter/quick_metrics", model["frontmatter"].get("quick_metrics"))]
    for section in ("valuation", "debt_structure", "noi_model", "rent_roll", "property", "components",
                    "dc_capacity", "dc_power", "dc_revenue", "mhc_sites", "hotel_metrics", "hotel_food_beverage"):
        for path, body in _blocks(model, section):
            homes.append((path + "/content", body))
            if section == "debt_structure":
                sizing = body.get("sizing_metrics")
                homes.append((path + "/content/sizing_metrics", sizing))
                if isinstance(sizing, dict):
                    homes.append((path + "/content/sizing_metrics/inplace", sizing.get("inplace")))
                stress = body.get("stress_dscr")
                if isinstance(stress, dict):
                    for key in ("plus_100bps", "plus_200bps", "plus_300bps"):
                        homes.append((path + "/content/stress_dscr/" + key, stress.get(key)))
    for base, body in homes:
        if isinstance(body, dict):
            for key in RETIRED:
                if key in body:
                    yield diagnostic("CHK-03", base + "/" + key, dict(metric=key))
            if body.get("binding_constraint") in RETIRED:
                yield diagnostic("CHK-03", base + "/binding_constraint", dict(metric=body["binding_constraint"]))


def _loan_issues(model):
    homes = [("/frontmatter/quick_metrics", model["frontmatter"].get("quick_metrics"))]
    homes.extend((path + "/content", body) for path, body in _blocks(model, "debt_structure"))
    for base, body in homes:
        if not isinstance(body, dict):
            continue
        for key in ("loan_amount", "annual_debt_service", "monthly_debt_service", *SPLIT, "ltv", "ltc"):
            amount = body.get(key)
            if amount is not None and (not finite(amount) or key == "loan_amount" and amount < 0):
                constraint = "nonnegative" if finite(amount) else "decimal_grammar"
                yield diagnostic("NUM-02", base + "/" + key, {"constraint": constraint}, "validate")


def _scope_checks(model, checks):
    fm = model["frontmatter"]
    if fm.get("financing_scope") == "all_equity":
        debt = list(_debt_evidence(fm.get("quick_metrics"), "/frontmatter/quick_metrics"))
        for section in ("debt_structure", "sources_uses", "cash_flow_series", "capital_stack"):
            for path, body in _blocks(model, section):
                debt.extend(_debt_evidence(body, path + "/content"))
        for path, body in _blocks(model, "capital_stack"):
            tranches = body.get("tranches")
            if isinstance(tranches, list):
                for index, row in enumerate(tranches):
                    if (isinstance(row, dict) and row.get("class") in DEBT
                            and finite(row.get("amount")) and row["amount"] > 0):
                        debt.append(f"{path}/content/tranches/{index}/amount")
        _exclude(checks, "financing_scope", debt, _RATIO.match)
    if fm.get("distribution_scope") == "single_owner":
        partners = [path for path, body in _blocks(model, "distribution_waterfall") if _stated(body)]
        for section in ("ownership", "capital_stack"):
            for path, body in _blocks(model, section):
                for key in ("partner_allocations", "gp_share", "lp_share", "gp_allocation", "lp_allocation"):
                    if _stated(body.get(key)):
                        partners.append(f"{path}/content/{key}")
        _exclude(checks, "distribution_scope", partners,
                 lambda name: name in ("waterfall", "distribution_waterfall"))


def _relationship_conflicts(model, checks, relationships):
    """Keep the native calculation and account for competing L1 declarations."""
    front = dict(model["frontmatter"].get("conventions") or {})
    if "debt_yield_income" in front and "debt_yield_balance" in front:
        front["debt_yield_basis"] = dict(income=front.pop("debt_yield_income"),
                                         balance=front.pop("debt_yield_balance"))
    by_path = {c["path"]: c for c in checks}
    groups = {}
    collisions = set()
    for target, profile, rel in relationships:
        check = by_path.get(target)
        if not check:
            continue
        effective = front.copy()
        for source in (profile, rel):
            if isinstance(source.get("conventions"), dict):
                effective.update(source["conventions"])
        semantic = canonicalize(dict(declaration=rel, effective_conventions=effective))
        keys = [(target, rel.get("identity"), rel.get("procedure_version"))]
        if isinstance(rel.get("id"), str):
            keys.append((rel["id"],))
        for key in keys:
            groups.setdefault(canonicalize(list(key)), {}).setdefault(semantic, set()).add(target)

        name = check["check"]
        expected = {}
        if name in SPLIT:
            dscr = name.startswith("dscr")
            field = "dscr_debt_service" if dscr else "balance"
            selector = target + "_" + field if target.startswith("/frontmatter/") else target.rsplit("/", 1)[0] + "/" + field
            try:
                choice = resolve_pointer(model, selector)
            except ValueError:
                continue
            if dscr:
                expected.update(dscr_basis=name[-3:], dscr_debt_service=choice)
            else:
                expected["debt_yield_basis"] = dict(income=name[-3:], balance=choice)
            if "reserves_placement" in front:
                expected["reserves_placement"] = front["reserves_placement"]
        elif name == "exit_value_gross" and "exit_noi_basis" in front:
            expected["exit_noi_basis"] = front["exit_noi_basis"]
        for key, value in expected.items():
            if key not in effective or value == effective[key]:
                continue
            collisions.add(target)
    for variants in groups.values():
        if len(variants) > 1:
            collisions.update(*variants.values())
    for target in collisions:
        check = by_path[target]
        check["diagnostics"].append(diagnostic("REQ-05", target, dict(rule="relationship_collision")))
        if check["state"] != "failed":
            check["state"] = "unverifiable"


def _profile_inventory(document, model, checks):
    """Account for physical L1 targets without claiming an optional procedure."""
    inputs = set()
    relationships = []
    for path, body in _blocks(model, "dcf"):
        claim = body.get("pro_forma")
        if not isinstance(claim, dict):
            continue
        base = path + "/content"
        targets = {}

        def add(target, value, origin, asserted, period=None):
            item = targets.setdefault(target, dict(value=value, origins=set(), asserted=False, period=period))
            item["origins"].add(origin)
            item["asserted"] |= asserted

        def walk(value, at, period=None):
            if finite(value):
                add(at, value, at, True, period)
            elif isinstance(value, (list, dict)):
                for key, child in (value.items() if isinstance(value, dict) else enumerate(value)):
                    if str(key).startswith("_") or at == base and key == "pro_forma":
                        continue
                    row = child if isinstance(value, list) and isinstance(child, dict) else {}
                    label = row.get("period")
                    if not isinstance(label, str):
                        label = f'Y{row["year"]}' if type(row.get("year")) is int else period
                    walk(child, at + "/" + esc(str(key)), label)

        def bind(address, origin, asserted):
            try:
                if not isinstance(address, dict) or set(address) != {"section", "variant", "pointer"}:
                    raise ValueError
                section, variant = address["section"], address["variant"]
                if section == "frontmatter" and variant is None:
                    prefix = "/frontmatter"
                else:
                    peers = current_blocks(document, section, include_external=True)
                    variants = [dict(peer.attributes).get("variant") for peer in peers]
                    variants_for_path = {"/sections/" + esc(section) + "/" + esc(v or "default"): v for v in variants}
                    paths = [p for p, _ in _blocks(model, section) if variants and
                             variants_for_path.get(p, variants[-1]) == variant]
                    if section in model["extensions"]:
                        ext = model["extensions"][section]
                        parent = "/extensions/" + esc(section)
                        if ext["mode"] == "single" and variants and variants[-1] == variant:
                            paths.append(parent + "/block")
                        for i, part in enumerate(ext.get("blocks", [])):
                            if part["variant"] == variant:
                                paths.append(f"{parent}/blocks/{i}/block")
                    peer, = paths
                    prefix = peer + "/content"
                parts(address["pointer"])
                target = prefix + address["pointer"]
                value = resolve_pointer(model, target)
                if asserted or finite(value):
                    cursor, period = resolve_pointer(model, prefix), None
                    for token in parts(address["pointer"]):
                        if isinstance(cursor, list):
                            cursor = cursor[int(token)]
                            if isinstance(cursor, dict):
                                if isinstance(cursor.get("period"), str):
                                    period = cursor["period"]
                                elif type(cursor.get("year")) is int:
                                    period = f'Y{cursor["year"]}'
                        else:
                            cursor = cursor[token]
                    add(target, value, origin, asserted, period)
                    return target
            except (KeyError, ValueError, TypeError):
                add(origin, None, origin, True)

        walk(body, base)
        rows = claim.get("rows")
        for i, row in enumerate(rows if isinstance(rows, list) else []):
            if isinstance(row, dict):
                bind(row.get("address"), f"{base}/pro_forma/rows/{i}", row.get("kind") not in ("input", "assumption"))
        rels = claim.get("relationships")
        for i, rel in enumerate(rels if isinstance(rels, list) else []):
            if not isinstance(rel, dict):
                continue
            origin = f"{base}/pro_forma/relationships/{i}"
            target = bind(rel.get("target"), origin, True)
            if target:
                relationships.append((target, claim, rel))
            args = rel.get("inputs")
            for j, arg in enumerate(args if isinstance(args, list) else []):
                if isinstance(arg, dict):
                    bind(arg.get("address"), f"{origin}/inputs/{j}", False)
        for target, item in targets.items():
            existing = next((c for c in checks if c["path"] == target), None)
            if existing:
                existing["origins"] = sorted({target, *existing.get("origins", []), *item["origins"]})
            elif not item["asserted"]:
                inputs.add(target)
            else:
                check = dict(check="pro-forma", path=target, state="unverifiable", origins=sorted(item["origins"]),
                             diagnostics=[diagnostic("REQ-05", target, {"rule": "pro-forma/L1"})])
                if item["period"]:
                    check["period"] = item["period"]
                if finite(item["value"]):
                    check["stated"] = item["value"]
                checks.append(check)
    _relationship_conflicts(model, checks, relationships)
    return inputs


def _extension_blocks(model):
    for key, entry in model["extensions"].items():
        base = "/extensions/" + esc(key)
        if entry["mode"] == "single":
            yield key, base + "/block", entry["block"]["content"]
        else:
            for i, row in enumerate(entry["blocks"]):
                yield key, f"{base}/blocks/{i}/block", row["block"]["content"]


def _inventory(model, checks, inputs):
    entries = {}

    def add(path, present, value):
        entries[path] = dict(path=path, state="present" if present else "not_present",
                             stated=present and _stated(value))

    for section in set(STANDARD_SECTION_IDS).union(model["sections"]):
        if section not in model["sections"]:
            add("/sections/" + esc(section), False, None)
        for path, body in _blocks(model, section):
            add(path, True, body)
    for _, path, body in _extension_blocks(model):
        add(path, True, body)
    for path in inputs:
        add(path, True, True)
    for check in checks:
        path = check["path"]
        if path not in entries:
            try:
                value = resolve_pointer(model, path)
            except ValueError:
                add(path, False, None)
            else:
                add(path, True, value)
    for key, value in (model["frontmatter"].get("quick_metrics") or {}).items():
        path = "/frontmatter/quick_metrics/" + esc(key)
        if path not in entries:
            add(path, True, value)
            selector = any(key == name + ("_dscr_debt_service" if name.startswith("dscr_") else "_balance")
                           for name in SPLIT)
            if entries[path]["stated"] and not selector:
                entries[path].update(assessment="not_checkable", reason="no_applicable_formula")
    return [entries[path] for path in sorted(entries)]


def _aggregate(checks):
    states = {check["state"] for check in checks}
    for verdict in ("failed", "unverifiable", "verified"):
        if verdict in states:
            return verdict
    return "not_applicable" if states == {"not_applicable"} else "not_present"


def _issue_path(model, issue):
    section, field = issue.get("section"), issue.get("field") or ""
    tokens = [part for part in re.sub(r"\[([^\]]+)\]", r".\1", field).split(".") if part]
    if tokens and tokens[0] == section:
        tokens.pop(0)
    if not section:
        return ""
    if section == "frontmatter":
        base = "/frontmatter"
    else:
        base = "/sections/" + esc(section)
        entry = model["sections"].get(section)
        if not entry or not tokens:
            return base
        if "content" not in entry:
            if tokens[0] in entry:
                variant = tokens.pop(0)
            elif len(entry) == 1:
                variant = next(iter(entry))
            else:
                return base
            base += "/" + esc(variant)
        base += "/content"
    return base + "".join("/" + esc(token) for token in tokens)


def _validation_diagnostic(document, model, issue):
    code = issue["code"]
    if "stage" in issue:
        params = dict(stage=issue["stage"])
        path = _issue_path(model, issue)
        if "|" in issue.get("field", ""):
            targets = []
            for selector in issue["field"].split("|"):
                section, *fields = selector.split(".")
                base = "/frontmatter"
                if section != "frontmatter":
                    base = "/sections/" + esc(section)
                    entry = model["sections"].get(section)
                    if entry and "content" not in entry:
                        block = select_section(document, section).block
                        if block:
                            base += "/" + esc(dict(block.attributes).get("variant", "default"))
                    base += "/content"
                targets.append(base + "/" + "/".join(map(esc, fields)))
            path, params["one_of"] = targets[0], targets
        return diagnostic(code, path, params, "readiness", issue["message"])
    capability = "identity" if code == "CHK-02" else None
    item = diagnostic(code, _issue_path(model, issue), issue.get("params"), capability, issue.get("message"))
    item["severity"] = issue["severity"]
    return item


def _requests(options):
    requests = options.get("requests", [])
    if not isinstance(requests, list):
        raise ValueError("Assessment requests must be an array")
    for request in requests:
        if (not isinstance(request, dict) or not isinstance(request.get("check"), str)
                or not request["check"] or request.get("mode", "compare") not in ("compare", "compute")
                or not isinstance(request.get("period", ""), str) or request.get("period") == ""
                or not isinstance(request.get("path", ""), str)):
            raise ValueError("Invalid assessment request")
        if "path" in request:
            parts(request["path"])
    return requests


def _intake_issues(intake, document):
    if not isinstance(intake, list):
        raise ValueError("Assessment intake must be an array")
    if not intake:
        return
    from uwmd_metrics import dictionary_entries
    fm = document.frontmatter.value
    currency = fm.get("currency_code") or None
    prop = select_section(document, "property").block
    local = prop.parsed.value.get("asset_class") if prop else None
    front = fm.get("asset_class")
    asset = None if front and local and front != local else front or local
    units = {m["id"]: m["unit"] for m in dictionary_entries(asset)}
    if asset != "land":
        units.update({key: "x" if key.startswith("dscr") else "%" for key in SPLIT})
    declared = {}
    for item in intake:
        if not isinstance(item, dict):
            raise ValueError("Invalid intake declaration")
        path, unit = item.get("path"), item.get("unit")
        if not isinstance(path, str) or not path or not isinstance(unit, str) or not unit:
            raise ValueError("Invalid intake path or unit")
        tokens = parts(path)
        field = tokens[-1]
        period = {"base_rent_annual": "year", "annual_debt_service": "year",
                  "base_rent_monthly": "month", "monthly_debt_service": "month"}.get(field)
        registered = units.get(field) if tokens[:-1] == ["frontmatter", "quick_metrics"] else None
        if (len(tokens) >= 6 and tokens[:2] == ["sections", "debt_structure"]
                and tokens[-3] in SPLIT and tokens[-2].isdecimal() and field == "value"):
            registered = units.get(tokens[-3])
        expected = declared.get(path)
        if currency and period:
            expected = f"{currency}/{period}"
        elif registered == "$" or field in ("loan_amount", "purchase_price", "equity_required"):
            expected = currency or expected
        elif registered:
            expected = registered
        if expected is not None and expected != unit:
            yield diagnostic("UNIT-01", path, dict(expected_unit=expected, actual_unit=unit))
        declared[path] = unit


def _skipped(document, model, coverage):
    skipped = {key: dict(entry) for key, entry in coverage.items() if entry["status"] == "skipped"}
    # In the assessment, these comparisons apply only to records with the
    # optional section. Keep the validator's detail and resolution evidence.
    for code, section in (("CC-11", "components"), ("CC-12", "components"),
                          ("CC-15", "lease_up_schedule")):
        entry = skipped.get(code)
        if section not in model["sections"] and entry and entry["reason"] == "section_absent":
            entry["reason"] = "not_applicable"
    # CC-09 checks the stress case before resolving its comparison loan.
    if "stress_tests" not in model["sections"] and "CC-09" in skipped:
        skipped["CC-09"].update(reason="section_absent", detail="stress_tests")
    # CC-02 needs the selected loan's explicit basis before a denominator
    # section can be required (RFC 0092).
    selection = select_section(document, "debt_structure", preferred_role="senior")
    if selection.block and selection.block.parsed.value.get("ltv_basis") not in (
            "purchase-price", "underwritten-value", "total-project-cost"):
        skipped["CC-02"] = dict(status="skipped", reason="field_absent", detail="debt_structure.ltv_basis")
        if selection.evidence:
            skipped["CC-02"]["resolutions"] = {"debt_structure": selection.evidence}
    return skipped


def _report(valid, diagnostics, stage=None, origin=None):
    version, _ = _registry(spec_dir())
    return dict(registry_version=version, valid=valid, ready=None, stage=stage, origin=origin,
                readiness=None, inventory=[], checks=[], diagnostics=_sorted_diagnostics(diagnostics),
                flags=[], skipped={}, arithmetic=None)


def admission_failure(error, stage=None, origin=None):
    code = getattr(error, "code", "SOURCE_BLOCK_MALFORMED")
    if code == "UNSUPPORTED_FORMAT_VERSION":
        issue = diagnostic("REQ-05", "/frontmatter/uw_version", {"rule": "uw_version"})
        return _report(None, [issue], stage, origin)
    params = {"line": error.line} if code == "RESERVED_SELECTION_KEY" and hasattr(error, "line") else {}
    return _report(False, [diagnostic(code, getattr(error, "path", ""), params)], stage, origin)


def assess_record(document, options=None):
    """Assess a parsed Reader document without editing the document or its source."""
    options = {} if options is None else options
    if not isinstance(options, dict):
        raise ValueError("Assessment options must be an object")
    fm = document.frontmatter.value
    stage = options.get("stage", fm.get("deal_stage"))
    if stage not in STAGES:
        if "stage" in options:
            raise ValueError("Unknown assessment stage")
        stage = None
    origin = "requested" if "stage" in options else "declared" if stage is not None else None
    try:
        validation = asyncio.run(validate_document(document, stage=stage))
    except ReaderError as error:
        return admission_failure(error, stage, origin)
    model = document.projection()
    issues = [_validation_diagnostic(document, model, item) for item in validation["issues"]]
    issues.extend(_retired_issues(model))
    issues.extend(_loan_issues(model))
    issues.extend(_intake_issues(options.get("intake", []), document))
    valid = not validation["errors"] and not any(d["severity"] == "error" for d in issues)
    result = _report(valid, issues, stage, origin)
    for flag in validation["deal_flags"]:
        item = {key: value for key, value in flag.items() if key not in ("field", "section")}
        item["path"] = _issue_path(model, flag)
        result["flags"].append(item)
    result["skipped"] = _skipped(document, model, validation["coverage"])
    if not valid:
        return result

    from uwmd_claims import claim_checks
    checks = claim_checks(document, _requests(options), diagnostic)
    inputs = _profile_inventory(document, model, checks)
    for key, path, body in _extension_blocks(model):
        if any(c["check"] == key and c["path"] == path and not c.get("period") for c in checks):
            continue
        if key != "x_uw_lite_source" and _stated(body):
            checks.append(dict(check=key, path=path, state="unverifiable",
                               diagnostics=[diagnostic("REQ-05", path, dict(rule=key))]))
    _scope_checks(model, checks)
    for check in checks:
        if check.get("period"):
            check["diagnostics"] = [dict(d, period=d.get("period", check["period"])) for d in check["diagnostics"]]
        check["diagnostics"] = _sorted_diagnostics(check["diagnostics"])
    checks.sort(key=lambda c: (c["path"], c["check"], c.get("period", "")))
    readiness = validation["stage_readiness"]
    result.update(ready=readiness.get(stage), readiness=readiness, checks=checks,
                  inventory=_inventory(model, checks, inputs), arithmetic=_aggregate(checks))
    return result
