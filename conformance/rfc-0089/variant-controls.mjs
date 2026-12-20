// RFC 0136. Keep the original carrier subject intact and independently pin its lawful twin.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import * as api from '../../packages/uwmd-verify/dist/index.js';

const sha = text => `sha256:${createHash('sha256').update(text).digest('hex')}`;
export const schemaError = { code: 'ENVELOPE_INVALID_SCHEMA' };
export const xmlError = { code: 'XML_INVALID', message: /ENVELOPE_INVALID_SCHEMA/ };
export const csvError = { code: 'CSV_INVALID', message: /ENVELOPE_INVALID_SCHEMA/ };

export function lawfulTwin(item) {
  assert.equal(item.name, 'all-values-and-collections');
  assert.equal(sha(item.expected_preimage), item.expected_digest);
  const model = structuredClone(item.expected_model);
  const rows = model.extensions.x_labels.blocks;
  let preimage = item.expected_preimage;
  for (const [index, name] of [[3, 'annotation'], [4, 'content']]) {
    const row = rows[index];
    assert.equal(row.variant, name);
    assert.equal(row.block.annotation.variant, name);
    row.block.annotation.variant = row.variant = `${name}_`;
    preimage = preimage.replaceAll(`"variant":"${name}"`, `"variant":"${name}_"`);
  }
  assert.equal(api.canonicalizeUWEnvelope(item.expected_model), item.expected_preimage);
  assert.equal(api.canonicalizeUWEnvelope(model), preimage);
  assert.equal(sha(preimage), 'sha256:d6913ddcf84a4c0024da001a5e2907253570040911974904eae2fcf2d9339c16');
  return { name: `${item.name}-lawful`, expected_model: model,
    expected_preimage: preimage, expected_digest: sha(preimage) };
}

// Construct invalid wire payloads without relying on an encoder accepting a reserved name.
// Keep CSV byte counts and hashes valid so admission reaches the Envelope schema.
export async function reservedPayloads(item, twin) {
  const restore = text => text.replaceAll('"annotation_"', '"annotation"')
    .replaceAll('"content_"', '"content"').replaceAll(twin.expected_digest, item.expected_digest);
  const json = JSON.stringify({...item.expected_model, semantic_digest:item.expected_digest});
  const xml = restore(await api.stringifyUWXml(twin.expected_model));
  const {files} = await api.encodeUWCSVBundle(twin.expected_model);
  const manifest = JSON.parse(restore(files['manifest.json']));
  for (const entry of manifest.files) {
    const text = restore(files[entry.path]);
    files[entry.path] = text;
    entry.bytes = Buffer.byteLength(text);
    entry.sha256 = sha(text);
  }
  files['manifest.json'] = JSON.stringify(manifest);
  const archive = level => zipSync(Object.fromEntries(Object.entries(files)
    .map(([name,text]) => [name, Buffer.from(text)])), {level});
  return { json, xml, files, store: archive(0), deflate: archive(6) };
}
