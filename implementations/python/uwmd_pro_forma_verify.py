"""Bounded pro-forma L1 assessment written from RFC 0092/0128 and the two schemas.

Read-only. The claim is the explicit ``dcf.pro_forma`` object; the fifteen
registered tokens reuse the accepted native procedures against the bound
target. Where the text names no spelling (assertion keys, origins, several
local reasons, finding codes) this module chooses one and says so in
``LOCAL_SPELLINGS``; those choices are not a second authority.
"""
import asyncio
import json
from pathlib import Path
import re

from uwmd_binding_sources import cash_flow_findings, finite
from uwmd_calc_errors import CalcError
from uwmd_capital_stack import DECIMALS, sizing_value
from uwmd_cash_flows import xirr, xnpv
from uwmd_exact import Fraction, decimal, fixed, minor_units
from uwmd_metrics import dictionary_entries
from uwmd_numeric import cash_totals, quantize
from uwmd_pro_forma import effective_conventions, valid_conventions
from uwmd_reader import parse
from uwmd_source import SourceError
from uwmd_spec_data import metric_dictionary
from uwmd_validation_selection import current_blocks, is_externalized
from uwmd_verifier_common import selected

REGISTRY = "uwmd.pro-forma.l1.1"
DATED = ("total_net", "moic", "xnpv", "xirr")
STACK = tuple(DECIMALS)
LEASE_UP = ("net_cash_flow", "final_occupied_sf", "final_occupancy_rate")
IDENTITIES = DATED + STACK + LEASE_UP + ("ltv", "declared_ledger_membership")
FAMILIES = ("growth", "revenue", "expenses", "noi", "ncf", "debt_service", "interest_principal",
            "balance_balloon", "dscr", "debt_yield", "ltv", "exit", "equity_sale_proceeds",
            "cash_flows", "irr", "equity_multiple", "cash_on_cash", "npv", "unclassified")
ROLES = dict.fromkeys(DATED, ("stream", "rate", "anchor"))
ROLES.update(dict.fromkeys(STACK, ("stack", "figure", "noi", "cost", "value")))
ROLES.update(dict.fromkeys(LEASE_UP, ("schedule", "total_sf")))
ROLES["ltv"] = ("loan", "denominator")
ROLES["declared_ledger_membership"] = ()
BASIS_HOMES = {"purchase-price": ("valuation", "/purchase_price"),
               "underwritten-value": ("valuation", "/underwritten_value"),
               "total-project-cost": ("sources_uses", "/total_project_cost")}
RETURN_HOMES = ("/returns/levered_irr", "/returns/unlevered_irr", "/returns/equity_multiple", "/returns/npv")
CLAIM_MEMBERS = ("profile", "level", "convention_registry", "rows", "relationships",
                 "conventions", "timeline", "ledger")
RELATIONSHIP_MEMBERS = ("id", "identity", "procedure_version", "target", "inputs", "unit", "currency",
                        "conventions", "selectors", "applicability")
# Spellings the text leaves open; listed so a comparison can separate them
# from the outcomes the text does fix.
LOCAL_SPELLINGS = ("assertion key", "origins", "loan_ref", "frontmatter block address",
                   "local reasons other than relationship_not_claimed, identity_not_defined, "
                   "currency_mismatch, ambiguous_family, role_conflict, unsupported_registry",
                   "which condition raises each profile-claim code of spec/diagnostics/registry.json")


class Refusal(Exception):
    def __init__(self, error):
        super().__init__(error["message"])
        self.error = error


def _refuse(message):
    return Refusal(dict(category="calc", code="CALC-PRO-FORMA", message=message))


def _address(value, where):
    if (not isinstance(value, dict) or set(value) != {"section", "variant", "pointer"}
            or not isinstance(value["section"], str) or not value["section"]
            or not (value["variant"] is None or isinstance(value["variant"], str))
            or not isinstance(value["pointer"], str) or (value["pointer"] and not value["pointer"].startswith("/"))):
        raise _refuse(where + " is not an address {section, variant, pointer}")
    return value


def _segments(pointer):
    return [part.replace("~1", "/").replace("~0", "~") for part in pointer.split("/")[1:]]


def _pointer(segments):
    return "".join("/" + str(part).replace("~", "~0").replace("/", "~1") for part in segments)


