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
        // Subtotals and alternate views are not individual statement lines.
        if (/^(?:_|(?:sub)?total(?:_|$)|effective_gross_income$|net_operating_income$|operating_expenses$|operating_ex_reserves$)|_(?:sub)?total$|(?:^|_)(?:ratio|margin|pct|percent)(?:_|$)|(?:^|_)per_/.test(key)) continue;
        const wrapped = line !== null && typeof line === 'object' && !Array.isArray(line);
        const amount = wrapped ? (line as Record<string, unknown>).value : line;
        if (typeof amount !== 'number' || !Number.isFinite(amount) || amount === 0) continue;
        if (!key.includes('.') && printed.includes(`${group}.${key}${wrapped ? '.value' : ''}`)) continue;
        const name = /^[a-zA-Z_][\w]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
        omitted.push(`${path}.${group}${name} = ${amount}`);
      }
    }
  }
  if (omitted.length) console.warn(`Warning: Workbook omits stated statement lines: ${omitted.join('; ')}. Stated totals are retained where used; omitted lines remain included wherever those totals include them.`);
}
