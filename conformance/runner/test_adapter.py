"""The adapter contract and the `assertions` comparison (runner README)."""
import contextlib
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import runner

STUB = '''import json, sys
command = sys.argv[1]
if command == "manifest":
    print(json.dumps({"id": "x", "version": "1", "tier": "verifier", "profiles": ["sensitivity"], "capabilities": ["parse"]}))
elif command == "evaluate-sensitivity":
    print(json.dumps({"ok": True, "grid": [[1, 2]]}))
else:
    sys.exit(2)
'''


def problems(op, actual, **check):
    """Problems for one check on the response {"x": actual}."""
    return runner.assertion_problems([{"path": "/x", "op": op, **check}], {"x": actual}, {}, None)


class AssertionTests(unittest.TestCase):
    """Each operation accepts its own statement and refuses a counter-example."""

    TABLE = [
        # op, operand, holds for, refused
        ("equals", {"a": [1, None]}, [{"a": [1.0, None]}], [{"a": [1]}, {"a": [1, None], "b": 2}, None]),
        ("equals", True, [True], [1, "true", False]),
        ("differs", {"a": 1}, [{"a": 2}], [{"a": 1}]),
        ("count", 2, [[1, 1]], [[1], "ab"]),
        ("distinct-count", 2, [["a", "b", "a"]], [["a", "a"], ["a", "b", "c"]]),
        ("empty", True, [[]], [[1], None, {}]),
        ("empty", False, [[1]], [[]]),
        ("includes", ["a"], [["b", "a"]], [["b"], [], None]),
        ("set-equals", ["a", "b"], [["b", "a", "b"]], [["a"], ["a", "b", "c"]]),
        ("members-equal", ["a", "b"], [["b", "a"]], [["b", "a", "b"], ["a"]]),
        ("subset-of", ["a"], [[], ["a"]], [["a", "z"]]),
        ("excludes", ["z"], [["a"], []], [["a", "z"]]),
        ("one-of", ["a", "b"], ["b"], ["c", None]),
        ("within", [1, 2], [1, 2, 1.5], [0.9, 2.1, True, None]),
        ("text-equals", "a\nb\n", ["a  \r\nb\n\n"], ["a\nc", None]),
        ("contains-text", "bc", ["abcd"], ["b c", None]),
        ("omits-text", "secret", [{"a": "ok"}], [{"a": ["a secret"]}]),
        ("no-item-contains", ".external.", [["a.b"], []], [["a.external.b"], None]),
        ("children-first", [{"from": "c", "to": "p"}], [["c", "p"]], [["p", "c"], ["p"], []]),
        ("sha256", "sha256:" + hashlib.sha256("é".encode()).hexdigest() + "\n", ["é"], ["e", None]),
    ]

    def test_every_operand_operation_holds_and_can_fail(self):
        for op, value, good, bad in self.TABLE:
            for actual in good:
                self.assertEqual(problems(op, actual, value=value), [], (op, actual))
            for actual in bad:
                self.assertTrue(problems(op, actual, value=value), (op, actual))

    def test_operations_without_an_operand(self):
        for op, good, bad in [("present", None, runner.MISSING), ("truthy", {"parts": []}, None), ("no-errors", [{"severity": "warning"}], [{"severity": "error"}]), ("distinct", ["a", "b"], ["a", "a"])]:
            self.assertEqual(problems(op, good), [], op)
            self.assertTrue(problems(op, bad) if bad is not runner.MISSING else runner.assertion_problems([{"path": "/y", "op": op}], {"x": 1}, {}, None), op)
        self.assertEqual(runner.assertion_problems([{"path": "/y", "op": "absent"}], {"x": 1}, {}, None), [])
        self.assertTrue(problems("absent", None))

    def test_the_operations_are_closed_and_all_are_tested(self):
        self.assertEqual(set(runner.ASSERTIONS) - {row[0] for row in self.TABLE}, {"present", "truthy", "no-errors", "distinct", "absent", "close"})
        for checks in ([], [{"path": "/x", "op": "looks-right", "value": 1}], [{"path": "/x", "op": "equals"}], [{"path": "/x", "op": "equals", "value": 1, "baseline": ""}], [{"path": "/x", "op": "equals", "value": 1, "note": "extra"}]):
            with self.assertRaises(runner.Failure):
                runner.assertion_problems(checks, {"x": 1}, {}, None)

    def test_a_missing_path_fails_every_operation_but_absent(self):
        for op, value, _, _ in self.TABLE:
            self.assertTrue(runner.assertion_problems([{"path": "/gone", "op": op, "value": value}], {}, {}, None), op)

    def test_close_compares_both_directions_at_the_stated_tolerance(self):
        want = {"mean": 600000.0, "p10": 1.0}
        self.assertEqual(problems("close", {"mean": 600000.0000001, "p10": 1.0}, value=want, tolerance=1e-9), [])
        for actual in ({"mean": 600001.0, "p10": 1.0}, {"mean": 600000.0}, {**want, "p90": 3.0}, {"mean": 600000.0, "p10": None}):
            self.assertTrue(problems("close", actual, value=want, tolerance=1e-9), actual)

    def test_operand_sources_pluck_and_only(self):
        actual = {"issues": [{"code": "A-1"}, {"code": "Z-9"}], "before": 1, "after": 1}
        baseline = {"codes": ["A-1"], "n": 3}
        checks = [{"path": "/issues", "pluck": "code", "op": "includes", "baseline": "/codes"},
                  {"path": "/issues", "pluck": "code", "only": ["A-"], "op": "members-equal", "baseline": "/codes"},
                  {"path": "/after", "op": "equals", "response": "/before"},
                  {"path": "/n", "op": "equals", "companion": "/n"}]
        self.assertEqual(runner.assertion_problems(checks, {**actual, "n": 5}, baseline, {"n": 5}), [])
        self.assertEqual(len(runner.assertion_problems(checks, {**actual, "after": 2, "n": 5}, {"codes": ["B"]}, {"n": 6})), 4)
        # An operand that is not there is a broken comparison, never a match.
        self.assertTrue(runner.assertion_problems([checks[3]], {}, {}, {}))

    def test_booleans_and_numbers_stay_apart_in_the_subset_comparison(self):
        self.assertTrue(runner.json_subset({"ok": True}, {"ok": 1}))
        self.assertTrue(runner.json_subset({"n": 0}, {"n": False}))
        self.assertEqual(runner.json_subset({"n": 1}, {"n": 1.0}), [])