class _Target:
    """One address resolved (or not) against the current snapshot."""

    def __init__(self, address, block=None, ordinal=None, value=None, order=(), tokens=None, found=False):
        self.address, self.block, self.ordinal = address, block, ordinal
        self.value, self.order, self.tokens, self.found = value, order, tokens or {}, found
        self.section, self.variant, self.pointer = address["section"], address["variant"], address["pointer"]
        self.place = ((self.ordinal, self.section, self.variant, self.pointer) if found
                      else ("unresolved", self.section, self.variant, self.pointer))

    @property
    def number(self):
        return self.value if self.found and finite(self.value) else None

    @property
    def token(self):
        return self.tokens.get(self.pointer) if self.number is not None else None

    def same_block(self, other):
        return self.found and other.found and self.ordinal == other.ordinal


class _Snapshot:
    def __init__(self, document):
        self.document = document
        self.blocks = list(document.source.blocks)

    def ordinal(self, block):
        return next(index for index, candidate in enumerate(self.blocks) if candidate is block)

    def resolve(self, address):
        section, variant = address["section"], address["variant"]
        if section == "frontmatter":
            if variant is not None:
                return _Target(address)
            root, numbers, block, ordinal = self.document.frontmatter.value, self.document.frontmatter.numbers, None, -1
        else:
            peers = [b for b in current_blocks(self.document, section, include_external=True)
                     if dict(b.attributes).get("variant") == variant]
            if len(peers) != 1 or is_externalized(peers[0]):
                return _Target(address)
            block = peers[0]
            root, numbers, ordinal = block.parsed.value, block.parsed.numbers, self.ordinal(block)
        value, order, canonical = root, [], []
        for part in _segments(address["pointer"]):
            if isinstance(value, dict) and part in value:
                order.append(list(value).index(part)); canonical.append(part); value = value[part]
            elif isinstance(value, list) and re.fullmatch(r"0|[1-9][0-9]*", part) and int(part) < len(value):
                order.append(int(part)); canonical.append(int(part)); value = value[int(part)]
            else:
                return _Target(address)
        resolved = dict(section=section, variant=variant, pointer=_pointer(canonical))
        return _Target(resolved, block, ordinal, value, tuple(order),
                       {token.pointer: token.lexeme for token in numbers}, True)


def _numeric_leaves(value, prefix=()):
    if isinstance(value, dict):
        for key, child in value.items():
            if not prefix and key == "pro_forma" or key.startswith("_"):
                continue
            yield from _numeric_leaves(child, prefix + (key,))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from _numeric_leaves(child, prefix + (index,))
    elif finite(value):
        yield _pointer(prefix)


def _dictionary_homes(asset_class):
    bindings = metric_dictionary()["statement_bindings"]
    exact, indexed = set(), set()
    for entry in dictionary_entries(asset_class):
        if entry not in metric_dictionary().get("calculations", ()):
            continue
        name, array = entry["id"], bindings.get("array_entries", {}).get(entry["id"])
        exact.add(("frontmatter", "/quick_metrics/" + name))
        homes = [] if array else [(section, "/" + name) for section in bindings["output_sections"]]
        for path in bindings["aliases"].get(name, ()):
            section, _, tail = path.partition(".")
            homes.append((section, "/" + tail.replace(".", "/")))
        if array:
            indexed.update((section, "/" + name, array["value"]) for section in bindings["output_sections"])
        exact.update(homes)
    return exact, indexed


def _token_home(section, pointer):
    if section == "cash_flow_series":
        return pointer in ("/stated_metrics/total_net", "/stated_metrics/moic", "/stated_metrics/xirr",
                           "/stated_metrics/xnpv/value")
    if section == "capital_stack":
        return re.fullmatch(r"/sizing/[0-9]+/value", pointer) is not None
    if section == "lease_up_schedule":
        return (pointer in ("/stabilized_summary/occupied_sf", "/stabilized_summary/occupancy_rate")
                or re.fullmatch(r"/schedule/[0-9]+/net_cash_flow", pointer) is not None)
    return (section, pointer) in (("debt_structure", "/sizing_metrics/ltv"), ("frontmatter", "/quick_metrics/ltv"))


class _Unavailable(Exception):
    """A local unverifiable outcome with its reason."""


