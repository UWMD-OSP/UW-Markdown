"""Shared exact-claim diagnostic vectors."""
import json
from pathlib import Path
import unittest

from uwmd_calc import evaluate_expression
from uwmd_calc_errors import CalcError
from uwmd_metrics import verify_stated_metrics
from uwmd_reader import parse
from uwmd_validation_builtins import builtin_rules
from uwmd_validation_core import Ledger

VECTORS = json.loads((Path(__file__).resolve().parents[2] / "conformance/vectors/exact-claims.json").read_text(encoding="utf8"))


class ExactClaims(unittest.TestCase):
    def test_class_diagnostics(self):
        for case in VECTORS['classes']:
            with self.subTest(case=case['id']):
                ledger = Ledger(parse(case['source'].encode()))
                builtin_rules(ledger)
                codes = [issue['code'] for issue in ledger.issues]
                for code in case['include']:
                    self.assertIn(code, codes)
                for code in case['exclude']:
                    self.assertNotIn(code, codes)

    def test_section_guards(self):
        doc = parse(next(v['source'] for v in VECTORS['classes'] if v['id'] == 'CC-DC-08').encode())
        for case in VECTORS['expressions']:
            with self.subTest(formula=case['formula']):
                if 'error' in case:
                    with self.assertRaises(CalcError) as caught:
                        evaluate_expression(case['formula'], doc, exact=True)
                    self.assertEqual(caught.exception.code, case['error'])
                else:
                    self.assertIs(evaluate_expression(case['formula'], doc, exact=True), case['value'])

    def test_statement_before_inputs(self):
        case = VECTORS['metric']
        items = verify_stated_metrics(parse(case['source'].encode()))['evidence']
        assert isinstance(items, list)
        item = next(row for row in items if row['path'] == case['path'])
        self.assertEqual((item['state'], item['reason']), ('unverifiable', case['reason']))
