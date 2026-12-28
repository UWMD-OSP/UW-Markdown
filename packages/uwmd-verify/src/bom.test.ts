import { describe, expect, it } from 'vitest';
import { assessRecord } from './assessment.js';
import { resolveDocumentSigningSubject } from './document-signatures.js';
import { canonicalRecordBytes, parseExactRecord } from './exact-record.js';
import { quickMetricDecimals, verifyStatedMetrics } from './metric-verification.js';
import { parseUWFile } from './parser.js';

// Synthetic source: the exact ratio is stated without rounding.
const source = '---\nuw_version: "3.0"\ndeal_id: synthetic\ndeal_name: Synthetic\nasset_class: multifamily\nquick_metrics:\n  cap_rate: 0.0800\n---\n'
  + '```json uw:section=property\n{"_meta":{"section":"property","quality":{"confidence":"high","human_review_required":false},"provenance":{"source":"manual","actor":"synthetic","timestamp":"2026-01-01T00:00:00Z"},"lifecycle":{"revision":1,"superseded":false}},"total_units":10}\n```\n'
  + 'Narrative é.\n```json uw:section=noi_model\n{"_meta":{"section":"noi_model","quality":{"confidence":"high","human_review_required":false},"provenance":{"source":"manual","actor":"synthetic","timestamp":"2026-01-01T00:00:00Z"},"lifecycle":{"revision":1,"superseded":false}},"net_operating_income":800}\n```\n'
  + '```json uw:section=valuation\n{"_meta":{"section":"valuation","quality":{"confidence":"high","human_review_required":false},"provenance":{"source":"manual","actor":"synthetic","timestamp":"2026-01-01T00:00:00Z"},"lifecycle":{"revision":1,"superseded":false}},"purchase_price":10000}\n```\n';

describe.each(['\n', '\r\n'])('leading BOM with %j endings', eol => {
  const plain = source.replaceAll('\n', eol);
  const marked = `\uFEFF${plain}`;
  it('keeps frontmatter precision and the metric verdict', () => {
    expect(quickMetricDecimals(marked, 'cap_rate', 0.08)).toBe(4);
    const baseline = verifyStatedMetrics(parseUWFile(plain));
    expect(baseline.evidence).toContainEqual(expect.objectContaining({ id: 'cap_rate', state: 'verified', stated_decimals: 4 }));
    expect(verifyStatedMetrics(parseUWFile(marked))).toEqual(baseline);
  });
  it('keeps the assessment verdict', () => {
    const baseline = assessRecord(plain);
    expect(baseline.valid).toBe(true);
    expect(baseline.checks).toContainEqual(expect.objectContaining({ check: 'cap_rate', state: 'verified' }));
    expect(assessRecord(marked)).toEqual(baseline);
  });
  it('maps exact tokens to original UTF-8 bytes without moving the model', () => {
    const baseline = parseExactRecord(plain);
    for (const input of [marked, new TextEncoder().encode(marked)]) {
      const record = parseExactRecord(input);
      expect(record.bytes).toEqual(new TextEncoder().encode(marked));
      expect(canonicalRecordBytes(record)).toEqual(canonicalRecordBytes(baseline));
      for (const [path, span] of Object.entries(baseline.spans)) {
        const shifted = record.spans[path]!;
        expect(shifted).toEqual({ start: span.start + 3, end: span.end + 3 });
        expect(record.bytes.slice(shifted.start, shifted.end)).toEqual(baseline.bytes.slice(span.start, span.end));
      }
    }
  });
  it('keeps the signing subject digest', async () => {
    const baseline = await resolveDocumentSigningSubject(plain);
    expect(baseline.digest).toBe('sha256:8d9cbb38e2d93261ec754180e1ee98c5be1763f1b53f6c119bc6ab42fb5e9fbe');
    expect(await resolveDocumentSigningSubject(marked)).toEqual(baseline);
  });
});
