// Refresh the three live Parkview conformance copies, preserving their
// deliberate carrier differences. Frozen arithmetic vectors are not copies.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('examples/Parkview-Apts-Glendale-AZ.uwx.md', root), 'utf8')
  .replace('currency_code: "USD"\n', '')
  .replace('\n> Synthetic example: every name, party and figure in this record is fictional.\n', '');
for (const [file, body] of [
  ['conformance/documents/fixtures/02-full-multifamily.uwx.md', source],
  ['conformance/institution-config/24-automatic-adjacent/record.uwx.md', source],
  ['conformance/documents/malformed/57-yaml-nested-under-scalar.uwx.md', source.replace('\nflags:\n', '\nflags: []\n')],
]) {
  const path = new URL(file, root);
  if (process.argv.includes('--check')) assert.equal(readFileSync(path, 'utf8'), body, file);
  else writeFileSync(path, body);
}
console.log(`Parkview conformance copies ${process.argv.includes('--check') ? 'checked' : 'refreshed'}.`);
