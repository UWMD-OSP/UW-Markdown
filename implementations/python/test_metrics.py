"""Known-answer precision controls and unchanged portable commands, not a tier claim."""
import importlib.util
import json
from pathlib import Path
import sys
import unittest
from uwmd_metrics import _precision,verify_stated_metrics
from uwmd_calc_errors import CalcError
from uwmd_reader import parse

ROOT=Path(__file__).resolve().parents[2]

class MetricTests(unittest.TestCase):
    def test_coverage_selectors(self):
        doc = parse(b'''---
uw_version: "3.0"
asset_class: multifamily
conventions:
  reserves_placement: below-noi
  dscr_debt_service: actual
quick_metrics:
  dscr_ncf: 1.1250
  dscr_ncf_dscr_debt_service: amortizing-constant
---
```json uw:section=noi_model
{"coverage_period":{"start":"2028-02-29","end_exclusive":"2029-02-28","point_in_time":"closing"},"income":{"effective_gross_income":2000000},"expenses":{"operating_ex_reserves":600000,"replacement_reserves":{"value":50000},"ti_lc":{"value":0},"recurring_capital_expenditures":{"value":0}},"net_cash_flow":1350000}
```
```json uw:section=debt_structure
{"coverage_period":{"start":"2028-02-29","end_exclusive":"2029-02-28","point_in_time":"closing"},"annual_debt_service":1000000,"amortizing_sizing_annual_debt_service":1200000,"opening_balance":-9000000,"sizing_metrics":{"dscr_ncf":[{"value":1.35},{"value":1.3500,"dscr_debt_service":"amortizing-constant"}],"debt_yield_ncf":[{"value":0.150,"balance":"balance-at-period"}]}}
```
''')
        quick, missing, sizing, negative = verify_stated_metrics(doc)['evidence']
        self.assertEqual((quick['state'], quick['stated_decimals']), ('verified', 4))
        self.assertEqual(missing['reason'], 'REQ-01')
        self.assertEqual(sizing['path'], 'debt_structure.sizing_metrics.dscr_ncf[1].value')
        self.assertEqual((sizing['state'], sizing['computed']), ('failed', 1.125))
        self.assertEqual(negative['reason'], 'NUM-02')
        mismatch = parse(doc.source.raw.replace(b'2029-02-28', b'2029-03-01', 1))
        self.assertEqual(verify_stated_metrics(mismatch)['evidence'][0]['state'], 'unverifiable')

    def test_physical_home_keeps_source_evidence(self):
        doc = parse(b'''---
uw_version: "3.0"
asset_class: land
currency_code: CAD
---
```json uw:section=noi_model
{"income":{"effective_gross_income":9007199254740993},"expenses":{"total_operating_expenses":9007199254740992},"net_operating_income":1}
```
```json uw:section=property
{"gross_acres":9007199254740993}
```
''')
        report = verify_stated_metrics(doc)
        self.assertEqual(report['counts'], dict(verified=2, failed=0, unverifiable=0))
        # Protocol VIII.5.1: a raw size (round_to null) is compared exactly, at no decimal place.
        self.assertEqual({row['id']: 'comparison_decimals' in row for row in report['evidence']},
                         {'land_carry_noi': True, 'gross_acres': False})

    def test_arithmetic_limits_are_claim_local(self):
        for residual in ('1.1368683772161603e-13', '1e-' + '9' * 4500):
            source = b'''---
uw_version: "3.0"
asset_class: multifamily
quick_metrics:
  cap_rate: RESIDUAL
  price_per_unit: 10
---
```json uw:section=property
{"total_units":1}
```
```json uw:section=valuation
{"purchase_price":10,"extension":RESIDUAL}
```
```json uw:section=noi_model
{"net_operating_income":1}
```
'''.replace(b'RESIDUAL', residual.encode())
            items = {e['path']: e for e in verify_stated_metrics(parse(source))['evidence']}
            self.assertEqual(items['quick_metrics.cap_rate']['reason'], 'NUM-03')
            self.assertEqual(items['quick_metrics.price_per_unit']['reason'], 'REQ-02')
            self.assertEqual(items['property.total_units']['state'], 'verified')

    def test_original_token_precision(self):
        for token,value,places in [('1.20',1.2,2),('1.200e-2',.012,5),('1e3',1000,0)]:
            self.assertEqual(_precision(token,value),places)
        for token,value in [(None,1),('1.20',1.3),('NaN',1)]:
            with self.assertRaises(CalcError): _precision(token,value)
    def test_every_home_and_unbound_lookalike(self):
        source=b'''---
uw_version: "3.0"
asset_class: multifamily
quick_metrics:
  cap_rate: 0.05
---
```json uw:section=noi_model
{"net_operating_income":50}
```
```json uw:section=valuation
{"purchase_price":1000,"going_in_cap_rate":0.06,"cap_rate_trailing":0.07}
```
'''
        doc=parse(source)
        report=verify_stated_metrics(doc)
        self.assertEqual(report['counts'],dict(verified=1,failed=1,unverifiable=0))
        self.assertEqual({e['path'] for e in report['evidence']},{'quick_metrics.cap_rate','valuation.going_in_cap_rate'})
        self.assertEqual(doc.source.raw,source)
    def test_actual_unchanged_portable_cases_without_manifest_override(self):
        spec=importlib.util.spec_from_file_location('python_verifier_case_driver',ROOT/'conformance/runner/runner.py')
        driver=importlib.util.module_from_spec(spec); spec.loader.exec_module(driver)
        impl=[sys.executable,'-B',str(ROOT/'implementations/python/uwmd.py')]
        total=0
        for path in sorted((ROOT/'conformance/runner/cases').glob('*.case.json')):
            case=json.loads(path.read_text(encoding='utf8'))
            if case['command'] not in ('verify-metrics','verify-cash-flows','verify-capital-stack','verify-lease-up','verify-waterfall','verify-property-cash-flows','verify-receipt'): continue
            total+=1
            with self.subTest(case=case['id']):
                _,problems=driver.run_case(impl,case,60,receipt_engine=("org.uwmd.python","0.0.0-dev"))
                self.assertEqual(problems,[])
        self.assertGreater(total,0)
