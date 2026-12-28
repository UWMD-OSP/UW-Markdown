"""Shared host-agreement vectors: one answer per document for every host."""
import json
from pathlib import Path
import tempfile
import unittest

from uwmd import main


CASES = json.loads((Path(__file__).resolve().parents[2]
                    / "conformance/vectors/host-agreement.json").read_text(encoding="utf-8"))["cases"]


class HostAgreementTests(unittest.TestCase):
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
                    if "status" in case:
                        self.assertEqual(value["status"], case["status"])
                        continue
                    row = next(item for item in value["evidence"] if item["id"] == case["evidence"]["id"])
                    self.assertEqual({key: row.get(key) for key in case["evidence"]}, case["evidence"])


if __name__ == "__main__":
    unittest.main()
