import { ExactDecimal } from './calc/exact.js';
import { CalcError } from './calc/errors.js';
import { numericSource } from './parser.js';
import {cloneWithDecimals} from './record-wire.js';
// RFC 0064 / Protocol §VIII.11: read-only balance identity verification.
import type { ParsedUWFile } from './types.js';
import type { ReserveAccountsVerification, ReservePeriodEvidence } from './protocol.js';
import { checkReserveAccountsStructure } from './reserve-accounts-structure.js';
import { quantizeAtDecimals } from './cash-flow-series.js';
import { computeEnvelopeDigest, toUWEnvelope } from './envelope.js';

export async function verifyReserveAccounts(
  parsed: ParsedUWFile,
): Promise<ReserveAccountsVerification> {
  const snapshot = cloneWithDecimals(parsed); // Snapshot before the first await.
  const structure = checkReserveAccountsStructure(snapshot);
  const base = { source_digest: null, evidence: [], issues: [] };
  if (!structure.present) return { ...base, state: 'not_checked', reason: 'not_applicable' };
  if (structure.issues.length)
    return {
      ...base,
      state: 'unverifiable',
      reason: 'invalid_structure',
      issues: structure.issues,
    };
  let source_digest: string | null;
  try {
    source_digest = await computeEnvelopeDigest(toUWEnvelope(snapshot));
  } catch {
    source_digest = null;
  }
  const evidence: ReservePeriodEvidence[] = [];
  const issues: ReserveAccountsVerification['issues'] = [];
  let nonfiniteArithmetic = false;
  for (const { variant, payload } of structure.sections) {
    for (const [ai, account] of payload.accounts.entries()) {
      let previousEndingBlocked = false;
      for (const [pi, period] of account.periods.entries()) {
        const field = `accounts[${ai}].periods[${pi}]`;
        const issue = (code: string, suffix: string, message: string) =>
          issues.push({
            code,
            severity: 'error',
            section: 'reserve_accounts',
            field: field + suffix,
            message: `${code}: ${message} (${account.account_id}/${period.period_id})`,
            context: {
              variant,
              account_id: account.account_id,
              period_id: period.period_id,
              source: period.source,
            },
          });
        // Native spelling can establish a limit refusal, never a digest.
        const limited = (parent: object, key: string, value: number, suffix: string) => {
          if (source_digest !== null) return false;
          const token = numericSource(parent,key,value) ?? String(value);
          try { ExactDecimal.parse(token); } catch (error) {
            if (error instanceof CalcError && error.proto.code === 'NUM-03') {
              issue('NUM-03', suffix, `Outside decimal-core-1 limits: ${token}`);
              return true;
            }
          }
          return false;
        };
        const openingBlocked = limited(period,'opening_balance',period.opening_balance,'.opening_balance');
        const endingBlocked = limited(period,'ending_balance',period.ending_balance,'.ending_balance');
        let blocked = openingBlocked || endingBlocked;
        for (const [mi,m] of period.movements.entries()) {
          if (limited(m,'amount',m.amount,`.movements[${mi}].amount`)) blocked = true;
        }
        const continuity = !openingBlocked && !previousEndingBlocked;
        previousEndingBlocked = endingBlocked;
        if (!blocked) {
          // Ordered binary64 arithmetic; never round intermediate balances or net gross costs.
          let ending = period.opening_balance;
          for (const m of period.movements)
            ending += m.kind === 'contribution' ? m.amount : -m.amount;
          const item: ReservePeriodEvidence = {
            variant,
            account_id: account.account_id,
            period_id: period.period_id,
            field,
            currency_code: account.currency_code,
            source: period.source,
            opening_balance: period.opening_balance,
            stated_ending_balance: period.ending_balance,
            computed_ending_balance: ending,
            movements: structuredClone(period.movements),
          };
          if (!Number.isFinite(ending)) {
            nonfiniteArithmetic = true;
            issue('RSV-08', '', 'Balance arithmetic is nonfinite');
            // Omit this nonfinite balance, but retain later finite evidence and findings.
          } else {
            evidence.push(item);
            if (quantizeAtDecimals(ending, 2) !== quantizeAtDecimals(period.ending_balance, 2))
              issue(
                'RSV-06',
                '.ending_balance',
                'Stated ending balance disagrees with opening plus stated movements at the currency quantum',
              );
          }
        }
        if (
          continuity && period.previous_period_id !== undefined &&
          quantizeAtDecimals(period.opening_balance, 2) !==
            quantizeAtDecimals(account.periods[pi - 1]!.ending_balance, 2)
        )
          issue(
            'RSV-07',
            '.opening_balance',
            'Claimed consecutive opening balance disagrees with the preceding ending balance at the currency quantum',
          );
      }
    }
  }
  if (source_digest === null) {
    if (!issues.some(i => i.code === 'NUM-03')) return { ...base, state: 'unverifiable', reason: 'digest_unavailable' };
    return {state:'unverifiable',reason:'numeric_limit',source_digest,evidence,issues};
  }
  return {
    state: nonfiniteArithmetic ? 'unverifiable' : issues.length ? 'failed' : 'verified',
    ...(nonfiniteArithmetic ? { reason: 'nonfinite_arithmetic' as const } : {}),
    source_digest,
    evidence,
    issues,
  };
}
