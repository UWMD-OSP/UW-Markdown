import json
from pathlib import Path
import unittest

from uwmd_exact import monthly_boundary, run_vector

ROOT = Path(__file__).resolve().parents[2] / 'conformance'


class Arithmetic(unittest.TestCase):
    def test_calendar(self):
        self.assertEqual(monthly_boundary('2028-01-30', 1), '2028-02-29')
        self.assertEqual(monthly_boundary('2028-01-30', 2), '2028-03-30')
        self.assertEqual(monthly_boundary('2028-02-29', 1, True), '2028-03-31')

    def test_vectors(self):
        cases = json.loads((ROOT / 'vectors/arithmetic.json').read_text(encoding='utf8'))
        indexed = json.loads((ROOT / 'corpus-index.json').read_text(encoding='utf8'))['cases']
        ids = [item['scenario'] for item in indexed if item['suite'] == 'vectors']
        self.assertTrue(ids)
        self.assertEqual(len(ids), len(set(ids)))
        self.assertCountEqual(ids, [v['id'] for v in cases])
        for case in cases:
            with self.subTest(case=case['id']):
                self.assertEqual(case['expected'], run_vector(case))
                print('PASS', case['id'])
        wrong = dict(cases[0], expected={'value': '0.00'})
        self.assertNotEqual(wrong['expected'], run_vector(wrong))