class _Assessor:
    def __init__(self, document, claim_block, claim):
        self.document, self.claim = document, claim
        self.snapshot = _Snapshot(document)
        self.front = document.frontmatter.value
        self.currency = self.front.get("currency_code")
        self.entries, self.findings, self.exclusions, self.gaps = {}, [], [], []
        self.registry_ok = claim["convention_registry"] == REGISTRY
        self.exact_homes, self.indexed_homes = _dictionary_homes(self.front.get("asset_class"))
        self.claim_block = claim_block

    # ---- inventory -------------------------------------------------------
    def entry(self, target, origin):
        record = self.entries.setdefault(target.place, dict(target=target, origins=[], families=[], kinds=[],
                                                              bound=False, relationships=[]))
        if origin not in record["origins"]:
            record["origins"].append(origin)
        return record

    def finding(self, code, reason, origins, severity="error"):
        self.findings.append(dict(code=code, severity=severity, reason=reason, origins=origins))

    def computed_home(self, target):
        section, pointer = target.section, target.pointer
        if _token_home(section, pointer) or section == "dcf" and pointer in RETURN_HOMES:
            return True
        if (section, pointer) in self.exact_homes:
            return True
        return any(section == home and re.fullmatch(re.escape(prefix) + "/[0-9]+/" + re.escape(value), pointer)
                   for home, prefix, value in self.indexed_homes)

    # ---- relationships ---------------------------------------------------
    def conventions(self, relationship):
        record = self.front.get("conventions", {})
        return effective_conventions(record if isinstance(record, dict) else None,
                                     self.claim.get("conventions", {}), relationship.get("conventions", {}))

    def assess(self, relationship, target, inputs):
        """Return (local state, reason, computed, findings, dependency places, loan)."""
        identity = relationship["identity"]
        try:
            unknown = [key for key in relationship if key not in RELATIONSHIP_MEMBERS]
            if unknown:
                raise _Unavailable("unknown_member")
            if relationship["procedure_version"] != "1":
                raise _Unavailable("unsupported_procedure_version")
            if not self.registry_ok:
                raise _Unavailable("unsupported_registry")
            if identity not in IDENTITIES or identity == "declared_ledger_membership":
                raise _Unavailable("identity_not_defined")
            selectors = relationship.get("selectors", {})
            if any(key not in ("over", "through", "period") for key in selectors):
                raise _Unavailable("unsupported_selector")
            roles = [role for role, _ in inputs]
            if any(role not in ROLES[identity] for role in roles):
                raise _Unavailable("unsupported_role")
            if len(set(roles)) != len(roles):
                raise _Unavailable("duplicate_role")
            conventions = self.conventions(relationship)
            if conventions is None:
                raise _Unavailable("unsupported_convention")
            supplied = relationship.get("currency")
            if relationship["unit"] == "$" and supplied is None or supplied is not None and supplied != self.currency:
                raise _Unavailable("currency_mismatch")
            if target.number is None or target.token is None:
                raise _Unavailable("target_unresolved")
            bound = dict(inputs)
            if identity in DATED:
                return self.dated(identity, target, bound, conventions, selectors)
            if identity in STACK:
                return self.stack(identity, target, bound, selectors)
            if identity in LEASE_UP:
                return self.lease_up(identity, target, bound, selectors)
            return self.loan_ltv(target, bound, conventions, selectors)
        except _Unavailable as local:
            return "unverifiable", str(local), None, [], [], None

    @staticmethod
    def need(bound, role, section=None, pointer=None):
        if role not in bound:
            raise _Unavailable("missing_input")
        target = bound[role]
        if not target.found or target.value is None:
            raise _Unavailable("missing_input")
        if section is not None and target.section != section or pointer is not None and target.pointer not in pointer:
            raise _Unavailable("input_not_admitted")
        return target

    @staticmethod
    def compare(stated, raw, places):
        value = quantize(raw, places)
        return ("verified" if quantize(stated, places) == value else "failed"), None, value, [], [], None

    def dated(self, identity, target, bound, conventions, selectors):
        if selectors:
            raise _Unavailable("unsupported_selector")
        stream = self.need(bound, "stream", "cash_flow_series", ("",))
        payload = stream.value
        if conventions.get("cash_flow_timing") != "dated" or payload.get("day_count") != "actual/365f":
            raise _Unavailable("convention_not_admitted")
        if identity == "xirr" and conventions.get("irr_frequency") != "xirr":
            raise _Unavailable("convention_not_admitted")
        if any(code in ("CF-01", "CF-02") for code, _, _ in cash_flow_findings(payload)):
            raise _Unavailable("stream_not_admitted")
        if "anchor" in bound:
            anchor = self.need(bound, "anchor", "cash_flow_series", ("/series/0/date",))
            if not anchor.same_block(stream):
                raise _Unavailable("input_not_admitted")
        if "rate" in bound and identity != "xnpv":
            raise _Unavailable("unsupported_role")
        rows = payload["series"]
        try:
            if identity in ("total_net", "moic"):
                places = minor_units(self.currency) if identity == "total_net" else 4
                amounts = []
                for index in range(len(rows)):
                    token = stream.tokens.get(f"/series/{index}/amount")
                    if token is None:
                        raise _Unavailable("source_precision_unavailable")
                    amounts.append(decimal(token)[0])
                total, multiple = cash_totals(amounts)
                raw = total if identity == "total_net" else multiple
                if raw is None:
                    raise _Unavailable("missing_usable_inputs")
                computed = fixed(raw, places)
                state = "verified" if computed == fixed(decimal(target.token)[0], places) else "failed"
                return state, None, float(computed), [], [], None
            if identity == "xnpv":
                rate = self.need(bound, "rate")
                if rate.number is None:
                    raise _Unavailable("missing_input")
                return self.compare(target.number, xnpv(rate.number, rows), minor_units(self.currency))
            return self.compare(target.number, xirr(rows), 6)
        except CalcError as error:
            evidence = [dict(code=error.code, message=str(error))]
            if error.code.startswith(("NUM-", "REQ-")):
                return "unverifiable", error.code, None, evidence, [], None
            return "failed", "procedure_refused", None, evidence, [], None

    def stack(self, identity, target, bound, selectors):
        stack = self.need(bound, "stack", "capital_stack", ("",))
        match = re.fullmatch(r"/sizing/([0-9]+)/value", target.pointer)
        if not match or not target.same_block(stack):
            raise _Unavailable("target_not_admitted")
        figure = stack.value["sizing"][int(match.group(1))]
        if not isinstance(figure, dict) or figure.get("fn") != identity:
            raise _Unavailable("target_not_admitted")
        if "figure" in bound:
            entry = self.need(bound, "figure", "capital_stack", ("/sizing/" + match.group(1),))
            if not entry.same_block(stack):
                raise _Unavailable("input_not_admitted")
        chosen = {key: selectors[key] for key in ("over", "through") if key in selectors}
        wanted = ("over",) if identity in ("coverage", "weighted_cost") else ("through",)
        if tuple(chosen) != wanted or "period" in selectors or identity == "weighted_cost" and chosen["over"] != "*":
            raise _Unavailable("unsupported_selector")
        if any(figure.get(key) != chosen.get(key) for key in ("over", "through")):
            raise _Unavailable("unsupported_selector")
        context = {}
        if identity in ("coverage", "blended_coverage", "debt_yield_through"):
            context["noi"] = self.need(bound, "noi", "noi_model", ("/net_operating_income",)).number
        elif identity == "ltc_through":
            context["total_cost"] = self.need(bound, "cost", "sources_uses", ("/uses/total", "/total_uses")).number
        elif identity == "ltv_through":
            context["total_value"] = self.need(bound, "value", "valuation", ("/underwritten_value",)).number
        raw = sizing_value(stack.value, dict(fn=identity, **chosen), context)
        if not finite(raw):
            raise _Unavailable("missing_usable_inputs")
        return self.compare(target.number, raw, DECIMALS[identity])

    def lease_up(self, identity, target, bound, selectors):
        schedule = self.need(bound, "schedule", "lease_up_schedule", ("",))
        if not target.same_block(schedule):
            raise _Unavailable("target_not_admitted")
        rows = schedule.value.get("schedule")
        if not isinstance(rows, list) or not rows or any(not isinstance(row, dict) for row in rows):
            raise _Unavailable("schedule_not_admitted")
        if identity == "net_cash_flow":
            period = selectors.get("period")
            match = re.fullmatch(r"/schedule/([0-9]+)/net_cash_flow", target.pointer)
            if set(selectors) != {"period"} or not isinstance(period, str):
                raise _Unavailable("unsupported_selector")
            if not match or rows[int(match.group(1))].get("period") != period or \
                    sum(row.get("period") == period for row in rows) != 1:
                raise _Unavailable("target_not_admitted")
            parts = [rows[int(match.group(1))].get(key) for key in ("rent_revenue", "concessions", "ti_lc_capex")]
            if not all(map(finite, parts)):
                raise _Unavailable("missing_usable_inputs")
            return self.compare(target.number, (parts[0] + parts[1]) + parts[2], 2)
        if selectors:
            raise _Unavailable("unsupported_selector")
        final = rows[-1].get("occupied_sf")
        if identity == "final_occupied_sf":
            if target.pointer != "/stabilized_summary/occupied_sf":
                raise _Unavailable("target_not_admitted")
            if not finite(final):
                raise _Unavailable("missing_usable_inputs")
            return self.compare(target.number, final, 2)
        if target.pointer != "/stabilized_summary/occupancy_rate":
            raise _Unavailable("target_not_admitted")
        total = self.need(bound, "total_sf", "property").number
        dependencies = []
        if not finite(final):
            # RFC 0128: the summary numerator, when actually used, is itself a
            # computed prerequisite that has to be claimed and verified.
            summary = self.snapshot.resolve(dict(section=schedule.section, variant=schedule.variant,
                                                 pointer="/stabilized_summary/occupied_sf"))
            final = summary.number
            dependencies = [summary]
        if not finite(final) or not finite(total) or total <= 0:
            raise _Unavailable("missing_usable_inputs")
        state, reason, value, evidence, _, loan = self.compare(target.number, final / total, 4)
        return state, reason, value, evidence, dependencies, loan

    def loan_ltv(self, target, bound, conventions, selectors):
        if selectors:
            raise _Unavailable("unsupported_selector")
        loan = self.need(bound, "loan", "debt_structure", ("",))
        native = target.same_block(loan) and target.pointer == "/sizing_metrics/ltv"
        if not native and (target.section, target.pointer) != ("frontmatter", "/quick_metrics/ltv"):
            raise _Unavailable("target_not_admitted")
        basis = loan.value.get("ltv_basis")
        if not isinstance(basis, str) or basis not in BASIS_HOMES:
            raise _Unavailable("missing_basis")
        if "ltv_basis" in conventions and conventions["ltv_basis"] != basis:
            raise _Unavailable("convention_contradiction")
        section, pointer = BASIS_HOMES[basis]
        denominator = self.need(bound, "denominator", section, (pointer,))
        amount = loan.tokens.get("/loan_amount") if finite(loan.value.get("loan_amount")) else None
        if amount is None or denominator.token is None:
            raise _Unavailable("missing_input")
        try:
            base = decimal(denominator.token)[0]
            if base == 0:
                raise CalcError("NUM-01", "zero_denominator")
            statement, stated_places = decimal(target.token)
            places = min(max(stated_places, 2), 6)
            computed = fixed(Fraction(decimal(amount)[0]) / base, places)
            state = "verified" if computed == fixed(statement, places) else "failed"
            return state, None, float(computed), [], [], loan
        except CalcError as error:
            return "unverifiable", error.code, None, [dict(code=error.code, message=str(error))], [], loan

    # ---- ledger ----------------------------------------------------------
    def ledger(self, ledger):
        def members(name, extra):
            result = []
            for index, item in enumerate(ledger[name]):
                origin = f"/ledger/{name}/{index}"
                if not isinstance(item, dict) or not isinstance(item.get("role"), str):
                    raise _refuse(origin + " is malformed")
                event = self.snapshot.resolve(_address(item.get("event"), origin + "/event"))
                result.append(dict(event=event, role=item["role"], origin=origin, item=item, **extra(item, origin)))
            return result
        def required(item, origin):
            if not isinstance(item.get("required"), bool):
                raise _refuse(origin + "/required is not a boolean")
            return dict(required=item["required"])
        def bound(item, origin):
            target = self.snapshot.resolve(_address(item["target"], origin + "/target")) if "target" in item else None
            return dict(target=target.place if target else None)
        def excluded(item, origin):
            if not isinstance(item.get("reason"), str) or not item["reason"]:
                raise _refuse(origin + "/reason is required")
            return {}
        universe, bindings, exclusions = members("universe", required), members("bindings", bound), members("exclusions", excluded)
        distinct = {}
        for binding in bindings:
            distinct.setdefault((binding["event"].place, binding["role"], binding["target"]), []).append(binding)
        known = {member["event"].place for member in universe}
        for (event, _, _), group in distinct.items():
            if event not in known:
                self.finding("out_of_universe_binding","binding names an event outside the declared universe",
                             [binding["origin"] for binding in group])
        for exclusion in exclusions:
            self.exclusions.append(dict(origin=exclusion["origin"], reason=exclusion["item"]["reason"]))
        seen = set()
        for member in universe:
            place = (member["event"].place, member["role"])
            if place in seen:
                continue
            seen.add(place)
            mine = [(key, group) for key, group in distinct.items() if key[0] == place[0]]
            exact = [group for key, group in mine if key[1] == member["role"]]
            other = [group for key, group in mine if key[1] != member["role"]]
            waived = [e for e in exclusions if (e["event"].place, e["role"]) == place]
            if other:
                reason = "role_conflict"
            elif len(exact) > 1:
                reason = "duplicate_binding"
            elif waived:
                reason = "required_exclusion" if member["required"] else ("exclusion_conflict" if exact else "excluded")
            elif not exact:
                reason = "missing_binding"
            else:
                continue
            origins = [member["origin"]] + [b["origin"] for group in exact + other for b in group] + \
                      [e["origin"] for e in waived]
            self.gaps.append(dict(event=member["event"].address, role=member["role"], required=member["required"],
                                  reason=reason, origins=origins))

    # ---- report ----------------------------------------------------------
    def run(self):
        claim = self.claim
        for key in claim:
            if key not in CLAIM_MEMBERS:
                self.finding("invalid_claim_member", "claim member is not part of the profile", ["/" + key])
        if not self.registry_ok:
            self.finding("unsupported_registry", "convention registry is not supported", ["/convention_registry"])
        if not valid_conventions(claim.get("conventions", {})):
            self.finding("invalid_convention", "profile conventions are outside the registry", ["/conventions"])
        dcf = self.snapshot.resolve(dict(section="dcf", variant=dict(self.claim_block.attributes).get("variant"),
                                         pointer=""))
        for pointer in _numeric_leaves(dcf.value):
            self.entry(self.snapshot.resolve(dict(dcf.address, pointer=pointer)), "document:" + pointer)
        for index, row in enumerate(claim["rows"]):
            origin = f"/rows/{index}"
            if not isinstance(row, dict):
                raise _refuse(origin + " is not an object")
            record = self.entry(self.snapshot.resolve(_address(row.get("address"), origin + "/address")), origin)
            if any(key not in ("address", "family", "kind") for key in row) or \
                    row.get("kind", "computed") not in ("computed", "input", "assumption"):
                self.finding("invalid_row", "row carries a member or kind outside the profile", [origin])
            # Nontext families already classify as unclassified; containers
            # must follow that path without entering a hash-based set.
            family = row.get("family")
            record["families"].append(family if isinstance(family, str) else None)
            if row.get("kind") in ("input", "assumption"):
                record["kinds"].append(row["kind"])
        checks = []
        for index, relationship in enumerate(claim["relationships"]):
            origin = f"/relationships/{index}"
            if (not isinstance(relationship, dict) or not isinstance(relationship.get("identity"), str)
                    or not isinstance(relationship.get("procedure_version"), str)
                    or not isinstance(relationship.get("unit"), str) or not isinstance(relationship.get("inputs"), list)
                    or not isinstance(relationship.get("selectors", {}), dict)
                    or not isinstance(relationship.get("conventions", {}), dict)
                    or not (relationship.get("currency") is None or isinstance(relationship["currency"], str))
                    or not isinstance(relationship.get("id", ""), str)):
                raise _refuse(origin + " is malformed")
            applicability = relationship.get("applicability", dict(applicable=True))
            if not isinstance(applicability, dict) or not isinstance(applicability.get("applicable"), bool):
                raise _refuse(origin + "/applicability is malformed")
            target = self.snapshot.resolve(_address(relationship.get("target"), origin + "/target"))
            inputs = []
            for position, item in enumerate(relationship["inputs"]):
                where = f"{origin}/inputs/{position}"
                if not isinstance(item, dict) or set(item) != {"role", "address"} or not isinstance(item["role"], str):
                    raise _refuse(where + " is malformed")
                inputs.append((item["role"], self.snapshot.resolve(_address(item["address"], where + "/address"))))
            record = self.entry(target, origin)
            record["bound"] = True
            for _, source in inputs:
                if source.number is not None:
                    self.entry(source, origin)
            if not applicability["applicable"]:
                self.exclusions.append(dict(origin=origin, reason=applicability.get("reason", "not applicable")))
                continue
            state, reason, computed, evidence, dependencies, loan = self.assess(relationship, target, inputs)
            conventions = self.conventions(relationship)
            semantic = json.dumps([{key: value for key, value in relationship.items()
                                    if key not in ("target", "inputs", "conventions", "id")},
                                   target.place, [(role, source.place) for role, source in inputs],
                                   conventions if conventions is not None else relationship.get("conventions")],
                                  sort_keys=True, default=str)
            coarse = json.dumps([relationship["identity"], target.place,
                                 [(role, source.place) for role, source in inputs]], default=str)
            same = next((check for check in checks if check["semantic"] == semantic
                         and check["id"] == relationship.get("id")), None)
            if same:
                same["origins"].append(origin)
                continue
            checks.append(dict(semantic=semantic, coarse=coarse, id=relationship.get("id"), origins=[origin],
                               declaration=relationship, identity=relationship["identity"], place=target.place,
                               local=state, state=state, reason=reason, computed=computed, findings=evidence,
                               dependencies=dependencies, loan=loan))
        for check in checks:
            peers = [other for other in checks if other is not check and other["place"] == check["place"] and
                     (other["coarse"] == check["coarse"] or check["id"] is not None and other["id"] == check["id"])]
            if peers and check["state"] != "failed":
                check["state"] = "unverifiable"
                check["reason"] = check["reason"] or "relationship_conflict"
        for check in checks:
            for dependency in check["dependencies"]:
                self.entry(dependency, "prerequisite:" + check["origins"][0])
        if "ledger" in claim:
            ledger = claim["ledger"]
            if not isinstance(ledger, dict) or set(ledger) != {"universe", "bindings", "exclusions"} or \
                    any(not isinstance(value, list) for value in ledger.values()):
                raise _refuse("/ledger is not {universe, bindings, exclusions}")
            self.ledger(ledger)
        return self.report(checks)

    def structural(self, record, checks):
        target = record["target"]
        if not target.found:
            return None
        period = None
        match = re.fullmatch(r"/schedule/([0-9]+)(/.*)?", target.pointer)
        if target.section == "lease_up_schedule" and match:
            row = self.snapshot.resolve(dict(target.address, pointer="/schedule/" + match.group(1))).value
            period = row.get("period") if isinstance(row, dict) and isinstance(row.get("period"), str) else None
        loans = {self.loan_ref(check["loan"]) for check in checks if check["loan"] is not None}
        if target.section == "debt_structure":
            loans.add(self.loan_ref(target))
        record["ambiguous_context"] = len(loans) > 1
        front = target.section == "frontmatter"
        return dict(block_address_kind="model" if front else "source",
                    block_address=["frontmatter"] if front else target.ordinal, section_id=target.section,
                    variant=target.variant, target_pointer=target.pointer, period_key=period,
                    loan_ref=loans.pop() if len(loans) == 1 else None)

    @staticmethod
    def loan_ref(target):
        return json.dumps(["source", target.ordinal, target.section, target.variant], separators=(",", ":"))

    def report(self, checks):
        records = list(self.entries.values())
        resolved = sorted((r for r in records if r["target"].found), key=lambda r: (r["target"].ordinal, r["target"].order))
        ordered = resolved + [r for r in records if not r["target"].found]
        for record in ordered:
            mine = [check for check in checks if check["place"] == record["target"].place]
            record["checks"] = mine
            record["structure"] = self.structural(record, mine)
            record["key"] = json.dumps(list(record["structure"].values()) if record["structure"]
                                       else list(record["target"].place), separators=(",", ":"))
            families = {family for family in record["families"]}
            record["conflict"] = len(families) > 1
            family = next(iter(families)) if len(families) == 1 else None
            record["family"] = family if isinstance(family, str) and family in FAMILIES else "unclassified"
            record["computed"] = record["bound"] or self.computed_home(record["target"])
        assertions = [r for r in ordered if r["computed"] or not r["kinds"]]
        inputs = [r for r in ordered if not r["computed"] and r["kinds"]]
        keys = {record["target"].place: record["key"] for record in ordered}
        states = {}
        def state_of(record, trail=()):
            place = record["target"].place
            if place in states:
                return states[place]
            reasons = []
            for check in record["checks"]:
                for dependency in check["dependencies"]:
                    owner = self.entries[dependency.place]
                    blocked = place in trail or state_of(owner, trail + (place,))[0] != "verified"
                    if blocked and check["state"] == "verified":
                        check["state"], check["reason"] = "unverifiable", "prerequisite_unverified"
                if check["reason"] and check["reason"] not in reasons:
                    reasons.append(check["reason"])
            if not record["checks"]:
                reasons.append("relationship_not_claimed")
            if record["conflict"]:
                reasons.append("ambiguous_family")
            if record.get("ambiguous_context"):
                reasons.append("ambiguous_context")
            found = [check["state"] for check in record["checks"]]
            state = ("failed" if "failed" in found else
                     "unverifiable" if reasons or "unverifiable" in found else "verified")
            states[place] = (state, reasons)
            return states[place]
        for record in assertions:
            state_of(record)
        relationships = []
        for check in checks:
            item = dict(assertion_key=keys[check["place"]], identity=check["identity"], origins=check["origins"],
                        declaration=check["declaration"], state=check["state"])
            if check["reason"]:
                item["reason"] = check["reason"]
            item.update(computed=check["computed"], local_state=check["local"], findings=check["findings"],
                        dependencies=[keys[dependency.place] for dependency in check["dependencies"]])
            check["index"] = len(relationships)
            relationships.append(item)
        coverage = dict(total=len(assertions), by_verdict=dict(verified=0, failed=0, unverifiable=0), by_row_family={})
        listed = []
        for record in assertions:
            state, reasons = states[record["target"].place]
            coverage["by_verdict"][state] += 1
            family = coverage["by_row_family"].setdefault(record["family"], dict(total=0, verified=0, failed=0, unverifiable=0))
            family["total"] += 1
            family[state] += 1
            listed.append(dict(key=record["key"], target=record["structure"], address=record["target"].address,
                               origins=record["origins"], row_family=record["family"], stated=record["target"].number,
                               state=state, reasons=reasons, relationships=[check["index"] for check in record["checks"]]))
        block = self.claim_block
        return dict(status="completed", profile="pro-forma", level="L1",
                    selection=dict(operation="source", claim=dict(
                        block_address_kind="source", block_address=self.snapshot.ordinal(block), section_id="dcf",
                        variant=dict(block.attributes).get("variant"), target_pointer="/pro_forma",
                        period_key=None, loan_ref=None)),
                    assertions=listed, relationships=relationships,
                    inputs=[dict(address=r["target"].address, target=r["structure"], origins=r["origins"],
                                 row_family=r["family"], reason=r["kinds"][0]) for r in inputs],
                    input_count=len(inputs), coverage=coverage, gaps=self.gaps, exclusions=self.exclusions,
                    profile_claim_findings=self.findings)


