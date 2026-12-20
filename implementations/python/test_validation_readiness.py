"""Integrated Format 5.1 readiness/declared gaps, not complete validation."""
import copy
import json
from pathlib import Path
import unittest

from test_reader import HEADER, block
from test_validation import validate, well_formed
from test_validation_external import external
from uwmd_reader import parse
from uwmd_validation_core import STAGES, stage_readiness

# Independent transcription of the Format 5.1 cumulative table, not imported
# production REQUIRED/sections_required. Scope and term-sheet fields are tested separately.
TABLE = {
    "scope": "property",
    "screening": "property",
    "term_sheet": "property rent_roll borrower_sponsor debt_structure",
    "full_underwrite": "property rent_roll borrower_sponsor debt_structure operating_statement noi_model valuation sources_uses market_analysis",
    "credit_approval": "property rent_roll borrower_sponsor debt_structure operating_statement noi_model valuation sources_uses market_analysis dcf stress_tests risk_assessment compliance assumptions",
    "closing": "property rent_roll borrower_sponsor debt_structure operating_statement noi_model valuation sources_uses market_analysis dcf stress_tests risk_assessment compliance assumptions due_diligence",
    "monitoring": "property rent_roll borrower_sponsor debt_structure operating_statement noi_model valuation sources_uses market_analysis dcf stress_tests risk_assessment compliance assumptions due_diligence",
}
ASSETS = ("multifamily", "office", "retail", "industrial", "self_storage",
          "hospitality", "mixed_use", "senior_housing", "student_housing",
          "land", "data_center", "manufactured_housing", "unrecognized")


def requirements(stage, asset):
    sections = TABLE[stage].split()
    if asset == "land":
        sections = [s for s in sections if s not in ("rent_roll", "operating_statement")]
    elif asset == "mixed_use":
        sections = ["components" if s in ("rent_roll", "operating_statement") else s for s in sections]
    if stage != "scope" and asset in ("data_center", "manufactured_housing"):
        sections.append("dc_capacity" if asset == "data_center" else "mhc_sites")
    return tuple(dict.fromkeys(sections))


def header(stage="scope", asset="multifamily"):
    return HEADER.replace(b"unknown_key: retained", ("deal_stage: " + stage).encode()).replace(
        b"asset_class: multifamily", ("asset_class: " + asset).encode())


def property_block(**values):
    return well_formed("property", **{"address": "123 Main St", "asset_class": "multifamily", "total_units": 0, "rentable_square_feet": 1, "gross_leasable_area": 1, "net_rentable_square_feet": 1, "keys": 1, "total_beds": 1, "gross_acres": 1, "critical_it_load_kw": 1, "total_sites": 1, **values})


def declared_document(stage, asset, omitted=None):
    raw = header(stage, asset)
    for section in requirements(stage, asset):
        if section == omitted or section == "valuation":
            continue
        if section == "property":
            raw += property_block(asset_class=asset)
        elif section == "borrower_sponsor":
            raw += well_formed(section, principals=[{"name": "A"}])
        else:
            raw += well_formed(section, stated=True)
    if omitted != "valuation":
        raw += well_formed("valuation", purchase_price=1)
    return parse(raw)


