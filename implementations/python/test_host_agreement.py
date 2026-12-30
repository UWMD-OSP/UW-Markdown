"""Shared host-agreement vectors: one answer per document for every host."""
import json
from pathlib import Path
import tempfile
import unittest

from uwmd import main


CASES = json.loads((Path(__file__).resolve().parents[2]
                    / "conformance/vectors/host-agreement.json").read_text(encoding="utf-8"))["cases"]


class HostAgreementTests(unittest.TestCase):
    def assertStates(self, value, expected):
        """Each member the vector names is present and equal; extras are allowed."""
        if isinstance(expected, dict):
            self.assertIsInstance(value, dict)
            for key, item in expected.items():
                self.assertIn(key, value)
                self.assertStates(value[key], item)
        elif isinstance(expected, list):
            self.assertEqual(len(value), len(expected))
            for left, right in zip(value, expected):
                self.assertStates(left, right)
        else:
            self.assertEqual(value, expected)

    def test_shared_vectors(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "document.uwx.md"
            for case in CASES:
                with self.subTest(case=case["id"]):
                    path.write_bytes(case["document"].encode("utf-8"))
                    value, status = main([case["operation"], str(path)])
                    if "refusal" in case:
                        self.assertEqual(status, 1)
                        self.assertEqual(value["error"].get("code"), case["refusal"])
                        continue
                    if "frontmatter" in case:
                        self.assertEqual(value["frontmatter"], case["frontmatter"])
                        continue
                    if "report" in case:
                        self.assertStates(value, case["report"])
                        continue
                    if "findings" in case:
                        def place(item):
                            return [item["code"], item["severity"], item.get("section"), item.get("field")]
                        key = lambda row: json.dumps(row)
                        found = [place(item) for item in value["issues"] if item["code"] in case["about"]]
                        self.assertEqual(sorted(found, key=key), sorted(map(place, case["findings"]), key=key))
                        continue
                    if "check" in case:
                        found = [item for item in value["checks"]
                                 if (item["path"], item["check"]) == (case["check"]["path"], case["check"]["check"])]
                        self.assertStates(found, [case["check"]])
                        continue
                    if "status" in case:
                        self.assertEqual(value["status"], case["status"])
                        continue
                    row = next(item for item in value["evidence"] if item["id"] == case["evidence"]["id"])
                    self.assertEqual({key: row.get(key) for key in case["evidence"]}, case["evidence"])


if __name__ == "__main__":
    unittest.main()
