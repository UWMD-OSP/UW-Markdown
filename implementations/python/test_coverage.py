"""Native RFC 0138 claims, independent of the metric dictionary."""
import json
import unittest
from unittest.mock import patch

from uwmd_assessment import assess_record, diagnostic
from uwmd_claims import claim_checks
from uwmd_reader import parse

WINDOW = dict(start='2028-02-29', end_exclusive='2029-02-28', point_in_time='closing')
Q = '/frontmatter/quick_metrics/'
D = '/sections/debt_structure/content/'
S = D + 'sizing_metrics/'
N = '/sections/noi_model/content/'


class Coverage(unittest.TestCase):
    def setUp(self):
        self.front = dict(reserves_placement='below-noi')
        self.quick = dict(dscr_ncf='1.35', dscr_ncf_dscr_debt_service='actual')
        self.exp = {name: dict(value=0) for name in (
            'real_estate_taxes insurance management_fees payroll_benefits utilities repairs_maintenance '
            'contract_services marketing_advertising administrative professional_fees ti_lc recurring_capital_expenditures'
        ).split()}
        self.exp.update(insurance=dict(value=600000, per_unit=9), operating_ex_reserves=600000,
                        replacement_reserves=dict(value=50000), total_operating_expenses=600000)
        self.noi = dict(coverage_period=WINDOW, expenses=self.exp, income=dict(effective_gross_income=2000000),
                        net_operating_income=1400000, net_cash_flow=1350000)
        self.size = {}
        self.loan = dict(coverage_period=WINDOW, sizing_metrics=self.size, annual_debt_service=1000000,
                         amortizing_sizing_annual_debt_service=1200000, loan_amount=10000000, opening_balance=9000000)
        self.blocks = {'noi_model': self.noi, 'debt_structure': self.loan}

    def doc(self, currency='USD', asset='office'):
        lines = ['---', 'uw_version: "3.0"', 'asset_class: ' + asset]
        if currency:
            lines.append('currency_code: ' + currency)
        for name, values in [('conventions', self.front), ('quick_metrics', self.quick)]:
            if values:
                lines.append(name + ':')
                lines.extend(f'  {key}: {value}' for key, value in values.items())
        lines.append('---')
        for section, block in self.blocks.items():
            lines.extend(['```json uw:section=' + section, json.dumps(block), '```'])
        return parse(('\n'.join(lines) + '\n').encode())

    def rows(self, **opts):
        with patch('uwmd_claims.dictionary_entries', return_value=[]):
            checks = claim_checks(self.doc(**opts), [], diagnostic)
        self.assertEqual(len(checks), len({c['path'] for c in checks}))
        return {c['path']: c for c in checks}

    def test_split(self):
        self.size.update(dscr_ncf=[dict(value=1.35, dscr_debt_service='actual'),
                                   dict(value=1.125, dscr_debt_service='amortizing-constant')],
                         debt_yield_ncf=[dict(value=.15, balance='balance-at-period')])
        self.quick.update(dscr_noi=1.4, dscr_noi_dscr_debt_service='actual',
                          debt_yield_noi=.14, debt_yield_noi_balance='loan-at-close')
        for asset in ('multifamily industrial office retail mixed_use self_storage hospitality manufactured_housing '
                      'student_housing senior_housing data_center').split():
            rows = self.rows(asset=asset)
            for name, path in [('dscr_ncf', Q+'dscr_ncf'), ('dscr_noi', Q+'dscr_noi'),
                               ('debt_yield_noi', Q+'debt_yield_noi'), ('dscr_ncf', S+'dscr_ncf/0/value'),
                               ('dscr_ncf', S+'dscr_ncf/1/value'), ('debt_yield_ncf', S+'debt_yield_ncf/0/value')]:
                self.assertEqual((rows[path]['check'], rows[path]['state']), (name, 'verified'))
        self.assertEqual(self.rows(asset='land')[Q+'dscr_ncf']['state'], 'unverifiable')

    def test_operating_chain(self):
        from uwmd_coverage import reconstructed_income
        self.exp['operating_ex_reserves'] = 500000
        self.exp['ti_lc']['value'] = 120000
        self.quick['dscr_ncf'] = 1.23
        self.assertEqual(reconstructed_income(self.doc()), dict(noi=1400000, ncf=1230000))
        rows = self.rows()
        self.assertEqual(rows[N+'expenses/operating_ex_reserves']['state'], 'failed')
        self.assertEqual(rows[N+'net_cash_flow']['state'], 'failed')
        self.assertEqual(rows[Q+'dscr_ncf']['state'], 'verified')
        self.front['reserves_placement'] = 'above-noi'
        self.assertEqual(reconstructed_income(self.doc()), dict(noi=1350000, ncf=1230000))

    def test_conditional(self):
        del self.exp['insurance']
        self.exp['ti_lc'] = None
        rows = self.rows(asset='multifamily')
        self.assertEqual(rows[Q+'dscr_ncf']['state'], 'verified')
        for path, code in [(N+'expenses/operating_ex_reserves','REQ-02'), (N+'net_cash_flow','REQ-03'),
                           (D+'annual_debt_service','REQ-02')]:
            self.assertIn(code, [d['code'] for d in rows[path]['diagnostics']])
        self.front.clear()
        self.assertEqual(self.rows()[Q+'dscr_ncf']['diagnostics'][0]['code'], 'REQ-01')

    def test_limits_and_selectors(self):
        self.quick.update(dscr_noi=1.4)
        for amount, code in [(0,'NUM-01'), (-1,'NUM-02'), (1e-19,'NUM-03'), (None,'REQ-03')]:
            self.loan['annual_debt_service'] = amount
            rows = self.rows()
            self.assertEqual(rows[Q+'dscr_ncf']['diagnostics'][0]['code'], code)
            self.assertEqual(rows[Q+'dscr_noi']['diagnostics'][0]['path'], Q+'dscr_noi_dscr_debt_service')

    def test_statement_limit_precedes_operand_requests(self):
        self.blocks.clear()
        self.quick = dict(dscr_noi='1e-19')
        issue, = self.rows()[Q+'dscr_noi']['diagnostics']
        self.assertEqual((issue['code'], issue['path']), ('NUM-03', Q+'dscr_noi'))

    def test_context(self):
        self.loan['point_in_time'] = 'stabilization'
        self.assertEqual(self.rows()[Q+'dscr_ncf']['state'], 'unverifiable')
        del self.loan['point_in_time']
        self.loan['_role'] = 'senior'
        self.blocks.pop('debt_structure')
        self.blocks.update({'debt_structure variant=a':self.loan, 'debt_structure variant=b':self.loan})
        self.assertEqual(self.rows()[Q+'dscr_ncf']['diagnostics'][0]['code'], 'REQ-04')

    def test_payment(self):
        self.front['interest_accrual'] = 'actual/365f'
        dates = dict(start=WINDOW['start'], end_exclusive=WINDOW['end_exclusive'])
        row = dict(**dates, interest=-1000, scheduled_principal=1001000,
                   segments=[dict(**dates, principal=100000, annual_rate=-.01)])
        self.loan.update(annual_debt_service=50, scheduled_service=[row], scheduled_posting_basis='per_payment')
        rows = self.rows()
        self.assertEqual(rows[D+'scheduled_service/0/interest']['state'], 'verified')
        self.assertEqual(rows[D+'annual_debt_service']['state'], 'failed')
        self.assertEqual(rows[Q+'dscr_ncf']['state'], 'verified')
        self.assertEqual(self.rows(currency=None)[Q+'dscr_ncf']['state'], 'verified')
        row['start'] = '2028-03-01'
        self.assertEqual(self.rows()[D+'annual_debt_service']['state'], 'unverifiable')

    def test_binding(self):
        self.size.update(binding_constraint='dscr_ncf', max_loan_at_dscr=100, max_loan_at_ltv=100,
                         dscr_ncf=[dict(value=1.35, dscr_debt_service='actual')])
        self.front.update(dscr_basis='noi', dscr_debt_service='actual')
        path = S+'binding_constraint'
        self.assertEqual(self.rows()[path]['diagnostics'][0]['params'], dict(expected='dscr_noi', actual='dscr_ncf'))
        self.front['dscr_basis'] = 'ncf'
        self.assertEqual(self.rows()[path]['state'], 'verified')
        self.size['max_loan_at_ltv'] = 99
        self.assertEqual(self.rows()[path]['state'], 'failed')
        self.size['max_loan_at_ltv'] = None
        self.assertEqual(self.rows()[path]['state'], 'unverifiable')

    def test_other_homes(self):
        entries = [dict(value=1.35, dscr_debt_service='actual')]
        self.size['inplace'] = dict(coverage_period=WINDOW, dscr_ncf=entries)
        self.loan['stress_dscr'] = dict(plus_100bps=dict(dscr_ncf=entries))
        rows = self.rows()
        for prefix in (S+'inplace/', D+'stress_dscr/plus_100bps/'):
            self.assertEqual(rows[prefix+'dscr_ncf/0/value']['state'], 'unverifiable')

    def test_exit(self):
        self.front['exit_noi_basis'] = 'forward-12'
        exit = dict(exit_noi=1500000, exit_cap_rate=.06, exit_value_gross=25000000)
        self.blocks['dcf'] = dict(exit_analysis=exit)
        path = '/sections/dcf/content/exit_analysis/exit_value_gross'
        self.assertEqual(self.rows()[path]['state'], 'verified')
        self.assertEqual(self.rows()[path]['origins'], ['/frontmatter/conventions/exit_noi_basis', path])
        exit['exit_cap_rate'] = 0
        self.assertEqual(self.rows()[path]['diagnostics'][0]['code'], 'NUM-01')
        exit.update(exit_cap_rate=.06, exit_noi_measure='ncf')
        self.assertEqual(self.rows()[path]['state'], 'unverifiable')

    def test_retired(self):
        self.quick = dict(dscr=1.4)
        self.blocks.clear()
        result = assess_record(self.doc())
        self.assertFalse(result['valid'])
        self.assertIn(('CHK-03', Q+'dscr'), [(d['code'], d['path']) for d in result['diagnostics']])

    def test_period_posting(self):
        self.front['interest_accrual'] = 'actual/365f'
        payments = []
        for start, end in [('2028-02-29', '2028-08-29'), ('2028-08-29', '2029-02-28')]:
            dates = dict(start=start, end_exclusive=end)
            payments.append(dict(**dates, interest=0, scheduled_principal=500000, segments=[
                dict(**dates, principal=1, annual_rate=.009)]))
        self.loan.update(scheduled_service=payments, scheduled_posting_basis='period_total')
        rows = self.rows()
        self.assertEqual(rows[D+'scheduled_service']['diagnostics'][0]['params']['expected'], '0.01')
        self.assertNotIn(D+'scheduled_service/0/interest', rows)
        self.loan['scheduled_posting_basis'] = 'per_payment'
        rows = self.rows()
        for i in range(2):
            self.assertEqual(rows[D+f'scheduled_service/{i}/interest']['state'], 'verified')
        payments[1]['start'] = '2028-08-28'
        self.assertEqual(self.rows()[D+'annual_debt_service']['state'], 'unverifiable')

    def test_no_subtotal_required(self):
        del self.noi['net_operating_income'], self.noi['net_cash_flow']
        del self.exp['operating_ex_reserves'], self.exp['total_operating_expenses']
        self.assertEqual(self.rows(currency=None)[Q+'dscr_ncf']['state'], 'verified')
        self.noi['income']['effective_gross_income'] = 0
        self.quick['dscr_ncf'] = '-0.6500'
        self.assertEqual(self.rows()[Q+'dscr_ncf']['state'], 'verified')

    def test_driver_choice(self):
        self.size.update(binding_constraint='debt_yield_ncf', max_loan_at_debt_yield=100,
                         debt_yield_ncf=[dict(value=.15, balance='balance-at-period')])
        self.front.update(debt_yield_income='ncf', debt_yield_balance='loan-at-close')
        rows = self.rows()
        self.assertEqual(rows[S+'binding_constraint']['state'], 'unverifiable')
        self.assertEqual(rows[S+'debt_yield_ncf/0/value']['state'], 'verified')
        self.front['debt_yield_balance'] = 'balance-at-period'
        self.assertEqual(self.rows()[S+'binding_constraint']['state'], 'verified')

    def test_ltc_and_basis(self):
        self.blocks['sources_uses'] = dict(uses=dict(total=20000000))
        self.size.update(ltc=.5, ltv=.5)
        self.blocks['valuation'] = dict(purchase_price=20000000)
        self.loan.update(ltv_basis='purchase-price')
        self.front.update(ltv_basis='underwritten-value')
        rows = {r['path']:r for r in claim_checks(self.doc(), [], diagnostic)}
        self.assertEqual(rows[S+'ltc']['state'], 'verified')
        self.assertEqual(rows[D+'ltv_basis']['state'], 'failed')

    def test_exact_and_conditional(self):
        self.quick['dscr_ncf'] = '1.35005'
        self.assertEqual(self.rows()[Q+'dscr_ncf']['diagnostics'][0]['params']['actual'], '1.3501')
        self.quick.update(dscr_noi='1.4000', dscr_noi_dscr_debt_service='actual')
        self.exp['ti_lc']['value'] = 1e-19
        rows = self.rows()
        self.assertEqual(rows[Q+'dscr_noi']['state'], 'verified')
        self.assertEqual(rows[Q+'dscr_ncf']['state'], 'unverifiable')
        self.assertEqual(rows[N+'net_cash_flow']['diagnostics'][0]['code'], 'NUM-03')

    def test_sizing_gap_and_derived_zero(self):
        self.quick['dscr_ncf_dscr_debt_service'] = 'amortizing-constant'
        row = dict(start='2028-03-01', end_exclusive=WINDOW['end_exclusive'], interest=-10, scheduled_principal=10)
        self.loan.update(amortizing_sizing_service=[row])
        del self.loan['amortizing_sizing_annual_debt_service']
        self.assertEqual(self.rows()[Q+'dscr_ncf']['state'], 'unverifiable')
        row['start'] = WINDOW['start']
        self.assertEqual(self.rows()[Q+'dscr_ncf']['diagnostics'][0]['code'], 'NUM-01')

    def test_shared_target(self):
        address = dict(section='frontmatter', variant=None, pointer='/quick_metrics/dscr_ncf')
        rel = dict(identity='coverage', procedure_version='1', target=address, inputs=[], unit='x',
                   conventions=dict(dscr_basis='noi'))
        self.blocks['dcf'] = dict(pro_forma=dict(relationships=[rel]))
        rows = {r['path']:r for r in assess_record(self.doc())['checks']}
        self.assertEqual(rows[Q+'dscr_ncf']['state'], 'unverifiable')
        self.assertEqual(rows[Q+'dscr_ncf']['computed'], 1.35)

    def test_available_senior(self):
        self.blocks.pop('debt_structure')
        self.blocks['debt_structure variant=bridge'] = dict(self.loan, _role='senior', point_in_time='closing')
        self.blocks['debt_structure variant=takeout'] = dict(self.loan, _role='senior', point_in_time='stabilization')
        self.assertEqual(self.rows()[Q+'dscr_ncf']['state'], 'verified')

    def test_io_transition(self):
        rows = [dict(start=WINDOW['start'], end_exclusive='2028-08-29', interest=500000, scheduled_principal=0),
                dict(start='2028-08-29', end_exclusive=WINDOW['end_exclusive'], interest=400000, scheduled_principal=100000)]
        self.loan.update(scheduled_service=rows, amortizing_sizing_service=rows)
        checks = self.rows()
        self.assertEqual(checks[D+'annual_debt_service']['state'], 'verified')
        self.assertEqual(checks[D+'amortizing_sizing_annual_debt_service']['state'], 'failed')
        self.assertEqual(checks[Q+'dscr_ncf']['state'], 'verified')
        self.assertEqual(checks[D+'scheduled_service/0/interest']['state'], 'unverifiable')

    def test_matching_stressed_operands(self):
        self.loan['stress_dscr'] = {key: dict(net_cash_flow=1200000, annual_debt_service=1000000,
                                                dscr_ncf=[dict(value=1.2, dscr_debt_service='actual')])
                                    for key in ('plus_100bps', 'plus_200bps', 'plus_300bps')}
        self.size['inplace'] = dict(coverage_period=WINDOW, net_operating_income=1000000, loan_amount=10000000,
                                    debt_yield_noi=[dict(value=.1, balance='loan-at-close')])
        rows = self.rows()
        for key in self.loan['stress_dscr']:
            self.assertEqual(rows[D+'stress_dscr/'+key+'/dscr_ncf/0/value']['state'], 'verified')
        self.assertEqual(rows[S+'inplace/debt_yield_noi/0/value']['state'], 'verified')

    def test_missing_maximum(self):
        self.size.update(binding_constraint='ltc', ltc=.4, max_loan_at_ltc=100, ltv=.5)
        check = self.rows()[S+'binding_constraint']
        self.assertEqual(check['diagnostics'][0]['path'], S+'max_loan_at_ltv')
        self.size.update(max_loan_at_ltv=100)
        self.assertEqual(self.rows()[S+'binding_constraint']['state'], 'verified')

    def test_variant_retirement_and_descriptive_family(self):
        self.blocks.pop('debt_structure')
        self.blocks['debt_structure variant=a'] = dict(_role='senior', sizing_metrics=dict(dscr_underwritten=1))
        self.blocks['dcf'] = dict(pro_forma=dict(rows=[dict(family='debt_yield')]))
        self.assertEqual([d['path'] for d in assess_record(self.doc())['diagnostics'] if d['code']=='CHK-03'],
                         ['/sections/debt_structure/a/content/sizing_metrics/dscr_underwritten'])