class ValidationReadinessTests(unittest.TestCase):
    def test_property_class_drives_checks_unless_conflicted(self):
        for front, expected in [(header().replace(b"asset_class: multifamily\n", b""), {"CC-13", "DQ-09"}), (header(), {"CHK-02"})]:
            with self.subTest(front=front):
                result = validate(parse(front + well_formed("property", asset_class="office", asset_subtype="build_to_rent")))
                self.assertEqual({i["code"] for i in result["issues"]} & {"CC-13", "DQ-09", "CHK-02"}, expected)

    def test_address_comparison(self):
        vectors = Path(__file__).resolve().parents[2] / "conformance/vectors/address-comparison.json"
        for local, summary, conflict in json.loads(vectors.read_text()):
            with self.subTest(local=local, summary=summary):
                raw = HEADER.replace(b"123 Main St", summary.encode()) + property_block(address=local)
                result = validate(parse(raw))
                self.assertEqual(any(i["code"] == "CHK-02" for i in result["errors"]), conflict)

    def test_display_address(self):
        result = validate(parse(header() + property_block(address="123 Main St, Phoenix AZ")))
        self.assertNotIn("CHK-02", [i["code"] for i in result["issues"]])

    def test_all_seven_tables_all_twelve_classes_and_unknown_base_overlay(self):
        self.assertEqual(set(TABLE), set(STAGES))
        for asset in ASSETS:
            for stage in STAGES:
                with self.subTest(asset=asset, stage=stage):
                    parsed = declared_document(stage, asset)
                    before = copy.deepcopy(parsed)
                    result = validate(parsed)
                    self.assertTrue(result["stage_readiness"][stage])
                    self.assertFalse(any(i["code"] == "DQ-06" for i in result["issues"]))
                    self.assertEqual(set(result["stage_readiness"]), set(TABLE))
                    self.assertTrue(all(type(value) is bool for value in result["stage_readiness"].values()))
                    self.assertEqual(parsed, before)

    def test_each_missing_required_section_has_exact_declared_gap_and_presence_verdict(self):
        for asset in ("multifamily", "land", "mixed_use", "data_center", "manufactured_housing"):
            for stage in STAGES:
                for missing in requirements(stage, asset):
                    with self.subTest(asset=asset, stage=stage, missing=missing):
                        result = validate(declared_document(stage, asset, missing))
                        self.assertFalse(result["stage_readiness"][stage])
                        gaps = [(i["section"], i["severity"]) for i in result["issues"] if i["code"] == "DQ-06"]
                        self.assertEqual(gaps, [] if missing == "property" else [(missing, "info")])
                        if missing == "property":
                            self.assertEqual([i["severity"] for i in result["issues"] if i["code"] == "CC-14"], ["warning"])

    def test_scope_uses_eligible_primary_not_later_component_or_invalid_role(self):
        primary = parse(HEADER + property_block()).source.blocks[0].parsed.value
        for role in ("component", "invalid"):
            with self.subTest(role=role):
                raw = header() + block("property", primary, variant="selected", role="primary")
                raw += block("property", {"address": None, "units": None}, variant="later", role=role)
                parsed = parse(raw); before = copy.deepcopy(parsed); result = validate(parsed)
                self.assertTrue(result["stage_readiness"]["scope"])
                self.assertFalse(any(i["code"] == "DQ-04" for i in result["issues"]))
                self.assertEqual(parsed, before)

    def test_unresolvable_scope_does_not_select_last_physical_peer(self):
        for roles in (("primary", "primary"), ("component", "component")):
            with self.subTest(roles=roles):
                raw = header()
                for variant, role in zip(("a", "b"), roles):
                    body = parse(HEADER + property_block()).source.blocks[0].parsed.value
                    raw += block("property", body, variant=variant, role=role)
                result = validate(parse(raw))
                self.assertFalse(result["stage_readiness"]["scope"])
                self.assertTrue(any(i["code"] == "CC-16" and i["section"] == "property"
                                    for i in result["issues"]))

    def test_scope_field_presence_distinguishes_null_zero_without_type_coercion(self):
        for values, ready, missing in (
            ({}, True, []), ({"total_units": None}, False, ["property.total_units|valuation.purchase_price|frontmatter.quick_metrics.purchase_price"]),
            ({"address": None}, True, []),
            ({"asset_class": None}, True, []),
            ({"address": ""}, True, []),
            ({"asset_class": ""}, True, []),
            ({"total_units": ""}, False, ["property.total_units|valuation.purchase_price|frontmatter.quick_metrics.purchase_price"]),
            ({"total_units": False}, True, []),
            ({"total_units": {}}, False, ["property.total_units|valuation.purchase_price|frontmatter.quick_metrics.purchase_price"]),
            ({"address": False, "asset_class": {}}, True, []),
            ({"total_units": " "}, True, [])):
            with self.subTest(values=values):
                parsed = parse(header() + property_block(**values)); before = copy.deepcopy(parsed)
                result = validate(parsed)
                self.assertIs(result["stage_readiness"]["scope"], ready)
                self.assertEqual([i["field"] for i in result["issues"] if i["code"] == "DQ-04"], missing)
                self.assertEqual(parsed, before)
        # DQ-04 checks presence; this does not certify string/count field types,
        # infer zero, trim whitespace, or establish malformed full input is valid.

    def test_screening_uses_frontmatter_identity_and_quick_price_without_stating_property(self):
        raw = header("screening").replace(b"---\n", b"---\nquick_metrics:\n  purchase_price: 0\n", 1)
        for prop, ready in (({}, False), ({"name": "Tower"}, True)):
            result = validate(parse(raw + well_formed("property", **prop)))
            for stage in ("scope", "screening"):
                self.assertIs(result["stage_readiness"][stage], ready)
        self.assertFalse(stage_readiness(parse(raw + well_formed("property", name="Tower")
                                               + well_formed("valuation", other=True)))["scope"])

    def test_quick_price_requires_a_number_and_unambiguous_property(self):
        doc = parse(header("screening") + well_formed("property", name="Tower"))
        for price in ("0", False, None):
            doc.frontmatter.value["quick_metrics"] = {"purchase_price": price}
            self.assertFalse(stage_readiness(doc)["scope"])
        raw = header("screening") + b"".join(block("property", {"name": key}, variant=key, role="primary")
                                             for key in ("a", "b"))
        doc = parse(raw)
        doc.frontmatter.value["quick_metrics"] = {"purchase_price": 0}
        result = validate(doc)
        self.assertFalse(result["stage_readiness"]["scope"])
        self.assertFalse(any(i["code"] == "DQ-04" for i in result["issues"]))

    def test_property_only_class_controls_size_and_overlay(self):
        for asset, size, overlay in (("data_center", "critical_it_load_kw", "dc_capacity"),
                                     ("manufactured_housing", "total_sites", "mhc_sites")):
            raw = header("screening").replace(b"asset_class: multifamily\n", b"")
            raw += well_formed("property", asset_class=asset, **{size: 1})
            result = validate(parse(raw))
            self.assertTrue(result["stage_readiness"]["scope"])
            self.assertFalse(result["stage_readiness"]["screening"])
            self.assertEqual([i["section"] for i in result["issues"] if i["code"] == "DQ-06"], [overlay])
            self.assertTrue(stage_readiness(parse(raw + well_formed(overlay, stated=True)))["screening"])

    def test_conflicting_identity_is_structural_even_without_stage(self):
        for key, value in (("asset_class", "data_center"), ("address", "Elsewhere")):
            result = validate(parse(HEADER + property_block(**{key: value})))
            conflicts = [i for i in result["errors"] if i["code"] == "CHK-02"]
            self.assertEqual([i["field"] for i in conflicts], [key])
            front = "property_address" if key == "address" else key
            self.assertEqual(conflicts[0]["params"], {"conflicting_path": "/frontmatter/" + front})
            self.assertFalse(any(result["stage_readiness"].values()))

    def test_class_conflict_chooses_neither_overlay_nor_size(self):
        raw = header("screening", "data_center") + well_formed("property", asset_class="manufactured_housing")
        result = validate(parse(raw))
        self.assertEqual([i["field"] for i in result["errors"] if i["code"] == "CHK-02"], ["asset_class"])
        self.assertFalse(any(i["code"] in ("DQ-04", "DQ-06") for i in result["issues"]))
        self.assertFalse(any(result["stage_readiness"].values()))

    def test_missing_property_keeps_scope_field_gaps_beside_cc14(self):
        raw = header().replace(b'property_address: "123 Main St"\n', b'')
        result = validate(parse(raw))
        self.assertEqual([i["field"] for i in result["info"] if i["code"] == "DQ-04"],
                         ["address", "property.total_units|valuation.purchase_price|frontmatter.quick_metrics.purchase_price"])
        self.assertFalse(any(i["code"] == "DQ-06" for i in result["issues"]))
        self.assertEqual([i["section"] for i in result["warnings"] if i["code"] == "CC-14"], ["property"])

    def test_caller_alone_can_request_gaps_without_changing_declared_stage(self):
        doc = parse(HEADER + well_formed("property", total_units=0))
        before = copy.deepcopy(doc)
        self.assertFalse(any(i["code"] in ("DQ-04", "DQ-06") for i in validate(doc)["issues"]))
        result = validate(doc, stage="term_sheet")
        self.assertEqual([i["section"] for i in result["info"] if i["code"] == "DQ-06"],
                         ["rent_roll", "borrower_sponsor", "debt_structure"])
        self.assertEqual(doc, before)

    def test_scope_field_gap_is_informational_once_through_monitoring(self):
        result = validate(parse(header("monitoring") + well_formed("property", name="Tower")))
        self.assertEqual([(i["severity"], i["field"]) for i in result["issues"] if i["code"] == "DQ-04"],
                         [("info", "property.total_units|valuation.purchase_price|frontmatter.quick_metrics.purchase_price")])
        self.assertFalse(any(result["stage_readiness"].values()))

    def test_only_explicit_all_equity_exempts_debt_through_monitoring(self):
        for scope in (None, "financed", "all_equity"):
            doc = declared_document("monitoring", "multifamily", "debt_structure")
            if scope:
                doc.frontmatter.value["financing_scope"] = scope
            result = validate(doc)
            for stage in STAGES[2:]:
                self.assertIs(result["stage_readiness"][stage], scope == "all_equity")
            gaps = [i["section"] for i in result["issues"] if i["code"] == "DQ-06"]
            self.assertEqual(gaps, [] if scope == "all_equity" else ["debt_structure"])

    def test_caller_and_declared_gaps_include_earliest_stage_once(self):
        for declared, target in (("screening", "closing"), ("closing", "screening")):
            raw = header(declared).replace(b'property_address: "123 Main St"\n', b'')
            raw += well_formed("property", total_units=1)
            raw += well_formed("borrower_sponsor", name="A", principals=[{}])
            result = validate(parse(raw), stage=target)
            self.assertEqual([i["field"] for i in result["info"] if i["code"] == "DQ-04"],
                             ["address", "principals"])
            debt = [i for i in result["info"] if i["code"] == "DQ-06" and i["section"] == "debt_structure"]
            self.assertEqual(len(debt), 1)
            self.assertIn("term_sheet", debt[0]["message"])

    def test_stated_sponsor_needs_principals_and_debt_needs_a_business_leaf(self):
        raw = header("term_sheet") + property_block(address={"street": "123 Main St"})
        raw += well_formed("rent_roll", stated=True) + well_formed("debt_structure", _notes="pending")
        raw += well_formed("borrower_sponsor", name="A", principals=[{"name": None}])
        result = validate(parse(raw))
        self.assertFalse(result["errors"])
        self.assertEqual([i["field"] for i in result["info"] if i["code"] == "DQ-04"], ["principals"])
        self.assertEqual([i["section"] for i in result["info"] if i["code"] == "DQ-06"], ["debt_structure"])
        self.assertFalse(stage_readiness(parse(raw + well_formed("debt_structure", loan_amount=0)))["term_sheet"])

    def test_screening_scaffold_reports_only_inherited_scope_gaps(self):
        raw = header("screening") + well_formed("property") + well_formed("debt_structure") + well_formed("validation")
        result = validate(parse(raw))
        self.assertFalse(result["stage_readiness"]["scope"])
        self.assertFalse(result["stage_readiness"]["screening"])
        self.assertFalse(result["stage_readiness"]["term_sheet"])
        self.assertEqual([i["field"] for i in result["info"] if i["code"] == "DQ-04"],
                         ["property.total_units|valuation.purchase_price|frontmatter.quick_metrics.purchase_price"])
        self.assertEqual({i["section"] for i in result["issues"] if i["code"] == "DQ-06"}, {"property"})

    def test_selected_external_property_stays_unavailable_despite_later_inline_component(self):
        raw = header() + external("property", variant="selected", role="primary")
        body = parse(HEADER + property_block()).source.blocks[0].parsed.value
        raw += block("property", body, variant="later", role="component")
        parsed = parse(raw); before = copy.deepcopy(parsed); result = validate(parsed)
        self.assertFalse(result["stage_readiness"]["scope"])
        self.assertFalse(any(i["code"] in ("DQ-04", "CC-13", "CC-14") for i in result["issues"]))
        self.assertEqual(result["composition_assessment"]["status"], "unresolved")
        self.assertEqual(parsed, before)

    def test_external_presence_history_and_current_head_are_distinct(self):
        raw = header("monitoring")
        for section in requirements("monitoring", "multifamily"):
            raw += external(section)
        result = validate(parse(raw))
        self.assertFalse(result["stage_readiness"]["scope"])
        self.assertFalse(any(result["stage_readiness"].values()))
        self.assertFalse(any(i["code"] == "DQ-06" for i in result["issues"]))
        raw = header() + block("property", {"address": "123 Main St", "asset_class": "multifamily", "total_units": 1}, superseded=True)
        self.assertFalse(stage_readiness(parse(raw))["scope"])
        raw += property_block(total_units=None)
        self.assertFalse(stage_readiness(parse(raw))["scope"])
        raw += property_block()
        self.assertTrue(stage_readiness(parse(raw))["scope"])


if __name__ == "__main__":
    unittest.main()
