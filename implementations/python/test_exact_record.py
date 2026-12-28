import json
import re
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

    def test_xml_has_no_numeric_value_type(self):
        xsd = (ROOT.parents[2] / 'spec/schemas/uw-document-envelope.xsd').read_text(encoding='utf-8')
        self.assertEqual(re.findall(r'<xs:enumeration value="([^"]+)"/>', xsd),
                         ['object', 'array', 'string', 'boolean', 'null'])
        model = envelope.project_source((ROOT / 'before.uwx.md').read_bytes())
        xml = envelope.encode_xml(model)
        numeric, count = re.subn(r'<uw:value type="string">"(\d+)"</uw:value>',
                                 r'<uw:value type="number">\1</uw:value>', xml, count=1)
        self.assertEqual(count, 1)
        with self.assertRaisesRegex(ValueError, 'numeric wire value|indexed decimal'):
            envelope.decode_xml(numeric)

    def test_csv_descriptors_use_the_logical_record(self):
        source = ROOT.parents[1] / 'rfc-0089/fixtures/complete-current.uwx.md'
        clean = envelope.encode_csv(envelope.project_source(
            source.read_bytes().replace(b'variant=t12', b'variant=t12 v=1', 1)))
        t12 = '/sections/operating_statement/t12'
        v = f'"{t12}","annotation","/v","string","""1"""'
        variant = f'"{t12}","annotation","/variant","string","""t12"""'
        index = f'""{t12}/annotation/v""'

        def decode(*edits):
            files = dict(clean)
            manifest = json.loads(files['manifest.json'])
            for name, old, new in edits:
                self.assertEqual(files[name].count(old), 1)
                files[name] = files[name].replace(old, new)
                raw = files[name].encode()
                entry = next(item for item in manifest['files'] if item['path'] == name)
                entry.update(bytes=len(raw), sha256=envelope.sha(raw))
            files['manifest.json'] = json.dumps(manifest)
            return envelope.decode_csv(files)

        block = decode()['sections']['operating_statement']['t12']
        self.assertEqual(block['annotation']['v'], 1)
        self.assertNotIsInstance(block['annotation']['v'], str)
        self.assertEqual(block['annotation']['variant'], 't12')
        # The stale digest is kept, so each refusal must come before its comparison.
        string = '"string","""1"""'
        cases = [
            ('numeric v', [('block_values.csv', v, v.replace(string, '"number","1"'))]),
            ('null v', [('block_values.csv', v, v.replace(string, '"null","null"')),
                        ('document.csv', index + ',', '')]),
            ('numeric variant', [('block_values.csv', variant, variant.replace('"""t12"""', '"""1"""')),
                                 ('document.csv', index, f'{index},""{t12}/annotation/variant""')]),
        ]
        for name, edits in cases:
            with self.subTest(name), self.assertRaises(ValueError) as refused:
                decode(*edits)
            self.assertNotIn('semantic digest', str(refused.exception))
