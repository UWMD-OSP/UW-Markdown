"""Sensitivity profile controls (Protocol VIII.7), from the text and input files only.

Expected cells are divisions of round figures worked by hand:
600000/0.05 = 12,000,000; 660000/0.05 = 13,200,000; 600000/0.06 = 10,000,000;
660000/0.06 = 11,000,000; 600000/0.075 = 8,000,000; 660000/0.075 = 8,800,000;
600000/0.04 = 15,000,000; 900000/0.04 = 22,500,000; 600000/0.08 = 7,500,000;
900000/0.08 = 11,250,000.
"""
import json
from pathlib import Path
import subprocess
import sys
import unittest

from uwmd_calc import evaluate_calc
from uwmd_calc_errors import CalcError
from uwmd_reader import parse
from uwmd_sensitivity import evaluate_sensitivity

ROOT = Path(__file__).resolve().parents[2]
CASES = ROOT / "conformance" / "sensitivity"
BASE = {"id": "t", "base_formula": "noi_model.net_operating_income / dcf.exit_cap_rate",
        "row_axis": {"variable": "dcf.exit_cap_rate", "values": [0.05, 0.06]},
        "col_axis": {"variable": "noi_model.net_operating_income", "values": [600000, 660000]}}


def load(case):
    path = CASES / case / "deal.uwx.md"
    declaration = json.loads((CASES / case / "sensitivity.json").read_text(encoding="utf-8"))
    return parse(path.read_bytes(), filename=path.name), declaration


def values(result):
    return [[cell.get("value") for cell in row] for row in result["grid"]]


