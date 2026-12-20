import unittest

from uwmd_claims import claim_checks
from uwmd_reader import parse


def checks(quick='', service='100', requests=()):
    front = 'quick_metrics:\n' + quick if quick else ''
    window = '{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"}'
    document = parse(f'''---
uw_version: "3.0"
asset_class: multifamily
conventions:
  reserves_placement: below-noi
{front}
---
```json uw:section=noi_model
{{"coverage_period":{window},"net_operating_income":135}}
```
```json uw:section=debt_structure variant=a
{{"_role":"senior","coverage_period":{window},"annual_debt_service":{service}}}
```
'''.encode())
    rows = claim_checks(document, requests, lambda code, path, params: dict(code=code, path=path, params=params))
    return [row for row in rows if row['path'].startswith('/frontmatter/quick_metrics/')]


class Claims(unittest.TestCase):
    def test_derived_denominator(self):
        from unittest.mock import patch
        from uwmd_claims import dictionary_entries
        metrics = [dict(m, formula="noi_model.net_operating_income / (debt_structure.annual_debt_service - noi_model.net_operating_income)")
                   if m["id"] == "cap_rate" else m for m in dictionary_entries("multifamily")]
        with patch("uwmd_claims.dictionary_entries", return_value=metrics):
            row, = checks("  cap_rate: 1.35", "35")
            self.assertEqual(row["diagnostics"][0]["code"], "NUM-02")

    def test_comparison(self):
        item, = checks('  dscr_noi: 1.40\n  dscr_noi_dscr_debt_service: actual', requests=[dict(check='dscr_noi')])
        self.assertEqual((item['state'], item['computed']), ('failed', 1.35))
        issue, = item['diagnostics']
        self.assertEqual((issue['code'], issue['params']['expected'], issue['params']['actual']), ('CHK-01', '1.35', '1.40'))

    def test_compute(self):
        rows = {c['period']: c for c in checks('  dscr_noi_dscr_debt_service: actual', requests=[
            dict(check='dscr_noi', mode='compute', period='Y1'), dict(check='dscr_noi', period='Y2')])}
        self.assertEqual((rows['Y1']['state'], rows['Y1']['computed']), ('not_present', 1.35))
        issue, = rows['Y2']['diagnostics']
        self.assertEqual(issue['params'], dict(expected_type='number', unit='x'))
        self.assertEqual((issue['code'], issue['path']), ('REQ-02', '/frontmatter/quick_metrics/dscr_noi'))

    def test_service(self):
        for service, code in [('null', 'REQ-03'), ('0', 'NUM-01'), ('-1', 'NUM-02'), ('1e-19', 'NUM-03')]:
            with self.subTest(service=service):
                item, = checks('  dscr_noi: 1.35\n  dscr_noi_dscr_debt_service: actual', service)
                issue, = item['diagnostics']
                self.assertEqual((item['state'], issue['code'], issue['path']),
                                 ('unverifiable', code, '/sections/debt_structure/a/content/annual_debt_service'))

    def test_independent(self):
        rows = {c['check']: c['diagnostics'] for c in checks('  cap_rate: 1e-19\n  x_private: 1',
                requests=[dict(check='price_per_unit', mode='compute'), dict(check='x_private')])}
        self.assertEqual(rows['cap_rate'][0]['params'], dict(resource='scale', limit=18))
        self.assertEqual(rows['x_private'][0]['code'], 'REQ-05')
        self.assertTrue({'/sections/property', '/sections/valuation'} <= {d['path'] for d in rows['price_per_unit']})

    def test_ncf_missing_evidence(self):
        doc = parse(b'---\nuw_version: "3.0"\nasset_class: multifamily\nquick_metrics:\n  dscr_ncf: 1.35\n---\n')
        item, = claim_checks(doc, [], lambda code, path, params: dict(code=code, path=path, params=params))
        self.assertTrue({'/sections/debt_structure', '/sections/noi_model'} <= {d['path'] for d in item['diagnostics']})

    def test_selected_operands(self):
        doc = parse(b'''---
uw_version: "3.0"
asset_class: multifamily
quick_metrics:
  cash_on_cash: 0.10
---
```json uw:section=debt_structure
{"ltv_basis":"purchase-price","loan_amount":50,"sizing_metrics":{"ltv":0.50}}
```
```json uw:section=valuation
{"purchase_price":100}
```
```json uw:section=sources_uses
{"equity_metrics":{"equity_total":50}}
```
```json uw:section=dcf
{"annual_cash_flows":[{"year":1,"net_cash_flow_levered":5}]}
```
''')
        rows = claim_checks(doc, [], lambda code, path, params: dict(code=code, path=path, params=params))
        self.assertEqual([c['state'] for c in rows], ['verified', 'verified'])

    def test_property_identity_and_currency(self):
        doc = parse(b'''---
uw_version: "3.0"
quick_metrics:
  cap_rate: 0.1
  price_per_unit: 50
  private_ratio: 2
---
```json uw:section=property
{"asset_class":"multifamily","total_units":2}
```
```json uw:section=valuation
{"purchase_price":100}
```
```json uw:section=noi_model
{"net_operating_income":10.05}
```
''')
        results = claim_checks(doc, [dict(check='private_ratio')], lambda code, path, params: dict(code=code, path=path, params=params))
        issues = {c['check']: c['diagnostics'][0] for c in results}
        self.assertEqual(issues['cap_rate']['params'], dict(expected='0.101', actual='0.1', unit='%'))
        self.assertEqual(issues['price_per_unit']['path'], '/frontmatter/currency_code')
        self.assertEqual(issues['private_ratio']['code'], 'REQ-05')

    def test_explicit_target(self):
        doc = parse(b'''---
uw_version: "3.0"
asset_class: multifamily
---
```json uw:section=property
{"total_units":2.5}
```
```json uw:section=x_screen
{"a/b~":2}
```
''')
        request = dict(check='total_units', path='/extensions/x_screen/block/content/a~1b~0')
        item, = claim_checks(doc, [request], lambda code, path, params: dict(code=code, path=path, params=params))
        issue, = item['diagnostics']
        self.assertEqual((issue['code'], issue['params'].get('expected'), issue['params'].get('actual')),
                         ('CHK-01', '2.5', '2'))
