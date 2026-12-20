"""RFC 0136 assessment boundaries, independent of the comparison formulas."""
import json
from pathlib import Path
import tempfile
import unittest

from test_reader import HEADER
from test_validation import well_formed
from uwmd import main
from uwmd_assessment import assess_record, diagnostic
from uwmd_reader import parse


def screen(extra="", blocks=b""):
    return HEADER.replace(b"unknown_key: retained", extra.encode()) + well_formed(
        "property", total_units=10) + blocks


class AssessmentTests(unittest.TestCase):
    def test_class_conflict_does_not_select_units(self):
        doc = parse(HEADER + well_formed("property", asset_class="office", total_units=10))
        intake = [{"path": "/frontmatter/quick_metrics/total_units", "unit": "wrong"}]
        self.assertEqual([d["code"] for d in assess_record(doc, {"intake": intake})["diagnostics"]], ["CHK-02"])

    def test_null_formula_is_unstated(self):
        report = assess_record(parse(screen("quick_metrics:\n  cap_rate: null")))
        self.assertIn(dict(path="/frontmatter/quick_metrics/cap_rate", state="present", stated=False), report["inventory"])

    def test_raw_size_is_not_a_comparison(self):
        report = assess_record(parse(screen("quick_metrics:\n  total_units: 99")))
        self.assertEqual(report["arithmetic"], "not_present")

    def test_requested_extension_once(self):
        doc = parse(screen(blocks=well_formed("x_lender_covenant", target=2)))
        request = dict(check="x_lender_covenant", path="/extensions/x_lender_covenant/block")
        checks = assess_record(doc, {"requests": [request]})["checks"]
        self.assertEqual(len(checks), 1)
        self.assertEqual([d["code"] for d in checks[0]["diagnostics"]], ["REQ-05"])

    def test_scope_variant_targets(self):
        raw = (HEADER + well_formed("property", _role="primary", year_built=2000)
               + well_formed("valuation", _role="primary", year=1))
        raw = raw.replace(b"section=property", b"section=property variant=base").replace(
            b"section=valuation", b"section=valuation variant=as_is")
        self.assertIn("base", parse(raw).projection()["sections"]["property"])
        report = assess_record(parse(raw), {"stage": "screening"})
        gap = next(d for d in report["diagnostics"] if d["code"] == "DQ-04")
        self.assertEqual(gap["params"]["one_of"], ["/sections/property/base/content/total_units",
            "/sections/valuation/as_is/content/purchase_price", "/frontmatter/quick_metrics/purchase_price"])
        self.assertEqual(gap["path"], gap["params"]["one_of"][0])

    def test_registered_unit(self):
        row = {"path": "/frontmatter/quick_metrics/dscr_noi", "unit": "%"}
        report = assess_record(parse(screen()), {"intake": [row]})
        self.assertFalse(report["valid"])

    def test_review_edges(self):
        for raw, expected in [
            (screen().replace(b"deal_id:", b"other:"), "not_present"),
            (screen(blocks=well_formed("x_lender_covenant", target=2)), "unverifiable"),
            (screen("quick_metrics:\n  x_summary: 2"), "not_present"),
            (screen("financing_scope: all_equity\nquick_metrics:\n  loan_per_unit: 0"), "failed"),
            (screen("distribution_scope: single_owner", well_formed("ownership", partner_allocations=[dict(gp_share=0.3)])), "failed"),
        ]:
            with self.subTest(expected=expected):
                self.assertEqual(assess_record(parse(raw))["arithmetic"], expected)

    def test_invalid_stage_before_bad_source(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.uwx.md"
            path.write_bytes(b"bad")
            _, status = main(["assess", str(path), '{"stage":"bogus"}'])
            self.assertEqual(status, 1)

    def test_missing_ltv_basis_precedes_denominator(self):
        for name in ('08-variant-cross-checks', '10-declared-roles'):
            path = Path(__file__).resolve().parents[2] / 'conformance/documents/fixtures' / (name + '.uwx.md')
            skipped = assess_record(parse(path.read_bytes()))['skipped']
            self.assertIn('CC-02', skipped)
            self.assertEqual(skipped['CC-02']['reason'], 'field_absent')
            if name == '10-declared-roles':
                self.assertEqual(skipped['CC-02']['resolutions']['debt_structure']['via'], 'role')

    def test_cli_stage_and_empty_comparison(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "record.uwx.md"
            path.write_bytes(screen("deal_stage: screening"))
            result, status = main(["assess", str(path)])
            self.assertEqual(status, 0)
            self.assertEqual((result["valid"], result["ready"], result["origin"]),
                             (True, True, "declared"))
            self.assertEqual(result["arithmetic"], "not_present")
            self.assertIn(dict(path="/sections/debt_structure", state="not_present", stated=False),
                          result["inventory"])
            requested, _ = main(["assess", str(path), json.dumps({"stage": "term_sheet"})])
            self.assertEqual((requested["stage"], requested["origin"], requested["ready"]),
                             ("term_sheet", "requested", False))
            self.assertTrue(requested["readiness"]["screening"])

    def test_units_refuse_before_claims(self):
        path = "/sections/rent_roll/content/tenants/0/base_rent_annual"
        report = assess_record(parse(screen("currency_code: USD", blocks=well_formed("rent_roll", tenants=[
            {"base_rent_annual": 1000}]))), {"requests": [{"check": "coverage"}],
                                            "intake": [{"path": path, "unit": "USD/month"}]})
        self.assertFalse(report["valid"])
        self.assertIsNone(report["ready"])
        self.assertIsNone(report["arithmetic"])
        self.assertEqual(report["inventory"], [])
        self.assertEqual(report["checks"], [])
        issue, = [d for d in report["diagnostics"] if d["code"] == "UNIT-01"]
        self.assertEqual(issue["path"], path)
        self.assertEqual(issue["params"], dict(expected_unit="USD/year", actual_unit="USD/month"))

    def test_identity_and_scope_use_distinct_entries(self):
        self.assertEqual(diagnostic("CHK-02", "", {"conflicting_path": "/x"})["domain"], "arithmetic")
        self.assertEqual(diagnostic("CHK-02", "", {"conflicting_path": "/x"},
                                    "identity")["domain"], "structural")

    def test_scaffold_single_variant_and_zero_loan(self):
        blocks = well_formed("operating_statement").replace(b'operating_statement\n',
                                                             b'operating_statement variant=base\n')
        blocks += well_formed("debt_structure", loan_amount=0)
        result = assess_record(parse(screen("financing_scope: all_equity", blocks)),
                               {"requests": [{"check": "coverage"}]})
        self.assertIsNone(result["ready"])
        self.assertIn(dict(path="/sections/operating_statement/base", state="present", stated=False),
                      result["inventory"])
        check, = result["checks"]
        self.assertEqual(check["predicate"], "/frontmatter/financing_scope")
        self.assertEqual(result["arithmetic"], "not_applicable")

    def test_positive_loan_conflict_dominates_exclusion(self):
        result = assess_record(parse(screen("financing_scope: all_equity\ndistribution_scope: single_owner",
                                            well_formed("debt_structure", loan_amount=100))),
                               {"requests": [{"check": "coverage"}, {"check": "waterfall"}]})
        self.assertTrue(result["valid"])
        self.assertEqual(result["arithmetic"], "failed")
        checks = {c["check"]: c for c in result["checks"]}
        self.assertEqual(checks["waterfall"]["state"], "not_applicable")
        for name in ("coverage", "financing_scope"):
            self.assertEqual(checks[name]["state"], "failed")
            issue, = checks[name]["diagnostics"]
            self.assertEqual(issue["code"], "CHK-02")
            self.assertEqual(issue["params"]["conflicting_path"], "/sections/debt_structure/content/loan_amount")

    def test_unkept_rule_set(self):
        document = parse(screen())
        document.frontmatter.value["uw_version"] = "999.0"
        result = assess_record(document)
        self.assertIsNone(result["valid"])
        self.assertIsNone(result["ready"])
        self.assertEqual(result["inventory"], [])
        self.assertTrue(result["diagnostics"])

    def test_diagnostics_reject_bad_pointers_and_open_parameters(self):
        for code, path, params in (
            ("REQ-02", "/~3", {"expected_type": "number"}),
            ("CHK-02", "", {"conflicting_path": "not-a-pointer"}),
            ("REQ-05", "", {"rule": "a", "row": {}}),
            ("NUM-02", "", {"constraint": "unknown"}),
            ("NUM-03", "", {"resource": "scale", "limit": True}),
        ):
            with self.subTest(code=code), self.assertRaises(ValueError):
                diagnostic(code, path, params)

    def test_identity_stops_admission(self):
        document = parse(screen("deal_stage: screening"))
        document.source.blocks[0].parsed.value["address"] = "Other address"
        report = assess_record(document)
        self.assertIs(report["valid"], False)
        self.assertIsNone(report["ready"])
        issue, = [i for i in report["diagnostics"] if i["code"] == "CHK-02"]
        self.assertEqual((issue["capability"], issue["path"], issue["params"]),
                         ("identity", "/sections/property/content/address",
                          {"conflicting_path": "/frontmatter/property_address"}))

    def test_targets_and_periods_are_independent_of_inventory(self):
        document = parse(screen("deal_stage: term_sheet\nquick_metrics:\n  dscr_noi: null"))
        report = assess_record(document, {"stage": "screening", "requests": [
            {"check": "dscr_noi", "period": period} for period in ("Y2", "Y1")]})
        self.assertTrue(report["ready"])
        self.assertTrue(any(i["code"] == "DQ-06" for i in report["diagnostics"]))
        self.assertEqual([c["period"] for c in report["checks"]], ["Y1", "Y2"])
        self.assertEqual(report["arithmetic"], "unverifiable")
        self.assertIn(dict(path="/frontmatter/quick_metrics/dscr_noi", state="present", stated=False),
                      report["inventory"])

    def test_flag_and_duplicate_conflict_paths(self):
        report = assess_record(parse(screen("financing_scope: all_equity\nquick_metrics:\n  dscr_noi: 0.80\n  dscr_noi_dscr_debt_service: actual")))
        flag, = report["flags"]
        self.assertNotIn("section", flag)
        self.assertNotIn("field", flag)
        self.assertEqual(flag["path"], "/frontmatter/quick_metrics/dscr_noi")
        self.assertTrue(report["valid"])
        self.assertEqual(report["arithmetic"], "failed")
        for check in report["checks"]:
            issue, = check["diagnostics"]
            self.assertEqual(issue["params"], {"conflicting_path": flag["path"]})
        self.assertTrue(report["skipped"])
        self.assertTrue(all(entry["status"] == "skipped" for entry in report["skipped"].values()))

    def test_history_and_preferred_equity_do_not_establish_debt(self):
        history = well_formed("debt_structure", loan_amount=100).replace(
            b'"superseded": false', b'"superseded": true')
        preferred = well_formed("capital_stack", point_in_time="closing", tranches=[
            {"id": "pref", "class": "preferred_equity", "position": 1, "amount": 100, "rate": 0.08}])
        report = assess_record(parse(screen("financing_scope: all_equity\ndistribution_scope: single_owner",
                                            history + preferred)),
                               {"requests": [{"check": "coverage"}, {"check": "waterfall"}]})
        self.assertEqual(report["arithmetic"], "not_applicable")
        self.assertIn(dict(path="/sections/debt_structure", state="not_present", stated=False),
                      report["inventory"])

    def test_waterfall_conflicts_at_current_variant(self):
        series = well_formed("cash_flow_series", day_count="actual/365f", series=[
            dict(date="2025-01-01", amount=-100), dict(date="2026-01-01", amount=150)])
        series = series.replace(b"cash_flow_series\n", b"cash_flow_series variant=base\n")
        waterfall = well_formed("distribution_waterfall", cash_flow_ref=dict(variant="base"),
                                equity_split=dict(lp=.9, gp=.1), tiers=[
                                    dict(type="return_of_capital"), dict(type="split", lp_share=.8, gp_share=.2)])
        report = assess_record(parse(screen("distribution_scope: single_owner", series + waterfall)),
                               {"requests": [{"check": "waterfall"}]})
        self.assertEqual([c["check"] for c in report["checks"]], ["distribution_scope", "waterfall"])
        for check in report["checks"]:
            self.assertEqual(check["state"], "failed")
            issue, = check["diagnostics"]
            self.assertEqual(issue["params"]["conflicting_path"], "/sections/distribution_waterfall/default")

    def test_mixed_comparisons(self):
        period = dict(start="2028-01-01", end_exclusive="2029-01-01", point_in_time="closing")
        blocks = well_formed("debt_structure", annual_debt_service=100, coverage_period=period)
        blocks += well_formed("noi_model", net_operating_income=135, coverage_period=period)
        for stated, state, combined in (("1.35", "verified", "unverifiable"), ("1.40", "failed", "failed")):
            document = parse(screen("conventions:\n  reserves_placement: below-noi\nquick_metrics:\n"
                                    "  dscr_noi_dscr_debt_service: actual\n  dscr_noi: " + stated, blocks))
            # The quoted ratio can match while the subtotal and schedule lack evidence.
            self.assertEqual(assess_record(document)["arithmetic"], combined)
            report = assess_record(document, {"requests": [{"check": "x_unknown"}]})
            self.assertEqual([c["state"] for c in report["checks"] if c["check"] in ("dscr_noi", "x_unknown")],
                             [state, "unverifiable"])
            self.assertEqual(report["arithmetic"], combined)

    def test_cli_rejects_malformed_options(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "record.uwx.md"
            path.write_bytes(screen())
            for options in ({"requests": [{}]}, {"requests": [{"check": "coverage", "mode": "bad"}]},
                            {"intake": [{"path": "/x"}]}, {"stage": "bad"}):
                result, status = main(["assess", str(path), json.dumps(options)])
                self.assertEqual(status, 1)
                self.assertIn("error", result)

    def test_invalid_stage_is_diagnosed_without_emitting_an_unknown_stage(self):
        report = assess_record(parse(screen("deal_stage: invalid")))
        self.assertFalse(report["valid"])
        self.assertIsNone(report["stage"])
        self.assertIsNone(report["origin"])
        self.assertIn("INVALID-DEAL-STAGE-001", [d["code"] for d in report["diagnostics"]])

    def test_absent_optional_comparisons_are_inapplicable(self):
        skipped = assess_record(parse(screen()))["skipped"]
        for code in ("CC-11", "CC-12", "CC-15"):
            self.assertEqual(skipped[code]["reason"], "not_applicable")
        self.assertEqual(skipped["CC-02"]["reason"], "section_absent")

    def test_malformed_loan_stops_scope_evaluation(self):
        for value, constraint in (("100", "decimal_grammar"), (True, "decimal_grammar"), (-1, "nonnegative")):
            report = assess_record(parse(screen("financing_scope: all_equity",
                                                well_formed("debt_structure", loan_amount=value))),
                                   {"requests": [{"check": "coverage"}]})
            self.assertFalse(report["valid"])
            self.assertEqual(report["checks"], [])
            issue, = [d for d in report["diagnostics"] if d["code"] == "NUM-02"]
            self.assertEqual((issue["capability"], issue["params"]), ("validate", {"constraint": constraint}))

    def test_positive_debt_tranche_conflicts(self):
        stack = well_formed("capital_stack", point_in_time="closing", tranches=[
            {"id": "senior", "class": "senior_debt", "position": 1, "amount": 100, "rate": 0}])
        report = assess_record(parse(screen("financing_scope: all_equity", stack)))
        self.assertEqual(report["arithmetic"], "failed")
        check, = report["checks"]
        self.assertEqual(check["diagnostics"][0]["params"]["conflicting_path"],
                         "/sections/capital_stack/content/tranches/0/amount")
