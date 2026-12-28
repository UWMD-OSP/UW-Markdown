// Byte preservation through the Tier-2 editor (invariant 3): an edit changes the
// value it names and the last_modified stamp, and nothing else.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseUWFile, type EditOperation } from '@uwmd/verify';
import { applyEdit } from './editor.js';

const source = readFileSync(new URL('../../../conformance/vectors/patch/before.uwx.md', import.meta.url), 'utf8');
const STAMP = 'last_modified: "2026-01-15T10:00:00Z"';
const NAME = 'deal_name: "Minimal Screening Fixture"';
const NOW = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;
const ctx = { actor: 'test-fixture', source: 'manual' };

const edit = (raw: string, op: EditOperation) => applyEdit(raw, parseUWFile(raw), op, ctx);
const rename = (raw: string, value = 'Renamed') => edit(raw, { kind: 'frontmatter_set', path: 'deal_name', value });
const change = (from: string, to: string, raw = source) => {
  expect(raw.split(from)).toHaveLength(2);
  return raw.replace(from, () => to);
};

describe('the last_modified stamp', () => {
  it.each([
    ['a quoted value with spaces', 'last_modified: "2026-01-15 10:00:00 UTC"', 'last_modified: "NOW"'],
    ['a single-quoted value with spaces', "last_modified: '2026-01-15 10:00:00Z'", 'last_modified: "NOW"'],
    ['spaces inside the quotes', 'last_modified: " 2026-01-15T10:00:00Z "', 'last_modified: "NOW"'],
    ['a hash inside the quotes', 'last_modified: "2026-01-15 # draft"', 'last_modified: "NOW"'],
    ['a comment after the value', 'last_modified:   "2026-01-15 10:00:00"   # checked', 'last_modified:   "NOW"   # checked'],
    ['a comment after an unquoted value', 'last_modified: 2026-01-15 # checked', 'last_modified: "NOW" # checked'],
    // Nothing on the line to replace: the stamp is skipped, and the next line stays.
    ['no value', 'last_modified:', 'last_modified:'],
  ])('replaces only the value: %s', (_name, before, after) => {
    const result = rename(change(STAMP, before));
    expect(result.ok).toBe(true);
    expect(result.content!.replace(NOW, 'NOW'))
      .toBe(change(NAME, 'deal_name: "Renamed"', change(STAMP, after)));
  });
});

describe('frontmatter_set', () => {
  it('keeps a comment after a top-level value and after a nested one', () => {
    const raw = change(NAME, 'deal_name: "Old # 1" # working title\nx_notes:\n  first: 0.6 # draft\n  second:\n  third: 100');
    expect(rename(raw).content).toContain('\ndeal_name: "Renamed" # working title\n');
    const nested = edit(raw, { kind: 'frontmatter_set', path: 'x_notes.first', value: 0.65 });
    expect(nested.content).toContain('\n  first: 0.65 # draft\n  second:\n  third: 100\n');
    expect(edit(raw, { kind: 'frontmatter_set', path: 'x_notes.second', value: 1.2 }))
      .toMatchObject({ ok: false, error: { code: 'PROTO-EDIT-009' } });
  });

  it('refuses a key with no value on its line instead of overwriting the next line', () => {
    const raw = change(NAME, `${NAME}\ntags:\n  - first`);
    expect(edit(raw, { kind: 'frontmatter_set', path: 'tags', value: ['d'] }))
      .toMatchObject({ ok: false, error: { code: 'PROTO-EDIT-009' } });
  });

  it.each(['$100 Main', '$1', "$& and $'"])('writes a dollar sign as text: %s', (value) => {
    const result = rename(source, value);
    expect(parseUWFile(result.content!).frontmatter.deal_name).toBe(value);
  });
});

describe('a retired rent_roll after the current one', () => {
  const start = source.indexOf('```json uw:section=rent_roll');
  const end = source.indexOf('\n```', start) + 4;
  const retired = source.slice(start, end)
    .replace('variant=commercial', 'variant=commercial superseded=true')
    .replace('"superseded": false', '"superseded": true');
  const tail = `\n\nRetired roll kept for reference.\n\n${retired}${source.slice(end)}`;
  const raw = source.slice(0, end) + tail;

  it.each(['section_replace', 'section_supersede'] as const)('keeps its bytes under %s', (kind) => {
    const result = edit(raw, { kind, section_id: 'rent_roll', content: { tenants: [] }, meta: {} });
    expect(result.ok).toBe(true);
    expect(result.content).toContain(`Retired roll kept for reference.\n\n${retired}`);
    if (kind === 'section_replace') expect(result.content!.endsWith(tail)).toBe(true);
    expect(parseUWFile(result.content!).superseded.rent_roll).toHaveLength(kind === 'section_replace' ? 1 : 2);
  });
});
