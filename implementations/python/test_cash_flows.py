"""Independent dated known-answer, failure-priority and source-preservation controls."""
import copy
import math
import unittest
from uwmd_cash_flows import cash_flow_report,verify_cash_flow_series,xnpv,xirr
from test_reader import HEADER, block
from uwmd_reader import parse
from uwmd_calc_errors import CalcError

class CashFlowTests(unittest.TestCase):
    def test_known_zero_rate_same_day_and_ordinal_identity(self):
        rows=[dict(date='2024-01-01',amount=-100),dict(date='2024-01-01',amount=20),dict(date='2024-12-31',amount=88)]
        snapshot=copy.deepcopy(rows)
        self.assertEqual(xnpv(0,rows),8)
        self.assertEqual(xnpv(.1,rows),0)
        self.assertAlmostEqual(xirr(rows),.1,places=10)
        self.assertEqual(rows,snapshot)
    def test_both_day_counts_and_no_host_exponential(self):
        rows=[dict(date='2025-01-01',amount=-100),dict(date='2025-12-27',amount=110)]
        self.assertEqual(xnpv(.1,rows,'actual/360'),0)
        with self.assertRaises(CalcError): xnpv(-1,rows)
    def test_missing_and_procedure_refusal_remain_distinct(self):
        payload=dict(series=[dict(date='2026-01-01',amount=10)],stated_metrics=dict(moic=2,xirr=.1))
        result,checked=verify_cash_flow_series(payload)
        self.assertEqual(checked,['moic','xirr'])
        self.assertEqual(result['verdict'],'failed')
        self.assertEqual([i['severity'] for i in result['issues']],['indeterminate','failure'])
    def test_no_double_rounding_or_mutation(self):
        payload=dict(series=[dict(date='2026-01-01',amount=1.005)],stated_metrics=dict(total_net=1.01))
        snapshot=copy.deepcopy(payload)
        self.assertEqual(verify_cash_flow_series(payload,currency_code='USD')[0]['verdict'],'verified')
        self.assertEqual(payload,snapshot)
    def test_invalid_series_is_unverifiable(self):
        payload=dict(series=[dict(date='2026-02-30',amount=1)],stated_metrics=dict(total_net=1))
        self.assertEqual(verify_cash_flow_series(payload)[0]['verdict'],'unverifiable')

    def report(self, currency, amount=2, **claims):
        header = HEADER if not currency else HEADER.replace(b'deal_id:', b'currency_code: '+currency+b'\ndeal_id:')
        rows = [dict(date='2026-01-01',amount=-1), dict(date='2027-01-01',amount=amount)]
        raw = header + block('cash_flow_series', dict(series=rows,stated_metrics=claims))
        return cash_flow_report(parse(raw))['verification']

    def test_currency_quantum_and_source_precision(self):
        self.assertEqual(self.report(b'JPY',total_net=1.49)['verdict'],'verified')
        self.assertEqual(self.report(b'KWD',total_net=1.001)['verdict'],'failed')
        self.assertEqual(self.report(b'JPY',9007199254740993,total_net=9007199254740993)['verdict'],'failed')

    def test_only_money_claims_require_currency(self):
        v=self.report(None,total_net=1,moic=2,xnpv=dict(rate=0,value=1),xirr=1)
        self.assertEqual(v['verdict'],'unverifiable')
        self.assertEqual([i['metric'] for i in v['issues']],['total_net','xnpv'])
        for issue in v['issues']:
            self.assertEqual(issue['code'],'CF-UNEVALUABLE')
            self.assertIn('REQ-02',issue['message'])

    def test_decimal_limits_are_local(self):
        payload=dict(series=[dict(date='2026-01-01',amount=-1),dict(date='2027-01-01',amount=2),
                             dict(date='2027-01-01',amount=1e-19)],stated_metrics=dict(moic=2,xirr=1))
        v,_=verify_cash_flow_series(payload)
        self.assertEqual([i['metric'] for i in v['issues']],['moic'])
        for issue in v['issues']:
            self.assertEqual(issue['code'],'CF-UNEVALUABLE')
            self.assertIn('NUM-03',issue['message'])
        payload['series'].pop()
        payload['stated_metrics']=dict(total_net=1e-19,moic=3)
        v,_=verify_cash_flow_series(payload,currency_code='USD')
        self.assertEqual([i['code'] for i in v['issues']],['CF-UNEVALUABLE','CF-METRIC-DISAGREES'])
        self.assertIn('NUM-03',v['issues'][0]['message'])
        self.assertEqual(v['verdict'],'failed')
