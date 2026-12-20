import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { rolldown } from 'rolldown';
import { expect, it } from 'vitest';

const fixture = (name: string) => readFileSync(resolve(__dirname, '../../../conformance/document-signatures', name), 'utf8');

it('keeps core out of the signing dependency graph', () => {
  const manifest = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
  expect(manifest.dependencies).not.toHaveProperty('@uwmd/core');
});

it('verifies a signed fixture in a self-contained browser bundle', async () => {
  const bundle = await rolldown({
    input: '@uwmd/signing/browser',
    platform: 'browser',
    onLog(level, log, handler) {
      if (log.code === 'UNRESOLVED_IMPORT') throw new Error(log.message);
      handler(level, log);
    },
  });
  try {
    const { output } = await bundle.generate({ format: 'iife', name: 'signing' });
    expect(output).toHaveLength(1);
    const [chunk] = output;
    expect(chunk.imports).toEqual([]);
    expect(chunk.dynamicImports).toEqual([]);
    expect(chunk.code).not.toMatch(/['"]node:/);
    const api: typeof import('./browser.js') = runInNewContext(`${chunk.code}\nsigning`, {
      crypto: globalThis.crypto, TextEncoder, TextDecoder,
    });
    expect(api).not.toHaveProperty('loadKeyStoreFile');
    expect(api.createBlockSignatureVerifier).toBeTypeOf('function');
    expect(api.createReceiptSignatureVerifier).toBeTypeOf('function');
    const store = await api.parseKeyStore(fixture('keys/keystore.json'));
    const options = { signatureVerifier: api.createDocumentSignatureVerifier(store) };
    const source = fixture('01-valid/deal.uwx.md');
    const signature = JSON.parse(fixture('01-valid/signature.json'));
    expect(await api.verifyDocumentSignature(source, signature, options)).toMatchObject({ state: 'verified' });
    const tampered = source.replace('Synthetic', 'Xynthetic');
    expect(await api.verifyDocumentSignature(tampered, signature, options))
      .toMatchObject({ state: 'failed', reason: 'subject_mismatch' });
    expect(await api.verifyDocumentSignature(source, { ...signature, kid: 'unknown' }, options))
      .toMatchObject({ state: 'unverifiable', reason: 'unknown_kid' });
  } finally {
    await bundle.close();
  }
});
