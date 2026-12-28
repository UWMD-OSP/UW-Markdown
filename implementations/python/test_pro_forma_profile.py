"""Bounded pro-forma profile: outcomes worked by hand from RFC 0092/0128.

Each case reads only the input document of the conformance corpus. Figures
(120/100 = 1.2; 6,000,000/8,000,000 = 0.75; 1,900/2,000 = 0.95; the dated
S1-A stream: 265,000.00 net, 1,305,000/1,040,000 = 1.2548, XNPV at 8%
18,543.65, XIRR 0.087098) were worked outside this implementation.
"""
from pathlib import Path
import tempfile
import unittest

from uwmd_pro_forma_verify import pro_forma_report

CASES = Path(__file__).resolve().parents[2] / "conformance" / "pro-forma"


def run(name):
    return pro_forma_report(CASES / name / "deal.uwx.md")


class Completed(unittest.TestCase):
    def outcome(self, name, profile_exit, verified=0, failed=0, unverifiable=0, inputs=0):
        report, code = run(name)
        self.assertEqual(report["status"], "completed", name)
        self.assertEqual((report["profile"], report["level"]), ("pro-forma", "L1"))
        coverage = report["coverage"]
        self.assertEqual(coverage["by_verdict"],
                         dict(verified=verified, failed=failed, unverifiable=unverifiable), name)
        self.assertEqual(coverage["total"], verified + failed + unverifiable, name)
        self.assertEqual(coverage["total"], len(report["assertions"]), name)
        self.assertEqual(sum(f["total"] for f in coverage["by_row_family"].values()), coverage["total"])
        self.assertEqual(report["input_count"], inputs, name)
        self.assertEqual(len(report["inputs"]), inputs, name)
        # A base validation error also sets the exit (U9 option A).
        base_error = any(issue.get("severity") == "error" for issue in report["validation"])
        self.assertEqual(report["exit_code"], 1 if profile_exit or base_error else 0, name)
        self.assertEqual(code, report["exit_code"])
        return report

    def test_empty_claim_has_zero_assurance_and_exits_zero(self):
        report = self.outcome("empty", 0)
        self.assertEqual(report["coverage"]["by_row_family"], {})
        self.assertEqual(report["selection"]["claim"]["section_id"], "dcf")
        self.assertEqual(report["selection"]["claim"]["target_pointer"], "/pro_forma")

    def test_moic_verified_and_failed(self):
        report = self.outcome("verified-moic", 0, verified=1)
        self.assertEqual(report["relationships"][0]["computed"], 1.2)
        self.assertEqual(report["assertions"][0]["stated"], 1.2)
        self.assertEqual(report["assertions"][0]["row_family"], "unclassified")
        report = self.outcome("failed-moic", 1, failed=1)
        self.assertEqual(report["relationships"][0]["computed"], 1.2)
        self.assertEqual(report["assertions"][0]["stated"], 9)

    def test_row_classification(self):
        report = self.outcome("unbound-row", 1, unverifiable=1)
        self.assertEqual(report["assertions"][0]["reasons"], ["relationship_not_claimed"])
        report = self.outcome("separate-input", 0, inputs=1)
        self.assertEqual(report["inputs"][0]["reason"], "assumption")
        self.outcome("bound-input-protected", 0, verified=1)
        self.outcome("return-home-protected", 1, unverifiable=1)
        self.outcome("dictionary-home-protected", 1, unverifiable=1)
        self.outcome("dictionary-class-applicability", 0, inputs=1)

    def test_unresolved_declared_inputs_stay_inputs(self):
        report = self.outcome("d1-x81-input-declared-missing", 0, inputs=1)
        self.assertIsNone(report["inputs"][0]["target"])
        self.outcome("d1-x118-frontmatter-variant", 0, inputs=1)

    def test_failure_wins_over_an_unverifiable_peer(self):
        report = self.outcome("failed-with-missing-peer", 1, failed=1)
        self.assertEqual([r["state"] for r in report["relationships"]], ["failed", "unverifiable"])

    def test_families(self):
        report = self.outcome("family-conflict", 1, unverifiable=1)
        self.assertIn("ambiguous_family", report["assertions"][0]["reasons"])
        self.assertEqual(list(report["coverage"]["by_row_family"]), ["unclassified"])
        report = self.outcome("unknown-family", 0, verified=1)
        self.assertEqual(report["coverage"]["by_row_family"],
                         {"unclassified": dict(total=1, verified=1, failed=0, unverifiable=0)})

    def test_relationship_equality_and_collisions(self):
        report = self.outcome("identical-relationships", 0, verified=1)
        self.assertEqual(len(report["relationships"]), 1)
        self.assertEqual(len(report["relationships"][0]["origins"]), 2)
        report = self.outcome("semantic-collision", 1, unverifiable=1)
        self.assertEqual(len(report["relationships"]), 2)
        self.outcome("unknown-member", 1, unverifiable=1)
        report = self.outcome("invalid-duplicate", 1, unverifiable=1)
        self.assertEqual(len(report["relationships"]), 2)

    def test_identities_outside_the_vocabulary(self):
        report = self.outcome("unregistered-land-token", 1, unverifiable=1)
        self.assertEqual(report["relationships"][0]["reason"], "identity_not_defined")
        report = self.outcome("rfc0128-t13-x34-ledger-token-as-rel", 1, unverifiable=1)
        self.assertEqual(report["relationships"][0]["reason"], "identity_not_defined")

    def test_missing_target_stays_visible(self):
        report = self.outcome("missing-target", 1, unverifiable=1)
        self.assertIsNone(report["assertions"][0]["target"])
        self.assertIsNone(report["assertions"][0]["stated"])

    def test_claim_findings_complete_with_exit_one(self):
        for name, unverifiable in (("unknown-registry", 1), ("rfc0128-t5-x17-unknown-registry-empty", 0),
                                   ("rfc0128-t3-x12-unknown-claim-member", 0),
                                   ("rfc0128-t3-x16-bad-convention-global", 0)):
            report = self.outcome(name, 1, unverifiable=unverifiable)
            self.assertEqual([f["severity"] for f in report["profile_claim_findings"]], ["error"], name)
        # The codes are the ones spec/diagnostics/registry.json registers for this profile.
        for name, code in (("unknown-registry", "unsupported_registry"),
                           ("rfc0128-t3-x12-unknown-claim-member", "invalid_claim_member"),
                           ("rfc0128-t3-x16-bad-convention-global", "invalid_convention"),
                           ("outside-universe-M15", "out_of_universe_binding")):
            self.assertEqual(run(name)[0]["profile_claim_findings"][0]["code"], code, name)

    def test_dated_stream_identities(self):
        report = self.outcome("rfc0128-t1-s1-a", 0, verified=4, inputs=1)
        computed = {r["identity"]: r["computed"] for r in report["relationships"]}
        self.assertEqual(computed, dict(total_net=265000.0, moic=1.2548, xirr=0.087098, xnpv=18543.65))
        self.assertEqual(report["inputs"][0]["reason"], "assumption")
        self.assertEqual(report["inputs"][0]["row_family"], "npv")

    def test_currency_must_be_declared_on_both_sides(self):
        for name in ("rfc0128-t1-x31-currency-missing", "rfc0128-t1-x32-currency-rel-only"):
            self.outcome(name, 1, unverifiable=1)

    def test_per_loan_ltv(self):
        report = self.outcome("rfc0128-t11-x160-roles-ltv-purchase-price", 0, verified=1, inputs=1)
        self.assertEqual(report["relationships"][0]["computed"], 0.75)
        for name in ("d1-s4-b-basis-absent", "d1-s4-b-basis-unknown", "d1-s4-b-pp-zero",
                     "d1-s4-b-tpc-missing-others-present", "d1-s4-b-uw-missing-pp-present"):
            report = self.outcome(name, 1, unverifiable=1, inputs=3)
            self.assertIsNone(report["relationships"][0]["computed"], name)
        report = self.outcome("rfc0128-t4-x64-ltv-convention-contradiction", 1, unverifiable=1, inputs=1)
        self.assertIsNone(report["relationships"][0]["computed"])
        for name in ("rfc0128-t11-x166-roles-loan-selector", "rfc0128-t11-x66-ltv-loan-selector"):
            self.outcome(name, 1, unverifiable=1, inputs=1)

    def test_stack_value_has_no_price_fallback(self):
        self.outcome("d1-x51-ltv-through-pp-only", 1, unverifiable=1, inputs=2)

    def test_lease_up_occupancy(self):
        report = self.outcome("d2-x133-occupancy-final-row-unclaimed-summary", 0, verified=1, inputs=1)
        self.assertEqual(report["relationships"][0]["computed"], 0.95)
        report = self.outcome("d2-x134-occupancy-final-row-wrong-summary", 1, verified=1, failed=1, inputs=1)
        self.assertEqual({r["identity"]: r["state"] for r in report["relationships"]},
                         dict(final_occupancy_rate="verified", final_occupied_sf="failed"))
        # The summary numerator is a claimed prerequisite only when it is used.
        self.outcome("rfc0128-t9-x135-occupancy-summary-fallback-unclaimed", 1, unverifiable=2, inputs=1)

    def test_declared_ledger_membership(self):
        def gaps(name, profile_exit, required, findings=0, exclusions=0):
            report = self.outcome(name, profile_exit)
            self.assertEqual([g["required"] for g in report["gaps"]], required, name)
            self.assertEqual(len(report["profile_claim_findings"]), findings, name)
            self.assertEqual(len(report["exclusions"]), exclusions, name)
        gaps("ledger-member", 0, [])
        gaps("ledger-identical-bindings", 0, [])
        gaps("required-ledger-gap", 1, [True])
        gaps("ledger-role-conflict-M07", 1, [True])
        gaps("rfc0128-t6-m07", 1, [True])
        gaps("outside-universe-M15", 1, [], findings=1)
        gaps("rfc0128-t6-m15", 1, [], findings=1)
        gaps("required-exclusion", 1, [True], exclusions=1)
        gaps("rfc0128-t6-x75-ledger-wrong-role", 1, [True])
        gaps("rfc0128-t6-x79-ledger-optional-other-role", 0, [False])
        gaps("rfc0128-t6-x79b-ledger-required-plus-other-role", 0, [False])
        gaps("rfc0128-t7-m09", 0, [False], exclusions=1)
        gaps("rfc0128-t8-m08", 1, [True], exclusions=1)


