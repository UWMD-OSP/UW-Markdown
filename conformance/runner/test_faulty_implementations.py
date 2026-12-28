"""The optional profiles' cases can fail (needs Node and a built workspace)."""
import contextlib
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import runner

# fault: (profile, cases the fault must break). A case is named without its owner.
FAULTS = {
    "reports-failures-as-verified": ("pro-forma", [
        "pro-forma__failed-moic__verify-pro-forma", "pro-forma__missing-target__verify-pro-forma"]),
    "accepts-any-portfolio": ("portfolio", [
        "portfolio-relationships__02-missing-provenance__validate-portfolio", "portfolio-relationships__06-wrong-layer__validate-portfolio"]),
    "ignores-failed-children": ("portfolio", ["composition__rollup-child-mutated__verify-rollup"]),
    "orders-parents-first": ("portfolio", ["composition__composite-nested__resolve-composite"]),
    "hides-failed-cells": ("sensitivity", ["sensitivity__02-error-cell__evaluate-sensitivity"]),
    "writes-the-sweep-back": ("sensitivity", ["sensitivity__03-document-unchanged__evaluate-sensitivity"]),
    "ignores-the-seed": ("stochastic", [
        "stochastic__01-uniform-determinism__evaluate-stochastic",
        "stochastic__02-different-seed-differs-differs-from-01-uniform-determinism__evaluate-stochastic"]),
    "drifts-between-runs": ("stochastic", ["stochastic__04-normal-is-not-bit-exact__evaluate-stochastic"]),
    "accepts-any-facts": ("document-facts", [
        "document-facts__negative-unit-count__validate-document-facts", "document-facts__foreign-source__validate-document-facts"]),
    "projects-into-any-target": ("document-facts", [
        "document-facts__clean-loan-quote-v1__project-other-currency", "document-facts__projection-noop-conflict-exact-variant__project-other-variant"]),
    "edits-the-target": ("document-facts", ["document-facts__clean-loan-quote-v1__project-document-facts"]),
    "reads-a-tampered-package": ("document-facts", [
        "document-facts__package-byte-semantic-roundtrip-and-tamper__read-tampered-source",
        "document-facts__package-byte-semantic-roundtrip-and-tamper__read-wrong-semantic-digest"]),
    "accepts-any-lite": ("representations", [
        "lite__malformed-03-duplicate-identity__read-lite", "lite__malformed-10-unclosed-frontmatter__read-lite"]),
    "divides-percents-in-binary": ("representations", [
        "lite__06-decimal-exact-percents-canonical__read-lite", "lite__06-decimal-exact-percents-digest__read-lite",
        "lite__equivalence-decimal-exactness-percent-vs-fraction__read-lite"]),
    "compiles-anything": ("representations", ["lite__compile-01-period-unsupported__compile-lite"]),
    "merges-what-it-has": ("representations", [
        "composition__unresolved-missing-part__resolve-composition", "composition__reject-count-mismatch__resolve-composition"]),
    "stamps-the-archive": ("representations", ["packages__invariant-deterministic-encoding__roundtrip-package"]),
    "leaks-source-evidence": ("representations", [
        "packages__invariant-context-omits-source-bytes__project-package-context",
        "standalone__package-context-boundary__project-package-context"]),
    "loads-any-module": ("module", [
        "modules__reject-08-nondeterministic-calc__load-module", "modules__reject-19-host-below-requirements__load-module"]),
    "lets-the-last-module-win": ("module", [
        "modules__registry-02-calculation-unrelated__load-registry-a-b", "modules__registry-15-unrelated-reader-refused__load-registry-r-a-b"]),
    "falls-back-in-silence": ("module", ["modules__asset-classes-02-fallback-degraded__resolve-asset-class"]),
    "calls-every-block-verified": ("integrity", [
        "signing__blocks-02-signed-tampered__verify-block-chain", "signing__blocks-05-signed-no-backend__verify-block-chain",
        "documents__malformed-04-broken-chain__verify-block-chain"]),
    "loads-unsigned-modules": ("integrity", ["signing__modules-04-unsigned__load-module-require"]),
    "reads-unknown-keys-as-forged": ("integrity", ["signing__modules-03-unknown-kid__verify-module-signature"]),
    "trusts-an-unchecked-signature": ("integrity", ["document-signatures__14-no-backend__verify-document-signature"]),
}
ALL = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(runner.CASES_DIR.glob("*.case.json"))]
CONVERTED = sorted({profile for profile, _ in FAULTS.values()})


def drive(directory: str, fault: str, profile: str) -> tuple[int, dict]:
    command = f"node conformance/runner/faulty-implementation.mjs {fault}"
    report = Path(directory) / "report.json"
    args = ["runner.py", "--cases", directory, "--profile", profile, "--impl", command, "--adapter", command,
            "--jobs", "2", "--timeout", "120", "--no-skip", "--manifest-out", str(report)]
    with patch("sys.argv", args), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        code = runner.main()
    return code, json.loads(report.read_text(encoding="utf-8"))


class FaultyImplementationTests(unittest.TestCase):
    def test_every_profile_with_portable_cases_has_a_fault(self):
        self.assertEqual({case["target"] for case in ALL if case["target"] in runner.VOCABULARY["profiles"]}, set(CONVERTED))
        self.assertEqual(set(CONVERTED), set(runner.VOCABULARY["profiles"]))

    def check_faults(self, wanted: str):
        for fault, (profile, names) in FAULTS.items():
            if profile != wanted:
                continue
            with self.subTest(fault=fault), tempfile.TemporaryDirectory() as directory:
                for name in names:
                    shutil.copy(runner.CASES_DIR / f"{profile}__{name}.case.json", directory)
                code, report = drive(directory, "none", profile)
                self.assertEqual((code, report["summary"]["passed"]), (0, len(names)), report["results"])
                code, report = drive(directory, fault, profile)
                self.assertEqual(code, 1)
                self.assertEqual({r["id"]: r["outcome"] for r in report["results"]}, {f"{profile}__{n}": "failed" for n in names})

    def test_an_implementation_that_answers_nothing_passes_no_profile_case(self):
        for case in ALL:
            if case["target"] not in CONVERTED:
                continue

            class Blank:
                returncode = case["expect"].get("exit_code", 0)
                stdout, stderr = "{}", ""

            with self.subTest(case=case["id"]), patch.object(runner, "execute", return_value=Blank()):
                self.assertTrue(runner.run_case(["blank"], case, 1, adapter=["blank"])[1])


# One test per profile (`-k faults_of_portfolio`), so slow ones can run side by side.
for _profile in CONVERTED:
    setattr(FaultyImplementationTests, f"test_the_faults_of_{_profile.replace('-', '_')}_are_caught",
            lambda self, profile=_profile: self.check_faults(profile))