class AdapterTests(unittest.TestCase):
    CASE = {"id": "sensitivity__s__c__evaluate-sensitivity", "target": "sensitivity", "format_version": "3.0",
            "command": "evaluate-sensitivity", "args": [], "fixture_dir": "",
            "expect": {"kind": "assertions", "checks": [{"path": "/grid", "op": "equals", "value": [[1, 2]]}]}}

    def drive(self, case, extra):
        with tempfile.TemporaryDirectory() as directory:
            stub = Path(directory) / "stub.py"
            stub.write_text(STUB, encoding="utf-8")
            command = f'"{Path(sys.executable).as_posix()}" "{stub.as_posix()}"'
            (Path(directory) / "c.case.json").write_text(json.dumps(case), encoding="utf-8")
            report = Path(directory) / "report.json"
            args = ["runner.py", "--cases", directory, "--impl", command, "--manifest-out", str(report)]
            args += [a.replace("{stub}", command) for a in extra]
            with patch("sys.argv", args), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                code = runner.main()
            return code, json.loads(report.read_text(encoding="utf-8"))

    def test_an_adapter_operation_runs_through_the_adapter(self):
        code, report = self.drive(self.CASE, ["--adapter", "{stub}"])
        self.assertEqual((code, report["results"][0]["outcome"]), (0, "passed"))
        self.assertTrue(report["adapter"])

    def test_a_wrong_answer_fails(self):
        case = json.loads(json.dumps(self.CASE))
        case["expect"]["checks"][0]["value"] = [[1, 3]]
        code, report = self.drive(case, ["--adapter", "{stub}"])
        self.assertEqual((code, report["results"][0]["outcome"]), (1, "failed"))

    def test_a_claimed_profile_without_an_adapter_fails_and_is_never_skipped(self):
        code, report = self.drive(self.CASE, [])
        self.assertEqual((code, report["results"][0]["outcome"]), (1, "failed"))
        self.assertIn("--adapter", report["results"][0]["problems"][0])

    def test_an_operation_the_adapter_does_not_answer_fails(self):
        code, report = self.drive({**self.CASE, "command": "evaluate-stochastic"}, ["--adapter", "{stub}"])
        self.assertEqual((code, report["results"][0]["outcome"]), (1, "failed"))

    def test_an_unclaimed_capability_is_still_a_skip(self):
        code, report = self.drive({**self.CASE, "requires_capabilities": ["calc-sensitivity"]}, ["--adapter", "{stub}"])
        self.assertEqual((code, report["results"][0]["outcome"], report["summary"]["passed"]), (0, "skipped", 0))

    def test_the_reference_adapter_loads_the_packages_it_is_pointed_at(self):
        # A published release is checked this way: its own packages must answer.
        root = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as empty:
            for modules, code in ((root / "node_modules", 0), (Path(empty), 1)):
                run = subprocess.run(["node", "conformance/runner/reference-adapter.mjs", "list-document-facts"], cwd=root,
                                     env={**os.environ, "UWMD_ADAPTER_MODULES": str(modules)}, capture_output=True, text=True, encoding="utf-8")
                self.assertEqual(run.returncode, code, run.stderr)
                self.assertEqual(bool(run.stdout), code == 0)

    def test_parallel_jobs_keep_the_case_order(self):
        with tempfile.TemporaryDirectory() as directory:
            for i in range(12):
                (Path(directory) / f"{i:02}.case.json").write_text(json.dumps({**self.CASE, "id": f"{i:02}"}), encoding="utf-8")
            report = Path(directory) / "report.json"
            args = ["runner.py", "--cases", directory, "--jobs", "4", "--manifest-out", str(report)]
            with patch("sys.argv", args), patch.object(runner, "read_manifest", return_value={"tier": "verifier", "profiles": ["sensitivity"]}), \
                    patch.object(runner, "run_case", side_effect=lambda impl, case, timeout, **_: (0.0, [] if int(case["id"]) % 2 else ["odd one out"])), \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(runner.main(), 1)
            rows = json.loads(report.read_text(encoding="utf-8"))["results"]
        self.assertEqual([r["id"] for r in rows], [f"{i:02}" for i in range(12)])
        self.assertEqual([r["ok"] for r in rows], [bool(i % 2) for i in range(12)])
