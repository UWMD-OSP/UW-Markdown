import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assessRecord, parseUWFile, validateUWFile, verifyCapitalStackDocument, verifyReplacementFundingBindings,
  verifyReserveAccounts, verifyReserveDrawBindings, verifyStatedMetrics,
} from './index.js';
import type { ValidationMessage } from './index.js';

type Finding = Pick<ValidationMessage, 'code' | 'severity' | 'section' | 'field'>;

interface AgreementCase {
  id: string;
  operation: 'parse' | 'validate' | 'assess' |'verify-metrics' | 'verify-reserve-accounts' | 'verify-reserve-draws' | 'verify-capital-stack';
  document: string;
  refusal?: string;
  frontmatter?: Record<string, unknown>;
  /** Members the report must state; it may state more (Protocol §II.6a.3). */
  report?: Record<string, unknown>;
  /** Every finding whose code is in `about`; an absent member must be absent. */
  about?: string[];
  findings?: Finding[];
  status?: string;
  evidence?: { id: string } & Record<string, unknown>;
  /** The one assessed comparison with this path and check (Protocol §III.6). */
  check?: { check: string; path: string } & Record<string, unknown>;
}

const { cases } = JSON.parse(
  readFileSync(resolve(__dirname, '../../../conformance/vectors/host-agreement.json'), 'utf8'),
) as { cases: AgreementCase[] };

async function answer(item: AgreementCase): Promise<unknown> {
  if (item.operation === 'assess') return assessRecord(item.document, {});
  const parsed = parseUWFile(item.document);
  if (item.operation === 'validate') {
    return { ...validateUWFile(parsed.raw), replacement_funding_verification: await verifyReplacementFundingBindings(parsed) };
  }
  if (item.operation === 'verify-metrics') return verifyStatedMetrics(parsed);
  if (item.operation === 'verify-reserve-accounts') return verifyReserveAccounts(parsed);
  if (item.operation === 'verify-reserve-draws') return verifyReserveDrawBindings(parsed, undefined);
  if (item.operation === 'verify-capital-stack') return verifyCapitalStackDocument(parsed, {});
  return parsed;
}

describe('shared host-agreement vectors', () => {
  it.each(cases.map((item) => [item.id, item] as const))('%s', async (_id, item) => {
    if (item.refusal) {
      await expect(answer(item)).rejects.toMatchObject({ code: item.refusal });
      return;
    }
    if (item.frontmatter) {
      expect((await answer(item) as { frontmatter: unknown }).frontmatter).toEqual(item.frontmatter);
      return;
    }
    if (item.report) {
      expect(await answer(item)).toMatchObject(item.report);
      return;
    }
    if (item.findings) {
      const result = await answer(item) as { issues: ValidationMessage[] };
      const place = ({ code, severity, section, field }: Finding) => JSON.stringify([code, severity, section ?? null, field ?? null]);
      expect(result.issues.filter((issue) => item.about!.includes(issue.code)).map(place).sort()).toEqual(item.findings.map(place).sort());
      return;
    }
    if (item.check) {
      const { checks } = await answer(item) as { checks: { check: string; path: string }[] };
      const found = checks.filter((row) => row.path === item.check!.path && row.check === item.check!.check);
      expect(found).toMatchObject([item.check]);
      return;
    }
    const report = await answer(item) as { status?: string; evidence: ({ id: string } & Record<string, unknown>)[] };
    if (item.status) {
      expect(report.status).toBe(item.status);
      return;
    }
    expect(report.evidence.find((row) => row.id === item.evidence!.id)).toMatchObject(item.evidence!);
  });
});
