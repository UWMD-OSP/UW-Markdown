// The connector's read-only operations, independent of any MCP SDK so
// they can be tested directly. Each takes a record's source text, never a path:
// the connector reads no files and opens no network connections.
//
// Everything is computed by @uwmd/verify, the reference implementation of the
// standard. The model calling these tools does no financial math; it reads the
// deterministic results (invariant 1).

import {
  BUILTIN_REMEDIATIONS,
  isDocumentFactsProfile,
  lookupDiagnostic,
  parseUWFile,
  assessRecord, parseExactRecord, canonicalRecordBytes, sha256BytesHex,
  verifyChain,
  verifyProvenance,
  verifyReplacementFundingBindings,
  type AssessmentOptions,
  type ParsedUWFile,
  type RecordAssessment,
} from '@uwmd/verify';

/** The largest record the connector reads, in UTF-8 bytes. */
export const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

/** A refusal the connector reports as a tool error (`isError: true`). */
export class ConnectorError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'ConnectorError';
  }
}

export type CompactIssue = RecordAssessment['diagnostics'][number];
export type ValidateResult = RecordAssessment;

export interface VerifyResult {
  assessment: RecordAssessment;
  integrity: { ok: boolean; chains_verified: number; signatures_present: number; issues: unknown[] };
  provenance: { ok: boolean; issues: unknown[] };
  replacement_funding: { state: string; reason?: string };
}

function admit(source: unknown): string {
  if (typeof source !== 'string' || source.length === 0) {
    throw new ConnectorError('UWMD-MCP-NO-SOURCE', 'Pass the record\'s full .uwx.md text as `source`.');
  }
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) {
    throw new ConnectorError('UWMD-MCP-TOO-LARGE', `The record is larger than ${MAX_SOURCE_BYTES} bytes.`);
  }
  return source;
}

function parse(source: string): ParsedUWFile {
  try {
    const parsed = parseUWFile(source);
    if (isDocumentFactsProfile(parsed.frontmatter.document_profile)) throw new ConnectorError('UWMD-MCP-DOCUMENT-PROFILE-UNSUPPORTED', 'Document-facts operations are supported by the standalone public library only.');
    return parsed;
  } catch (error) {
    const e = error as { code?: string; message?: string };
    throw new ConnectorError(e.code ?? 'UWMD-MCP-PARSE', e.message ?? 'The record could not be parsed.');
  }
}

/** Preserve source order and report admission failures in the assessment. */
export async function canonicalSource(source: unknown) {
  const record = parseExactRecord(admit(source));
  return {canonical:new TextDecoder().decode(canonicalRecordBytes(record)),base:`sha256:${await sha256BytesHex(record.bytes)}`};
}

export function assessSource(source: unknown, options?: AssessmentOptions): RecordAssessment {
  const text = admit(source);
  try { parse(text); }
  catch (error) {
    // A profile outside this connector remains a refusal. The assessor owns
    // syntax and unsupported-rule diagnostics for ordinary records.
    if (!(error instanceof ConnectorError) || error.code === 'UWMD-MCP-DOCUMENT-PROFILE-UNSUPPORTED') throw error;
  }
  return assessRecord(text, options);
}

/** Validation keeps the connector's explicit parse refusal contract. */
export function validateSource(source: unknown): ValidateResult {
  const text = admit(source);
  parse(text);
  return assessRecord(text);
}

/**
 * Verify a record the way `uwmd verify` does: validation, every stated
 * dictionary metric recomputed (RFC 0099 homes included), the hash chain and
 * provenance. Signatures are counted but not checked: the connector holds no
 * key store.
 */
export async function verifySource(source: unknown): Promise<VerifyResult> {
  const text = admit(source);
  const parsed = parse(text);
  const assessment = assessRecord(text);
  const funding = await verifyReplacementFundingBindings(parsed);
  const chain = await verifyChain(parsed);
  const provenance = verifyProvenance(parsed);
  const fundingReason = 'reason' in funding ? (funding.reason as string) : undefined;
  return {
    assessment,
    integrity: { ok: chain.ok, chains_verified: chain.chains_verified, signatures_present: chain.signatures_present, issues: chain.issues },
    provenance: { ok: provenance.ok, issues: provenance.issues ?? [] },
    replacement_funding: { state: funding.state, ...(fundingReason !== undefined ? { reason: fundingReason } : {}) },
  };
}

/** What a validation code means and how to fix it, from the standard's registry. */
export function explainCode(code: unknown, capability?: string): NonNullable<ReturnType<typeof lookupDiagnostic>> & {
  title?: string; description?: string; remediation?: string; spec_ref?: string;
} {
  if (typeof code !== 'string' || code.length === 0) {
    throw new ConnectorError('UWMD-MCP-NO-CODE', 'Pass a diagnostic code such as `CC-03`.');
  }
  const id = code.trim();
  const diagnostic = lookupDiagnostic(id, capability);
  if (!diagnostic) throw new ConnectorError('UWMD-MCP-UNKNOWN-CODE', `${code} is not registered for this capability.`);
  const entry = BUILTIN_REMEDIATIONS.find(r => r.code === id);
  return {
    ...diagnostic,
    ...(entry && {
      title: entry.title,
      description: entry.description,
      remediation: entry.remediation,
      ...(entry.spec_ref !== undefined ? { spec_ref: entry.spec_ref } : {}),
    }),
  };
}
