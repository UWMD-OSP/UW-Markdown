import unittest

from test_reader import HEADER, block
from test_validation import validate
from uwmd_reader import parse


class CoverageTests(unittest.TestCase):
    def test_split_entries(self):
        raw = HEADER[:-4] + b"quick_metrics:\n  debt_yield_ncf: 0.05\n  debt_yield_ncf_balance: loan-at-close\n---\n"
        raw += block("debt_structure", {"sizing_metrics": {"dscr_noi": [
            dict(value=.9, dscr_debt_service="actual"), dict(value=1.1, dscr_debt_service="amortizing-constant")]}})
        result = validate(parse(raw), financial_validity_errors=("FV-04",))
        self.assertEqual([i["field"] for i in result["deal_flags"]],
                         ["quick_metrics.debt_yield_ncf", "sizing_metrics.dscr_noi[1].value"])
        self.assertIn("sizing_metrics.dscr_noi[0].value", [i.get("field") for i in result["errors"]])

    def test_structure(self):
        raw = HEADER[:-4] + b"conventions:\n  dscr_basis: null\n  debt_yield_income: noi\n---\n"
        row = dict(value=1, dscr_debt_service="actual")
        raw += block("debt_structure", {"sizing_metrics": {"dscr_noi": [row, row], "inplace": {"dscr_ncf": [row]}},
                                        "stress_dscr": {"plus_100bps": {"debt_yield_noi": []}}})
        fields = {i.get("field") for i in validate(parse(raw))["errors"]}
        self.assertTrue({"conventions.dscr_basis", "conventions.debt_yield_balance",
                         "sizing_metrics.dscr_noi[1].dscr_debt_service", "sizing_metrics.inplace.coverage_period",
                         "stress_dscr.plus_100bps.debt_yield_noi"} <= fields)

    def test_cc05(self):
        raw = HEADER[:-4] + b"conventions:\n  reserves_placement: below-noi\n---\n"
        raw += block("noi_model", dict(income=dict(effective_gross_income=100), net_operating_income=102,
            net_cash_flow=501, expenses=dict(operating_ex_reserves=0, replacement_reserves=dict(value=100),
            ti_lc=dict(value=0), recurring_capital_expenditures=dict(value=0))))
        raw += block("debt_structure", dict(underwritten_noi=102, underwritten_ncf=501))
        self.assertEqual([i["field"] for i in validate(parse(raw))["issues"] if i["code"] == "CC-05"],
                         ["underwritten_noi", "underwritten_ncf"])

    def test_convention_layers(self):
        from uwmd_pro_forma import effective_conventions
        record = dict(debt_yield_income="noi", debt_yield_balance="loan-at-close", ltv_basis="purchase-price")
        profile = dict(ltv_basis="total-project-cost")
        self.assertEqual(effective_conventions(record, profile, dict(ltv_basis="underwritten-value")),
                         dict(debt_yield_basis=dict(income="noi", balance="loan-at-close"), ltv_basis="underwritten-value"))
        self.assertIsNone(effective_conventions(record, profile, dict(debt_yield_basis=dict(income="ncf"))))
        self.assertIsNone(effective_conventions(record, dict(dscr_basis=None), dict(dscr_basis="noi")))

    def test_clamped_year_signed_interest_and_io_only_sizing(self):
        window = dict(start="2028-02-29", end_exclusive="2029-02-28")
        row = dict(**window, interest=-1, scheduled_principal=0,
                   segments=[dict(**window, principal=100, annual_rate=-.01)])
        raw = HEADER + block("debt_structure", dict(coverage_period=dict(**window, point_in_time="closing"),
                             scheduled_service=[row], amortizing_sizing_service=[row]))
        self.assertEqual([i["field"] for i in validate(parse(raw))["issues"] if i["code"] == "COVERAGE-001"],
                         ["amortizing_sizing_service"])

    def test_invalid_profile_and_relationship(self):
        claim = dict(conventions=dict(debt_yield_basis=dict(income="noi")),
                     relationships=[dict(conventions=dict(dscr_basis=None))])
        result = validate(parse(HEADER + block("dcf", dict(pro_forma=claim))))
        self.assertEqual([i["field"] for i in result["issues"] if i["code"] == "COVERAGE-001"],
                         ["pro_forma.conventions", "pro_forma.relationships[0].conventions"])