class SensitivityTests(unittest.TestCase):
    def setUp(self):
        self.document, _ = load("01-exit-value-grid")

    def refusal(self, **changes):
        declaration = {**BASE, **changes}
        for key in [key for key, value in changes.items() if value is ...]:
            del declaration[key]
        with self.assertRaises(CalcError) as caught:
            evaluate_sensitivity(declaration, self.document)
        return caught.exception.code

    def test_container_axis_variable_is_a_typed_refusal(self):
        for value in ([], {}):
            with self.subTest(value=value):
                self.assertEqual(self.refusal(row_axis={'variable':value,'values':[1,2]}),'CALC-SENS-001')

    def test_grid_follows_declared_axis_order(self):
        document, declaration = load("01-exit-value-grid")
        result = evaluate_sensitivity(declaration, document)
        self.assertEqual(values(result), [[12000000.0, 13200000.0], [10000000.0, 11000000.0], [8000000.0, 8800000.0]])
        self.assertEqual(result["failed_cells"], 0)
        self.assertTrue(all("error" not in cell for row in result["grid"] for cell in row))

    def test_failed_cell_does_not_fail_the_table(self):
        document, declaration = load("02-error-cell")
        result = evaluate_sensitivity(declaration, document)
        self.assertEqual(values(result), [[12000000.0, 13200000.0], [None, None]])
        self.assertEqual(result["failed_cells"], 2)
        for cell in result["grid"][1]:
            self.assertNotIn("value", cell)  # A value or its error, never both.
            self.assertEqual(cell["error"]["code"], "CALC-DIV-ZERO")

    def test_overrides_shadow_and_never_write(self):
        path = CASES / "03-document-unchanged" / "deal.uwx.md"
        before = path.read_bytes()
        document, declaration = load("03-document-unchanged")
        plain = {"id": "plain", "formula": declaration["base_formula"], "unit": "$"}
        first = evaluate_calc(plain, document)
        result = evaluate_sensitivity(declaration, document)
        self.assertEqual(values(result), [[15000000.0, 22500000.0], [7500000.0, 11250000.0]])
        self.assertEqual(evaluate_calc(plain, document), first)
        self.assertEqual(first["value"], 10000000.0)
        self.assertEqual(path.read_bytes(), before)

    def test_fixture_refusals(self):
        for case, code in (("04-refuse-same-variable", "CALC-SENS-004"), ("05-refuse-over-cell-limit", "CALC-SENS-003")):
            document, declaration = load(case)
            with self.assertRaises(CalcError) as caught:
                evaluate_sensitivity(declaration, document)
            self.assertEqual(caught.exception.code, code)

    def test_axis_refusals(self):
        self.assertEqual(self.refusal(row_axis=...), "CALC-SENS-001")
        self.assertEqual(self.refusal(col_axis={"variable": "", "values": [1, 2]}), "CALC-SENS-001")
        self.assertEqual(self.refusal(col_axis={"variable": "dcf.exit_cap_rate", "values": [1]}), "CALC-SENS-002")
        self.assertEqual(self.refusal(row_axis={"variable": "dcf.exit_cap_rate", "values": [1, "2"]}), "CALC-SENS-002")
        self.assertEqual(self.refusal(row_axis={"variable": "dcf.exit_cap_rate", "values": [1, True]}), "CALC-SENS-002")

    def test_bounds(self):
        wide = {"variable": "dcf.exit_cap_rate", "values": [index + 1 for index in range(65)]}
        self.assertEqual(self.refusal(row_axis=wide), "CALC-SENS-003")  # 65 x 2 = 130 cells, axis over 64.
        sixteen = [index + 1 for index in range(16)]
        result = evaluate_sensitivity({**BASE, "row_axis": {"variable": "dcf.exit_cap_rate", "values": sixteen},
                                       "col_axis": {"variable": "noi_model.net_operating_income", "values": sixteen}}, self.document)
        self.assertEqual((len(result["grid"]), len(result["grid"][0])), (16, 16))  # Exactly 256 is allowed.
        seventeen = sixteen + [17]
        self.assertEqual(self.refusal(row_axis={"variable": "dcf.exit_cap_rate", "values": seventeen},
                                      col_axis={"variable": "noi_model.net_operating_income", "values": sixteen}), "CALC-SENS-003")

    def test_round_to(self):
        for places in (13, -1, 2.5, "2", True):
            self.assertEqual(self.refusal(round_to=places), "CALC-SENS-005")
        # VIII.5: half away from zero through a decimal shift; 1.005 -> 1.01, -2.5 -> -3.
        declaration = {"id": "q", "base_formula": "noi_model.net_operating_income + dcf.exit_cap_rate",
                       "row_axis": {"variable": "dcf.exit_cap_rate", "values": [0, 0]},
                       "col_axis": {"variable": "noi_model.net_operating_income", "values": [1.005, -1.005]}, "round_to": 2}
        self.assertEqual(values(evaluate_sensitivity(declaration, self.document))[0], [1.01, -1.01])
        declaration.update(round_to=0)
        declaration["col_axis"] = {"variable": "noi_model.net_operating_income", "values": [-2.5, 2.5]}
        self.assertEqual(values(evaluate_sensitivity(declaration, self.document))[0], [-3.0, 3.0])

    def test_default_places_follow_unit(self):
        declaration = {**BASE, "base_formula": "dcf.exit_cap_rate / 3",
                       "row_axis": {"variable": "dcf.exit_cap_rate", "values": [1, 2]}}
        # 1/3 and 2/3 at the VIII.5 defaults: $ 2, % 6, x 4, absent 6.
        for unit, expected in (("$", [0.33, 0.67]), ("%", [0.333333, 0.666667]), ("x", [0.3333, 0.6667]), (None, [0.333333, 0.666667])):
            candidate = dict(declaration) if unit is None else {**declaration, "unit": unit}
            self.assertEqual([row[0] for row in values(evaluate_sensitivity(candidate, self.document))], expected)

    def test_refusal_precedes_cell_evaluation_in_table_order(self):
        # Every listed trigger is present; the table's first code is reported.
        self.assertEqual(self.refusal(row_axis=..., round_to=99), "CALC-SENS-001")
        same = {"variable": "dcf.exit_cap_rate", "values": [1]}
        self.assertEqual(self.refusal(row_axis=same, col_axis=same, round_to=99), "CALC-SENS-002")

    def test_cli(self):
        case = CASES / "02-error-cell"
        process = subprocess.run([sys.executable, "-B", str(ROOT / "implementations/python/uwmd.py"), "sensitivity",
                                  str(case / "deal.uwx.md"), str(case / "sensitivity.json"), "--json"],
                                 capture_output=True, encoding="utf-8", timeout=60)
        self.assertEqual((process.returncode, process.stderr), (0, ""))
        self.assertEqual(json.loads(process.stdout)["failed_cells"], 2)
        case = CASES / "04-refuse-same-variable"
        process = subprocess.run([sys.executable, "-B", str(ROOT / "implementations/python/uwmd.py"), "sensitivity",
                                  str(case / "deal.uwx.md"), str(case / "sensitivity.json"), "--json"],
                                 capture_output=True, encoding="utf-8", timeout=60)
        self.assertEqual(process.returncode, 1)
        self.assertEqual(json.loads(process.stdout)["error"]["code"], "CALC-SENS-004")


if __name__ == "__main__":
    unittest.main()
