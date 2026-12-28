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
        verdicts = json.loads((ROOT / 'vectors/verdicts/cases.json').read_text(encoding='utf8'))
        coverage = json.loads((ROOT / 'vectors/coverage/cases.json').read_text(encoding='utf8'))
        self.assertCountEqual(ids, [v['id'] for v in cases + verdicts + coverage])
        from uwmd_reader import parse
        from uwmd_assessment import assess_record
        for item in coverage:
            with self.subTest(case=item['id']):
                source = (ROOT / 'vectors/coverage/office.uwx.md').read_text(encoding='utf8')
                for old, new in item['replace']:
                    self.assertEqual(source.count(old), 1)
                    source = source.replace(old, new)
                result = assess_record(parse(source.encode()))
                self.assertEqual(result['valid'], not item.get('invalid'), result['diagnostics'])
                if 'invalid' in item:
                    self.assertIn(item['invalid'], [d['code'] for d in result['diagnostics']])
                if 'flag' in item:
                    self.assertIn(item['flag'], [f['code'] for f in result['flags']])
                for path in item.get('absent', []):
                    self.assertNotIn(path, [c['path'] for c in result['checks']])
                if 'metrics' in item:
                    from uwmd_metrics import verify_stated_metrics
                    evidence = verify_stated_metrics(parse(source.encode()))['evidence']
                    for path, pair in item['metrics'].items():
                        self.assertEqual([[c['state'], c['computed']] for c in evidence if c['path'] == path], [pair])
                if 'invalid' in item:
                    # Refused admission reports no check.
                    self.assertEqual(result['checks'], [])
                if item.get('direct'):
                    from uwmd_claims import claim_checks
                    from uwmd_assessment import diagnostic
                    result['checks'] = claim_checks(parse(source.encode()), [], diagnostic)
                if item.get('complete'):
                    self.assertCountEqual([c['path'] for c in result['checks']], item['checks'])
                for path, expected in item['checks'].items():
                    matches = [c for c in result['checks'] if c['path'] == path]
                    self.assertEqual(len(matches), 1, path)
                    check = matches[0]
                    self.assertEqual(check['state'], expected[0], check)
                    if len(expected) > 1 and expected[1] is not None:
                        self.assertEqual(check.get('computed'), expected[1], path)
                    if len(expected) > 2:
                        self.assertIn(expected[2], [d['code'] for d in check['diagnostics']], check)
        from uwmd import main
        from uwmd_assessment import _sorted_diagnostics
        for v in verdicts:
            with self.subTest(case=v['id']):
                self.assertEqual((v['schema'], v['operation']), ('uw-vector-1', 'assess_record'))
                data = v['inputs']
                self.assertRegex(data['fixture'], r'\Aconformance/vectors/verdicts/inputs/[a-z0-9-]+\.uwx\.md\Z')
                self.assertRegex(v['expected']['report'], r'\Aconformance/vectors/verdicts/reports/[a-z0-9-]+\.json\Z')
                report = json.loads((ROOT.parent / v['expected']['report']).read_text(encoding='utf8'))
                result, status = main(['assess', str(ROOT.parent / data['fixture']), json.dumps(data.get('options', {}))])
                self.assertEqual(status, 0)
                for key in ('valid', 'ready', 'arithmetic'):
                    self.assertEqual(result[key], report[key])
                issues = result['diagnostics'] + [d for c in result['checks'] for d in c['diagnostics']]
                self.assertEqual([d['code'] for d in issues], v['expected']['codes'])
                keys = ('path', 'code', 'params', 'action', 'period')
                self.assertEqual([{k: d[k] for k in keys if k in d} for d in issues], report['diagnostics'])
                if 'received' in data:
                    self.assertEqual(_sorted_diagnostics([data['received']]), [data['received']])
                if v['id'] == 'verdict-multi-period':
                    self.assertEqual(_sorted_diagnostics(issues[::-1] + issues), issues)
        for case in cases:
            with self.subTest(case=case['id']):
                self.assertEqual(case['expected'], run_vector(case))
                print('PASS', case['id'])
        wrong = dict(cases[0], expected={'value': '0.00'})
        self.assertNotEqual(wrong['expected'], run_vector(wrong))
