import { expect, it } from 'vitest';
import { parseUWFile, verifyStatedMetrics } from './index.js';
import { applyEdit } from './editor.js';

const source = '---\nuw_version: "3.0"\ndeal_name: Synthetic\nasset_class: multifamily\nlast_modified: "2026-01-01T00:00:00Z"\nquick_metrics:\n  cap_rate: 0.0800\n---\nNarrative é.\n';

it.each(['\n', '\r\n'])('core parsing preserves the BOM, source and precision (%j)', eol => {
  const plain = source.replaceAll('\n', eol);
  const marked = `\uFEFF${plain}`;
  const parsed = parseUWFile(marked);
  expect(parsed.raw).toBe(marked);
  expect(parsed.frontmatter).toEqual(parseUWFile(plain).frontmatter);
  expect(verifyStatedMetrics(parsed)).toEqual(verifyStatedMetrics(parseUWFile(plain)));
});

it.each(['\n', '\r\n'])('editing keeps the BOM and every untouched byte (%j)', eol => {
  const marked = `\uFEFF${source.replaceAll('\n', eol)}`;
  const result = applyEdit(marked, parseUWFile(marked), { kind: 'frontmatter_set', path: 'deal_name', value: 'Changed' },
    { actor: 'synthetic', source: 'manual' });
  expect(result.ok).toBe(true);
  const stamp = /^last_modified: .*$/m.exec(result.content!)![0];
  expect(result.content).toBe(marked.replace('deal_name: Synthetic', 'deal_name: "Changed"')
    .replace(/^last_modified: .*$/m, () => stamp));
});
