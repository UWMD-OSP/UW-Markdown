import { SigningError } from './errors.js';
import type { KeyStore } from './keys.js';
import { parseKeyStore } from './keystore.js';

export * from './keystore.js';

/** Read a key-store document from disk (Node only). */
export async function loadKeyStoreFile(path: string): Promise<KeyStore> {
  const { readFileSync } = await import('node:fs');
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new SigningError('SIG_BAD_KEYSTORE', `Could not read key store '${path}': ${(error as Error).message}`);
  }
  return parseKeyStore(text);
}
