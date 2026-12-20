import unittest
from uwmd_exact import minor_units, CalcError


class CurrencyTests(unittest.TestCase):
    def test_minor_units(self):
        sample = {'CAD': 2, 'CHF': 2, 'JPY': 0, 'KRW': 0, 'KWD': 3, 'BHD': 3, 'CLP': 0, 'ISK': 0, 'CLF': 4, 'XCG': 2}
        for code, places in sample.items():
            self.assertEqual(minor_units(code), places)
        for code in ('XAU', 'XYZ', 'usd', []):
            with self.assertRaises(CalcError) as raised:
                minor_units(code)
            self.assertEqual(raised.exception.code, 'REQ-05')
