/** Subtotals, ratios and unit rates are not individual statement lines. A per diem cost is one. */
const NOT_A_LINE = /^(?:_|(?:sub)?total(?:_|$)|effective_gross_income$|net_operating_income$|operating_expenses$|operating_ex_reserves$)|_(?:sub)?total$|(?:^|_)(?:ratio|margin|pct|percent)(?:_|$)|(?:^|_)per_(?!diem(?:_|$))/;
/** Beside the amounts of a line stated in parts, these members say how it was measured. */
const NOT_A_PART = /(?:^|_)(?:rate|count|units|sqft|sf|year|months?)$/;

/** The amounts one line states: its own, its `value`, or those of its parts. */
function* statedAmounts(line: unknown, keys: readonly string[]): Generator<{ keys: readonly string[]; amount: number; wrapped: boolean }> {
  if (typeof line === 'number') {
    if (Number.isFinite(line) && line !== 0) yield { keys, amount: line, wrapped: false };
    return;
  }
  if (line === null || typeof line !== 'object' || Array.isArray(line)) return;
  const members = line as Record<string, unknown>;
  if (Object.hasOwn(members, 'value')) {
    const amount = members.value;
    if (typeof amount === 'number' && Number.isFinite(amount) && amount !== 0) yield { keys, amount, wrapped: true };
    return;
  }
  for (const [key, part] of Object.entries(members)) {
    if (!NOT_A_LINE.test(key) && !NOT_A_PART.test(key)) yield* statedAmounts(part, [...keys, key]);
  }
}

/** Check actual line amounts, not every numeric leaf of the source record. */
export function warnStatementOmissions(statements: readonly {
  content: Record<string, unknown>; path: string; printed: readonly string[];
}[]): void {
  const omitted: string[] = [];
  for (const { content, path, printed } of statements) {
    for (const group of ['income', 'expenses']) {
      const lines = content[group];
      if (!lines || typeof lines !== 'object' || Array.isArray(lines)) continue;
      for (const [key, line] of Object.entries(lines)) {
        if (NOT_A_LINE.test(key)) continue;
        for (const { keys, amount, wrapped } of statedAmounts(line, [key])) {
          if (!keys.some(part => part.includes('.')) && printed.includes(`${group}.${keys.join('.')}${wrapped ? '.value' : ''}`)) continue;
          const name = keys.map(part => /^[a-zA-Z_][\w]*$/.test(part) ? `.${part}` : `[${JSON.stringify(part)}]`).join('');
          omitted.push(`${path}.${group}${name} = ${amount}`);
        }
      }
    }
  }
  if (omitted.length) console.warn(`Warning: Workbook omits stated statement lines: ${omitted.join('; ')}. Stated totals are retained where used; omitted lines remain included wherever those totals include them.`);
}
