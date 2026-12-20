import { readJSON } from './carrier-values.js';
import { assertJSONValue } from './json-admission.js';
import type { UWCodec } from './codec.js';
import {
  assertUWEnvelope,
  fromUWEnvelope,
  stampEnvelopeDigest,
  toUWEnvelope,
  verifyEnvelopeDigest,
  type ToEnvelopeOptions,
  type UWDocumentEnvelope,
} from './envelope.js';
import type { ParsedUWFile } from './types.js';

import { encodeRecord, decodeRecord } from './record-wire.js';
import { canonicalize } from './integrity-canonical.js';
export const UW_JSON_REPRESENTATION_VERSION = '3.0.0' as const;
export const UW_JSON_MEDIA_TYPE = 'application/vnd.uwmd.document+json' as const;

export class UWJsonError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`[${code}] ${message}`);
    this.name = 'UWJsonError';
    this.code = code;
  }
}

export type ToUWJsonOptions = ToEnvelopeOptions;

export function toUWJson(
  parsed: ParsedUWFile,
  options: ToUWJsonOptions = {},
): UWDocumentEnvelope {
  return toUWEnvelope(parsed, options);
}

export function stringifyUWEnvelope(envelope: UWDocumentEnvelope): string {
  assertJSONValue(envelope);
  assertUWEnvelope(envelope);
  return canonicalize(encodeRecord(envelope));
}

export function stringifyUWJson(
  parsed: ParsedUWFile,
  options: ToUWJsonOptions = {},
): string {
  return stringifyUWEnvelope(toUWJson(parsed, options));
}

export async function stringifyUWJsonWithDigest(
  parsed: ParsedUWFile,
  options: ToUWJsonOptions = {},
): Promise<string> {
  return stringifyUWEnvelope(await stampEnvelopeDigest(toUWJson(parsed, options)));
}

export function parseUWJson(text: string): UWDocumentEnvelope {
  let value: unknown;
  try {
    value = readJSON(text);
  } catch (error) {
    throw new UWJsonError('JSON_INVALID', `Not valid JSON: ${String(error)}`);
  }
  if ((value as Record<string,unknown>)?.envelope_version !== '3.0') assertUWEnvelope(value);
  value = decodeRecord(value as Record<string,unknown>);
  assertUWEnvelope(value);
  return value;
}

export async function parseUWJsonVerified(text: string): Promise<UWDocumentEnvelope> {
  const envelope = parseUWJson(text);
  const verification = await verifyEnvelopeDigest(envelope);
  if (!verification.actual) {
    throw new UWJsonError('JSON_DIGEST_MISSING', 'semantic_digest is required.');
  }
  if (!verification.valid) {
    throw new UWJsonError(
      'JSON_DIGEST_MISMATCH',
      `semantic_digest is ${verification.actual}; expected ${verification.expected}.`,
    );
  }
  return envelope;
}

export function fromUWJson(envelope: UWDocumentEnvelope): ParsedUWFile {
  return fromUWEnvelope(envelope);
}

export const UW_JSON_CODEC: UWCodec<string> = {
  descriptor: {
    id: 'uw-json',
    media_types: [UW_JSON_MEDIA_TYPE],
    file_extensions: ['.uw.json'],
    directions: ['read', 'write'],
    fidelity: 'model',
    representation_version: UW_JSON_REPRESENTATION_VERSION,
  },
  encode: async (envelope) => { assertUWEnvelope(envelope); return stringifyUWEnvelope(await stampEnvelopeDigest(envelope)); },
  decode: parseUWJsonVerified,
};
