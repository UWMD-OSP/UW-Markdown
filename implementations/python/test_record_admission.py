import json
from pathlib import Path
import unittest

from test_reader import HEADER, block
from uwmd_envelope import validate, encode_csv, encode_xml
from uwmd_lite_subject import lite_subject
from uwmd_reader import parse
from uwmd_source import SourceError


def model():
    packet = json.loads((Path(__file__).resolve().parents[2] / "conformance/rfc-0089/cases.json").read_text(encoding="utf-8"))
    return next(case["expected_model"] for case in packet["source_cases"] if case["name"] == "named-default-single")


class RecordAdmissionTests(unittest.TestCase):
    def test_reserved_variants(self):
        for name in ("annotation", "content", "prose"):
            for section in ("property", "operating_statement", "x_probe"):
                with self.assertRaises(SourceError) as caught:
                    parse(HEADER + block(section, variant=name, superseded=True))
                self.assertEqual(caught.exception.code, "RESERVED_SELECTION_KEY")
            doc = model()
            validate(doc, False)
            peer = doc["extensions"]["x_probe"]["block"]
            doc["sections"]["x_probe"] = {name: peer}
            with self.assertRaises(ValueError):
                validate(doc, False)
            del doc["sections"]["x_probe"]
            peer["annotation"]["variant"] = name
            for encode in (encode_csv, encode_xml):
                with self.assertRaises(ValueError):
                    encode(doc)

    def test_optional_closed_scopes(self):
        for key, allowed in [("financing_scope", ("all_equity", "financed")),
                             ("distribution_scope", ("single_owner", "waterfall"))]:
            doc = model()
            for value in (*allowed, "other", None, False):
                raw = HEADER.replace(b"deal_id:", f"{key}: {json.dumps(value)}\ndeal_id:".encode())
                lite = raw.replace(b"deal_id:", b'uw_lite_version: "1.0"\ndeal_id:')
                doc["frontmatter"][key] = value
                if value in allowed:
                    self.assertEqual(parse(raw).frontmatter.value[key], value)
                    self.assertEqual(lite_subject(lite)["frontmatter"][key], value)
                    validate(doc, False)
                else:
                    for read, source in ((parse, raw), (lite_subject, lite)):
                        with self.assertRaises(SourceError) as caught:
                            read(source)
                        self.assertEqual(caught.exception.code, "INVALID_FRONTMATTER_SCOPE")
                    with self.assertRaises(ValueError):
                        validate(doc, False)