def assess_pro_forma(document, validation=()):
    """Assess one parsed document; ``validation`` is the unchanged base issue array."""
    try:
        try:
            block = selected(document, "dcf")
        except CalcError as error:
            raise Refusal(error.projection())
        claim = block.parsed.value.get("pro_forma") if block is not None else None
        if claim is None:
            raise _refuse("The document carries no explicit dcf.pro_forma claim")
        if (not isinstance(claim, dict) or claim.get("profile") != "pro-forma" or claim.get("level") != "L1"
                or not isinstance(claim.get("convention_registry"), str)
                or not isinstance(claim.get("rows"), list) or not isinstance(claim.get("relationships"), list)
                or not isinstance(claim.get("timeline", {}), dict)):
            raise _refuse("The dcf.pro_forma claim is malformed")
        report = _Assessor(document, block, claim).run()
    except Refusal as refusal:
        return dict(status="refused", error=refusal.error), 1
    report["validation"] = list(validation)
    clean = (not any(issue.get("severity") == "error" for issue in report["validation"])
             and not any(finding["severity"] == "error" for finding in report["profile_claim_findings"])
             and all(assertion["state"] == "verified" for assertion in report["assertions"])
             and not any(gap["required"] for gap in report["gaps"]))
    report["exit_code"] = 0 if clean else 1
    return report, report["exit_code"]


def pro_forma_report(path):
    """``verify-pro-forma <file> --json``: one report and its exit code."""
    path = Path(path)
    try:
        raw = path.read_bytes()
    except OSError:
        return dict(status="refused", error=dict(category="calc", code="CALC-PRO-FORMA",
                                                 message="The requested file is unreadable")), 1
    try:
        document = parse(raw, filename=path.name, require_structured=True)
    except SourceError as error:
        detail = dict(category="parse", message=str(error))
        if hasattr(error, "code"):
            detail["code"] = error.code
        return dict(status="refused", error=detail), 1
    from uwmd_institution import load_institution_policy
    from uwmd_validation import _validate_document
    policy = load_institution_policy(path, None)
    base = asyncio.run(_validate_document(document, _source_order=True, thresholds=policy["thresholds"],
                                          financial_validity_errors=policy["financial_validity_errors"]))
    return assess_pro_forma(document, base["issues"])
