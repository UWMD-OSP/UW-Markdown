import json
import unittest
from pathlib import Path
import uwmd_envelope as envelope

ROOT = Path(__file__).resolve().parents[2] / 'conformance/vectors/patch'


class ExactRecordTest(unittest.TestCase):
    def test_shared_projection_and_replay(self):
        raw = (ROOT / 'before.uwx.md').read_bytes()
        request = json.loads((ROOT / 'request.json').read_text())
        self.assertEqual(envelope.sha(raw), request['base'])
        replay = raw
        for edit in reversed(json.loads((ROOT / 'manifest.json').read_text())):
            replay = replay[:edit['start']] + edit['replacement'].encode() + replay[edit['end']:]
        self.assertEqual(replay, (ROOT / 'after.uwx.md').read_bytes())
        for source in (raw, raw.replace(b'\n', b'\r\n')):
            wire, spans = envelope.exact_record(source)
            self.assertEqual(envelope.dump(wire).encode(), (ROOT / 'canonical.json').read_bytes())
            token = spans[request['ops'][0]['path']]
            self.assertEqual(token.extract(source), b'120000.00')
            updated = source[:token.start] + b'1260000.00' + source[token.end:]
            self.assertEqual(updated.count(b'120000.00'), 1)

    def test_refusals(self):
        raw = (ROOT / 'before.uwx.md').read_bytes()
        for before, after in json.loads((ROOT / 'refusals.json').read_text(encoding='utf-8')):
            with self.subTest(after=after):
                self.assertIn(before.encode(), raw)
                with self.assertRaises(ValueError):
                    envelope.exact_record(raw.replace(before.encode(), after.encode(), 1))

    def test_wire(self):
        model = envelope.project_source((ROOT / 'before.uwx.md').read_bytes())
        expected = (ROOT / 'canonical.json').read_bytes()
        self.assertEqual(envelope.preimage(model).encode(), expected)
        for encode, decode in [(envelope.encode_xml, envelope.decode_xml),
                               (envelope.encode_csv, envelope.decode_csv)]:
            self.assertEqual(envelope.preimage(decode(encode(model))).encode(), expected)
