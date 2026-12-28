import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseUWFile, verifyCapitalStackDocument, verifyReserveAccounts, verifyReserveDrawBindings, verifyStatedMetrics } from './index.js';

interface AgreementCase {
  id: string;
  operation: 'parse' | 'verify-metrics' | 'verify-reserve-accounts' | 'verify-reserve-draws' | 'verify-capital-stack';
  document: string;
  refusal?: string;
  status?: string;
  evidence?: { id: string } & Record<string, unknown>;
}

const { cases } = JSON.parse(
  readFileSync(resolve(__dirname, '../../../conformance/vectors/host-agreement.json'), 'utf8'),
) as { cases: AgreementCase[] };

async function answer(item: AgreementCase): Promise<unknown> {
  const parsed = parseUWFile(item.document);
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
    const report = await answer(item) as { status?: string; evidence: ({ id: string } & Record<string, unknown>)[] };
    if (item.status) {
      expect(report.status).toBe(item.status);
      return;
    }
    expect(report.evidence.find((row) => row.id === item.evidence!.id)).toMatchObject(item.evidence!);
  });
});
