// Node 18 does not provide global Web Crypto by default.
export async function digestHex(bytes: Uint8Array): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(bytes).digest('hex');
}