class Refused(unittest.TestCase):
    def test_absent_claim_and_unreadable_file_refuse(self):
        text = (CASES / "empty" / "deal.uwx.md").read_text(encoding="utf-8")
        start = text.index('"pro_forma"')
        self.assertIn('{"pro_forma"', text.replace(" ", "").replace("\n", ""))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "deal.uwx.md"
            path.write_text(text[:start] + '"other"' + text[start + len('"pro_forma"'):], encoding="utf-8")
            report, code = pro_forma_report(path)
            self.assertEqual((report["status"], code), ("refused", 1))
            self.assertEqual((report["error"]["category"], report["error"]["code"]), ("calc", "CALC-PRO-FORMA"))
            report, code = pro_forma_report(Path(directory) / "absent.uwx.md")
            self.assertEqual((report["status"], code, report["error"]["code"]), ("refused", 1, "CALC-PRO-FORMA"))


if __name__ == "__main__":
    unittest.main()


class MalformedCarriers(unittest.TestCase):
    def test_container_claim_carriers_are_refused(self):
        import json
        from uwmd_reader import parse
        from uwmd_pro_forma_verify import assess_pro_forma
        base=dict(profile='pro-forma',level='L1',convention_registry='uwmd.pro-forma.l1.1',rows=[],relationships=[])
        for key in ('profile','level','convention_registry'):
            for value in ([], {}):
                with self.subTest(key=key,value=value):
                    source='---\nuw_version: "3.0"\nasset_class: multifamily\n---\n```json uw:section=dcf\n'+json.dumps({'pro_forma':{**base,key:value}})+'\n```\n'
                    report,code=assess_pro_forma(parse(source.encode(),filename='synthetic.uwx.md'))
                    self.assertEqual(code,1)
                    self.assertEqual(report['status'],'refused')

    def test_container_families_follow_existing_nontext_classification(self):
        import json
        from uwmd_reader import parse
        from uwmd_pro_forma_verify import assess_pro_forma
        def answer(family):
            claim=dict(profile='pro-forma',level='L1',convention_registry='uwmd.pro-forma.l1.1',
                       rows=[dict(address=dict(section='dcf',variant=None,pointer='/result'),family=family)],relationships=[])
            source='---\nuw_version: "3.0"\nasset_class: multifamily\n---\n```json uw:section=dcf\n'+json.dumps(dict(result=1,pro_forma=claim))+'\n```\n'
            return assess_pro_forma(parse(source.encode(),filename='synthetic.uwx.md'))
        expected,expected_code=answer(None)
        self.assertEqual(expected['status'],'completed')
        self.assertEqual(expected['assertions'][0]['row_family'],'unclassified')
        for family in ([], {}):
            with self.subTest(family=family):
                report,code=answer(family)
                self.assertEqual((report,code),(expected,expected_code))
