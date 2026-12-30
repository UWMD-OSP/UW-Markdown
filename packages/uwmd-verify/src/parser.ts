import { hasBlockShape } from './block-kind.js';
// .uw.md parser — extracts frontmatter, section blocks, prose, and pipeline log
// Spec: UW_FORMAT_SPEC.md §2.4 (annotation syntax), §2.7 (update semantics), §2.8 (multi-variant)

import type {
  UWBlock,
  UWFenceAnnotation,
  UWFrontmatter,
  UWMeta,
  ParsedUWFile,
  ParsedSections,
  ParseOptions,
  ConfidenceLevel,
} from './types.js';
import { SUPPORTED_FORMAT_VERSIONS } from './types.js';
import { compareExtensionIdentity } from './extension-entry.js';
import { readYamlScalar, YAML_SCALAR_FAILURE_FEATURE } from './yaml-scalar.js';

// RFC 0090: retain pre-reduction block references for bounded metadata admission.
// This is private model evidence, not an immutable source certificate. In-place
// model edits remain visible; raw text is never reparsed behind the caller.
const retainedPhysicalBlocks = new WeakMap<ParsedUWFile, readonly UWBlock[]>();
// RFC0093: only an explicit fresh-source validation operation may consume this
// lexical evidence. Mutable-model operations must observe current member order.
const firstSourceMember = new WeakMap<UWBlock, string>();

/** Internal only; never infer lexical order from object enumeration or rawJson. */
export function parsedFirstSourceMember(block: UWBlock): string | undefined {
  return firstSourceMember.get(block);
}

function firstJSONMember(json: string): string | undefined {
  let i = 0;
  const whitespace = () => json[i] === ' ' || json[i] === '\t' || json[i] === '\r' || json[i] === '\n';
  while (whitespace()) i++;
  if (json[i++] !== '{') return undefined;
  while (whitespace()) i++;
  if (json[i] !== '"') return undefined;
  const start = i++;
  while (i < json.length) {
    if (json[i] === '\\') { i += 2; continue; }
    if (json[i++] === '"') return JSON.parse(json.slice(start, i)) as string;
  }
  return undefined;
}

/**
 * Admit one structured block body (Format §2.4, RFC 0106): exactly one JSON
 * object that is I-JSON. `JSON.parse` proves the syntax; the lexical walk then
 * finds what it hides: a duplicate member name after escape decoding (it keeps
 * the last), an unpaired surrogate, and a number that overflows binary64 (it
 * reads `Infinity`). Any defect refuses the whole document.
 */
const evidence = new WeakMap<object, Map<string, string>>();
export function rememberNumericSource(parent: object, key: string, raw: string) {
  let fields = evidence.get(parent);
  if (!fields) {
    fields = new Map();
    evidence.set(parent, fields);
  }
  fields.set(key, raw);
}

export function numericSource(parent: object, key: string, current: number): string | undefined {
  const raw = evidence.get(parent)?.get(key);
  return raw !== undefined && Number(raw) === current ? raw : undefined;
}

function admitBlockJson(rawJson: string, sectionId: string, line: number): Record<string, unknown> {
  const refuse = (defect: string): never => {
    throw new UWMDParseError('SOURCE_BLOCK_MALFORMED',
      `Section '${sectionId}' block at line ${line} ${defect}.`, { line });
  };
  const tokens = /"(?:\\.|[^"\\])*"|[{}[\]]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let value: unknown;
  try {
    value = JSON.parse(rawJson);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return refuse(`is not valid JSON (${err.message})`);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return refuse('is not a JSON object');
  }
  const stack: (Set<string> | null)[] = [];
  const parents: { value: Record<string, unknown>; key: string; index: number }[] = [];
  // `JSON.parse` keeps the last of two members with one name, so the tokens
  // of the first may walk a value that is no longer a container. The walk
  // goes on without it: the repeated name refuses when it is reached.
  const container = (candidate: unknown): candidate is Record<string, unknown> =>
    typeof candidate === 'object' && candidate !== null;
  for (const match of rawJson.matchAll(tokens)) {
    const token = match[0];
    const parent = parents.at(-1);
    const key = parent && Array.isArray(parent.value) ? String(parent.index) : parent?.key ?? '';
    if (token === '{' || token === '[') {
      const held = parent ? (container(parent.value) ? parent.value[key] : undefined) : value;
      parents.push({ value: held as Record<string, unknown>, key: '', index: 0 });
      if (parent) parent.index++;
    } else if (token === '}' || token === ']') parents.pop();
    else if (parent && Array.isArray(parent.value)) parent.index++;
    if (token === 'true' || token === 'false' || token === 'null') continue;
    if (token === '{') stack.push(new Set());
    else if (token === '[') stack.push(null);
    else if (token === '}' || token === ']') stack.pop();
    else if (token[0] !== '"') {
      // Arithmetic limits apply only when a claim uses the retained spelling.
      if (!Number.isFinite(Number(token))) refuse('has a number outside finite binary64 range');
      if (parent && container(parent.value)) rememberNumericSource(parent.value, key, token);
    } else {
      const decoded = JSON.parse(token) as string;
      for (let k = 0; k < decoded.length; k++) {
        const code = decoded.charCodeAt(k);
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = decoded.charCodeAt(k + 1);
          if (next >= 0xdc00 && next <= 0xdfff) { k++; continue; }
          refuse('has an unpaired surrogate');
        } else if (code >= 0xdc00 && code <= 0xdfff) refuse('has an unpaired surrogate');
      }
      let after = match.index + token.length;
      while (after < rawJson.length && ' \t\r\n'.includes(rawJson[after]!)) after++;
      if (rawJson[after] === ':') {
        const names = stack.at(-1);
        if (names?.has(decoded)) refuse(`has a duplicate member name ${JSON.stringify(decoded)}`);
        names?.add(decoded);
        if (parent) parent.key = decoded;
      }
    }
  }
  return value as Record<string, unknown>;
}

/** Internal only: deliberately absent from the package's public barrels. */
export function parsedPhysicalBlocks(parsed: ParsedUWFile): readonly UWBlock[] {
  return retainedPhysicalBlocks.get(parsed) ?? [];
}

/** Internal only: composition retains exact original references, never raw snapshots. */
export function retainParsedPhysicalBlocks(parsed: ParsedUWFile, blocks: readonly UWBlock[]): void {
  retainedPhysicalBlocks.set(parsed, Object.freeze([...new Set(blocks)]));
}

// ─── Regex patterns ───────────────────────────────────────────────────────────

// Opening fence: ```json uw:section=<id> [key=value ...]
// The rest of the line never decides whether a block opens (Format §2.4); `.` would
// not match U+2028, U+2029 or a stray carriage return, and the section would vanish.
const FENCE_OPEN_RE = /^```json\s+uw:section=(\S+)([^\n]*)$/;
// Closing fence: ``` alone on its line, optionally followed by spaces or tabs (Format §2.4, RFC 0102)
const FENCE_CLOSE_RE = /^```[ \t]*$/;
// YAML frontmatter delimiter
const FRONTMATTER_RE = /^---\s*$/;
// Key=value pairs in fence annotation (value is any non-whitespace run)
const KV_RE = /(\w+)=([^\s]+)/g;

// ─── YAML frontmatter parser ──────────────────────────────────────────────────
// Deliberately implements a strict YAML SUBSET — see UW_FORMAT_SPEC.md
// Appendix D "YAML Subset (Frontmatter)" for the full grammar. The supported surface:
//
//   - Scalars: string (bare or single/double-quoted), number, boolean, null, ~
//   - Mappings: `key: value` and one-level nested `key:` + indented children
//   - Sequences: `- item` lines under a key
//   - Comments: `#` to end of line
//   - Empty inline arrays: `[]`
//
// Explicitly REJECTED with UNSUPPORTED_YAML_FEATURE so authors are not lulled
// into thinking these work:
//
//   - Anchors and aliases (`&name`, `*name`)
//   - Explicit tags (`!!str`, `!!int`, `!Custom`)
//   - Multi-line literal/folded scalars (`|`, `>`)
//   - Flow-style mappings or sequences (`{a: 1}`, `[1, 2, 3]` other than `[]`)
//   - Complex keys (`?` indicator)
//   - YAML directives (`%YAML`, `%TAG`)
//
// The table names features; the refusal is general. A line that is neither a
// comment nor an entry of the subset is refused, never skipped, so no authored
// text is lost silently.

/** What a plain scalar's first character opens in YAML 1.2, all outside the subset. */
const RESERVED_INDICATORS: Readonly<Record<string, string>> = {
  '&': 'YAML anchor (&name)',
  '*': 'YAML alias (*name)',
  '!': 'YAML explicit tag (!! / !)',
  '|': 'YAML block scalar (| or >)',
  '>': 'YAML block scalar (| or >)',
  '%': 'YAML directive (%YAML / %TAG)',
  '@': 'a YAML reserved indicator (@ or `)',
  '`': 'a YAML reserved indicator (@ or `)',
  '{': 'YAML flow syntax',
  '}': 'YAML flow syntax',
  '[': 'YAML flow syntax',
  ']': 'YAML flow syntax',
  ',': 'YAML flow syntax',
};
// YAML 1.2 `c-printable`, less the line breaks the reader has already split on.
// biome-ignore lint/suspicious/noControlCharactersInRegex: the control characters are the point.
const YAML_UNPRINTABLE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x84\x86-\x9f\ufffe\uffff]/;

/** The feature outside the subset that `text` would be as a plain scalar, if any. */
function plainScalarFeature(text: string): string | null {
  if (text === '' || text === '[]') return null;
  const indicator = RESERVED_INDICATORS[text[0]!];
  if (indicator) return indicator;
  if (/^-(?:[ \t]|$)/.test(text)) return 'a YAML sequence entry in place of a scalar';
  if (/^\?(?:[ \t]|$)/.test(text)) return 'YAML complex key (?)';
  if (/:(?:[ \t]|$)/.test(text)) return 'a YAML mapping entry in place of a scalar';
  return null;
}

export class UWMDParseError extends Error {
  readonly code: string;
  readonly line?: number;
  readonly feature?: string;
  constructor(code: string, message: string, opts: { line?: number; feature?: string } = {}) {
    super(`[${code}] ${message}`);
    this.name = 'UWMDParseError';
    this.code = code;
    this.line = opts.line;
    this.feature = opts.feature;
  }
}

/**
 * The refusal of a declared `uw_version` that names no rule set this
 * implementation keeps (Protocol §XII.3, §XII.5). Shared by the parser and
 * rule-set selection. Module-level, not part of the public surface.
 */
export function unsupportedFormatVersionError(declaredVersion: unknown): UWMDParseError {
  // The value is the string "3.0" (Format §2.1; the envelope and part schemas
  // pin `const: "3.0"`). Unquoted YAML `3.0` is the number 3, so say how to
  // write it rather than reporting a version nobody typed.
  const unquoted = typeof declaredVersion === 'number' && declaredVersion === Number(SUPPORTED_FORMAT_VERSIONS[0]);
  return new UWMDParseError('UNSUPPORTED_FORMAT_VERSION', unquoted
    ? `Declared uw_version is the number ${declaredVersion}; the format version is a string. Quote it: uw_version: "${SUPPORTED_FORMAT_VERSIONS[0]}".`
    : `Declared uw_version ${JSON.stringify(declaredVersion) ?? 'absent'} is unsupported; supported value is "${SUPPORTED_FORMAT_VERSIONS[0]}".`);
}

function yamlRefusal(line: number, feature: string): UWMDParseError {
  return new UWMDParseError('UNSUPPORTED_YAML_FEATURE',
    `Frontmatter line ${line} uses ${feature}, which is not part of the .uw.md YAML subset (see UW_FORMAT_SPEC.md Appendix D).`,
    { line, feature });
}

interface YamlRow { indent: number; text: string; line: number }

/** Where a quoted scalar at the start of `text` closes; -1 when it does not. */
function quotedEnd(text: string): number {
  const quote = text[0];
  for (let i = 1; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') { i++; continue; }
    if (text[i] !== quote) continue;
    if (quote === "'" && text[i + 1] === "'") { i++; continue; }
    return i;
  }
  return -1;
}

/** The mapping separator of an entry, or -1. Quoted key content is not syntax. */
function mappingSeparator(text: string): number {
  // A bare key may contain colons, but its separator needs white space or the
  // end of the line. A comment ends the line before any later colon.
  if (text[0] !== '"' && text[0] !== "'") {
    const colon = text.search(/:(?=[ \t]|$)/);
    const comment = text.search(/[ \t]#/);
    return comment !== -1 && comment < colon ? -1 : colon;
  }
  const close = quotedEnd(text);
  if (close === -1) return -1;
  // YAML 1.2 block mappings require separation after ':' even for a quoted key.
  const separator = /^[ \t]*:(?=[ \t]|$)/.exec(text.slice(close + 1));
  return separator ? close + separator[0].length : -1;
}

/** One `key: value` line as its decoded key and the text after the separator. */
function mappingEntry(text: string, line: number): { key: string; rest: string } {
  const colon = mappingSeparator(text);
  const quoted = text[0] === '"' || text[0] === "'";
  if (colon === -1) {
    // Prefer the scalar's own diagnosis: an unclosed quote, a bad escape, a tag.
    const scalar = readFrontmatterScalar(text, line);
    throw yamlRefusal(line, quoted || scalar.raw === null
      ? 'quoted mapping key without a colon separator' : 'a line that is not a `key: value` entry');
  }
  const bare = text.slice(0, colon).replace(/[ \t]+$/, '');
  if (quoted) return { key: readFrontmatterScalar(bare, line).value as string, rest: text.slice(colon + 1) };
  const feature = bare === '' ? 'a mapping entry without a key' : plainScalarFeature(bare);
  if (feature) throw yamlRefusal(line, feature);
  return { key: bare, rest: text.slice(colon + 1) };
}

const isSequenceEntry = (row: YamlRow | undefined): boolean => row !== undefined && /^-(?:[ \t]|$)/.test(row.text);

/**
 * Appendix D: top-level entries, one nested mapping indented two spaces, and
 * sequences whose entries are scalars or one mapping (§2.2a's `modules`).
 * Indentation of a sequence follows YAML 1.2, since the appendix states the
 * two-space rule for nested mappings only.
 */
function parseYamlFrontmatter(lines: readonly string[], onMember?: ParseOptions['onFrontmatterMember']): Record<string, unknown> {
  const rows: YamlRow[] = [];
  lines.forEach((source, n) => {
    if (YAML_UNPRINTABLE.test(source)) throw yamlRefusal(n + 1, 'a raw character that is not printable');
    if (/^[ \t]*(?:#|$)/.test(source)) return;
    const text = source.replace(/^ +/, '');
    if (text[0] === '\t') throw yamlRefusal(n + 1, 'a tab as indentation');
    rows.push({ indent: source.length - text.length, text, line: n + 1 });
  });

  let i = 0;
  /**
   * Read one entry into `target`. A repeated key is refused: the keys of a YAML
   * mapping are unique. A blocked key is parsed like any other and only dropped
   * at assignment, so what is nested under it is not read as something else.
   */
  const assign = (target: Record<string, unknown>, seen: Set<string>, parent: readonly string[], text: string, line: number,
    nested?: (key: string) => unknown): void => {
    const { key, rest } = mappingEntry(text, line);
    onMember?.([...parent, key]);
    if (seen.has(key)) throw yamlRefusal(line, `a repeated mapping key (${JSON.stringify(key)})`);
    seen.add(key);
    const scalar = readFrontmatterScalar(rest, line);
    i++;
    // A key with no inline value (a comment alone counts as none) opens a
    // sequence or a nested mapping on the lines below.
    const below = nested && scalar.raw === '' ? nested(key) : undefined;
    if (isBlockedSegment(key)) return;
    target[key] = below === undefined ? scalar.value : below;
    if (typeof scalar.value === 'number' && scalar.raw) rememberNumericSource(target, key, scalar.raw);
  };

  const readMapping = (indent: number, parent: readonly string[], first?: { text: string; line: number }): Record<string, unknown> => {
    const mapping: Record<string, unknown> = {};
    const seen = new Set<string>();
    if (first) assign(mapping, seen, parent, first.text, first.line);
    while (rows[i]?.indent === indent && !isSequenceEntry(rows[i])) assign(mapping, seen, parent, rows[i]!.text, rows[i]!.line);
    return mapping;
  };

  const readSequence = (indent: number, key: string): unknown[] => {
    const items: unknown[] = [];
    while (rows[i]?.indent === indent && isSequenceEntry(rows[i])) {
      const { text, line } = rows[i]!;
      const item = text.slice(1).replace(/^[ \t]+/, '');
      const path = [key, String(items.length)];
      const next = rows[i + 1];
      if (item === '' || item.startsWith('#')) {
        i++;
        const opens = next !== undefined && next.indent > indent && !isSequenceEntry(next);
        items.push(opens ? readMapping(next.indent, path) : null);
      } else if (mappingSeparator(item) !== -1) {
        const gap = text.slice(1, text.length - item.length);
        if (gap.includes('\t')) throw yamlRefusal(line, 'a tab as indentation');
        items.push(readMapping(indent + 1 + gap.length, path, { text: item, line }));
      } else {
        const { value, raw } = readFrontmatterScalar(item, line);
        if (typeof value === 'number' && raw) rememberNumericSource(items, String(items.length), raw);
        items.push(value);
        i++;
      }
    }
    return items;
  };

  const result: Record<string, unknown> = {};
  const seen = new Set<string>();
  while (i < rows.length) {
    const { indent, text, line } = rows[i]!;
    // What is left over at this point belongs to no entry the subset admits: a
    // line under a scalar or `[]` (#426), a second nested layer, a mapping and
    // a sequence under one key, or uneven indentation.
    if (indent !== 0) throw yamlRefusal(line, i === 0 ? 'an indented first entry' : 'an entry that also contains nested entries, or uneven indentation');
    assign(result, seen, [], text, line, (key) => {
      const next = rows[i];
      if (next === undefined) return undefined;
      if (isSequenceEntry(next)) return readSequence(next.indent, key);
      if (next.indent === 0) return undefined;
      if (next.indent !== 2) throw yamlRefusal(next.line, 'a nested mapping that is not indented by two spaces');
      return readMapping(2, [key]);
    });
  }
  return result;
}

/**
 * One frontmatter scalar under Appendix D's scalar semantics. `raw` is the
 * plain text with any comment removed ('' when there is no inline value), so
 * callers can tell "no value" from a quoted empty string.
 */
function readFrontmatterScalar(rest: string, line: number): { value: unknown; raw: string | null } {
  const scalar = readYamlScalar(rest);
  if (!scalar.ok) throw yamlRefusal(line, YAML_SCALAR_FAILURE_FEATURE[scalar.failure]);
  if (scalar.quoted) return { value: scalar.text, raw: null };
  if (scalar.text === '[]') return { value: [], raw: scalar.text };
  const feature = plainScalarFeature(scalar.text);
  if (feature) throw yamlRefusal(line, feature);
  return { value: parsePlainScalar(scalar.text), raw: scalar.text };
}

/** Shared by full and Lite frontmatter after quote and comment handling. */
export function parsePlainScalar(raw: string): string | number | boolean | null {
  // Appendix D keeps the YAML 1.2 meaning of null and boolean scalars, so the
  // core schema's three spellings of each word are the value, not text.
  if (raw === '' || raw === '~' || /^(?:null|Null|NULL)$/.test(raw)) return null;
  if (/^(?:true|True|TRUE)$/.test(raw)) return true;
  if (/^(?:false|False|FALSE)$/.test(raw)) return false;
  const feature = plainScalarFeature(raw);
  if (feature) throw new UWMDParseError('UNSUPPORTED_YAML_FEATURE', `Plain scalar uses ${feature}`, { feature });
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) {
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new UWMDParseError('UNSUPPORTED_YAML_FEATURE', 'Non-finite YAML number');
    return value;
  }
  // Refuse non-decimal YAML spellings instead of silently treating them as text.
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)
    || /^(?:0[xob][\da-f]+|[+-]?\.inf|\.nan)$/i.test(raw)) {
    throw new UWMDParseError('UNSUPPORTED_YAML_FEATURE', 'Invalid YAML number');
  }
  return raw;
}

const scopes = {
  financing_scope: ['all_equity', 'financed'],
  distribution_scope: ['single_owner', 'waterfall'],
};

export function assertFrontmatterScopes(frontmatter: Readonly<Record<string, unknown>>): void {
  for (const [key, allowed] of Object.entries(scopes)) {
    const value = frontmatter[key];
    if (Object.hasOwn(frontmatter, key) && (typeof value !== 'string' || !allowed.includes(value))) {
      throw new UWMDParseError('INVALID_FRONTMATTER_SCOPE', `Invalid frontmatter.${key}.`, { feature: key });
    }
  }
}

// ─── Fence annotation parser ──────────────────────────────────────────────────

function parseFenceAnnotation(sectionId: string, rest: string, line: number): UWFenceAnnotation {
  const annotation: UWFenceAnnotation = { section: sectionId };
  KV_RE.lastIndex = 0;
  let match = KV_RE.exec(rest);

  while (match !== null) {
    const key = match[1];
    const value = match[2];

    // Check each occurrence before a later attribute can shadow it.
    if (key === 'variant' && ['annotation', 'content', 'prose'].includes(value)) {
      throw new UWMDParseError('RESERVED_SELECTION_KEY', `Block at line ${line} uses reserved variant '${value}'.`, { line });
    }
    switch (key) {
      case 'v':
        annotation.v = Number.parseInt(value, 10);
        break;
      case 'superseded':
        annotation.superseded = value === 'true';
        break;
      case 'confidence':
        annotation.confidence = value as ConfidenceLevel;
        break;
      default:
        if (!isBlockedSegment(key)) annotation[key] = value;
    }
    match = KV_RE.exec(rest);
  }

  return annotation;
}

// ─── Multi-variant section IDs ────────────────────────────────────────────────
// These sections store parallel variants (not superseded — genuinely concurrent).

const MULTI_VARIANT_SECTIONS = new Set([
  'operating_statement',
  'stress_tests',
  'due_diligence',
  'lease_up_schedule',
  'cash_flow_series',
  'distribution_waterfall',
  'reserve_accounts',
]);

// Sections routed to dedicated collections rather than the main sections map
const _RESERVED_SECTION_IDS = new Set([
  'pipeline_log',
  'custom_calculations',
  'custom_scenarios',
]);

// ─── Main parse function ──────────────────────────────────────────────────────

export function parseUWFile(content: string, options: ParseOptions = {}): ParsedUWFile {
  const { strict = false } = options;
  // `.uw.md` is a portable text format. Strip the CR component of Windows
  // CRLF endings while parsing, but retain `result.raw` byte-for-byte so Tier-2
  // editors can still preserve untouched regions of the source document.
  const lines = content.split(/\r?\n/);

  // Every map keyed by a document-authored id has no prototype, so no id can
  // read or write through to Object.prototype.
  const result: ParsedUWFile = {
    frontmatter: {} as UWFrontmatter,
    sections: Object.create(null),
    prose: Object.create(null),
    pipeline_log: [],
    custom_calculations: [],
    custom_scenarios: [],
    extensions: Object.create(null),
    superseded: Object.create(null),
    raw: content,
  };

  let i = 0;

  // ── 1. YAML Frontmatter ──────────────────────────────────────────────────────
  if (lines[0]?.trim() === '---') {
    i = 1;
    const yamlLines: string[] = [];
    while (i < lines.length && !FRONTMATTER_RE.test(lines[i])) {
      yamlLines.push(lines[i]);
      i++;
    }
    i++; // move past closing ---
    try {
      // Whatever the subset does not admit is refused in strict mode or not:
      // wrong data is worse than a clean error.
      result.frontmatter = parseYamlFrontmatter(yamlLines, options.onFrontmatterMember) as UWFrontmatter;
    } catch (err) {
      if (err instanceof UWMDParseError) throw err;
      if (strict) throw new Error(`Frontmatter parse error: ${err}`);
      (result.frontmatter as Record<string, unknown>)._parse_error = String(err);
    }
  }

  // ── 2. Body scan ─────────────────────────────────────────────────────────────
  // Collect prose lines between blocks; route each block to the right collection.

  let proseLines: string[] = [];
  // One format (RFC 0081 D1): an absent or different uw_version is refused.
  const declaredVersion: unknown = result.frontmatter.uw_version;
  if (!(SUPPORTED_FORMAT_VERSIONS as readonly unknown[]).includes(declaredVersion)) {
    throw unsupportedFormatVersionError(declaredVersion);
  }
  assertFrontmatterScopes(result.frontmatter);
  const scanned: UWBlock[] = [];

  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = FENCE_OPEN_RE.exec(line);

    if (!fenceMatch) {
      proseLines.push(line);
      i++;
      continue;
    }

    // ── We hit a section block ─────────────────────────────────────────────────
    const sectionId = fenceMatch[1];
    const restAnnotation = fenceMatch[2] ?? '';
    const lineStart = i + 1; // 1-indexed
    const annotation = parseFenceAnnotation(sectionId, restAnnotation, lineStart);

    const capturedProse = proseLines.join('\n').trim();
    proseLines = [];

    // Collect JSON lines until closing ```
    i++;
    const jsonLines: string[] = [];
    while (i < lines.length && !FENCE_CLOSE_RE.test(lines[i])) {
      jsonLines.push(lines[i]);
      i++;
    }

    // A recognized UW section fence must be closed. Treating the remainder of
    // the document as malformed JSON in non-strict mode can silently swallow
    // every following section, which is unsafe for an underwriting record.
    if (i >= lines.length) {
      throw new UWMDParseError(
        'UNCLOSED_SECTION_FENCE',
        `Section '${sectionId}' opened at line ${lineStart} has no closing fence.`,
        { line: lineStart },
      );
    }

    const lineEnd = i + 1; // 1-indexed, closing ```
    i++; // move past closing ```

    const rawJson = jsonLines.join('\n');
    // Every block, current or superseded, in strict mode or not (RFC 0106).
    const parsed = admitBlockJson(rawJson, sectionId, lineStart);
    const firstMember = firstJSONMember(rawJson);

    const meta = (parsed['_meta'] ?? {}) as UWMeta;

    const block: UWBlock = {
      annotation,
      meta,
      content: parsed,
      prose: capturedProse,
      rawJson,
      lineStart,
      lineEnd,
    };

    if (firstMember !== undefined) firstSourceMember.set(block, firstMember);
    // A guarded caller (the signing subject) refuses with its own error first.
    options.onBlock?.(block);
    refuseReservedSelectionKey(annotation, lineStart);
    scanned.push(block);
  }

  const roleSections = new Set(scanned.filter(block => !block.meta?.lifecycle?.superseded
    && block.annotation.superseded !== true && Object.prototype.hasOwnProperty.call(block.content, '_role'))
    .map(block => block.annotation.section));
  const roleVariantSections = new Set(scanned.filter(block => roleSections.has(block.annotation.section)
    && !block.meta?.lifecycle?.superseded && block.annotation.superseded !== true && block.annotation.variant !== undefined)
    .map(block => block.annotation.section));
  for (const block of scanned) routeBlock(result, block, block.annotation.section, block.annotation, block.prose, roleVariantSections);
  retainedPhysicalBlocks.set(result, Object.freeze([...scanned]));
  return result;
}

// ─── Block routing ────────────────────────────────────────────────────────────

function routeBlock(
  result: ParsedUWFile,
  block: UWBlock,
  sectionId: string,
  annotation: UWFenceAnnotation,
  prose: string,
  roleVariantSections: ReadonlySet<string>,
): void {
  // Pipeline log — always append
  if (sectionId === 'pipeline_log') {
    result.pipeline_log.push(block);
    return;
  }

  // Custom sections — always append (order matters; last is newest)
  if (sectionId === 'custom_calculations') {
    result.custom_calculations.push(block);
    return;
  }
  if (sectionId === 'custom_scenarios') {
    result.custom_scenarios.push(block);
    return;
  }

  // Extension sections (x_ prefix)
  if (sectionId.startsWith('x_')) {
    const prior = () => { result.superseded[sectionId] ??= []; return result.superseded[sectionId]; };
    if (annotation.superseded === true || block.meta?.lifecycle?.superseded === true) {
      prior().push(block);
      return;
    }
    const existing = ownEntry(result.extensions, sectionId);
    if (roleVariantSections.has(sectionId)) {
      const variant = annotation.variant ?? null;
      const blocks = existing?.mode === 'variants' ? existing.blocks : [];
      const index = blocks.findIndex(record => record.variant === variant);
      if (index >= 0) { prior().push(blocks[index]!.block); blocks[index] = { variant, block }; }
      else blocks.push({ variant, block });
      blocks.sort((a, b) => compareExtensionIdentity(a.variant, b.variant));
      result.extensions[sectionId] = { mode: 'variants', blocks };
    } else {
      if (existing?.mode === 'single') prior().push(existing.block);
      result.extensions[sectionId] = { mode: 'single', block };
    }
    return;
  }

  // Explicitly superseded block — goes to superseded archive, not current sections
  if (annotation.superseded === true || block.meta?.lifecycle?.superseded === true) {
    retainSuperseded(result, sectionId, block);
    return;
  }

  // Multi-variant sections — keyed by variant, multiple concurrent instances allowed
  if (MULTI_VARIANT_SECTIONS.has(sectionId) || roleVariantSections.has(sectionId)) {
    const variant = annotation.variant ?? 'default';
    const existing = ownEntry(result.sections, sectionId);

    if (!existing || !isMultiVariantMap(existing)) {
      const variantMap: { [v: string]: UWBlock } = Object.create(null);
      defineVariant(variantMap, variant, block);
      result.sections[sectionId] = variantMap;
    } else {
      const variantMap = existing as { [v: string]: UWBlock };
      // Format §2.7: the last non-superseded block is canonical, whatever its
      // revision. The block it overwrites stays retained in `superseded`, so
      // integrity and subject accounting still see every physical block.
      const prior = ownEntry(variantMap, variant);
      if (prior) retainSuperseded(result, sectionId, prior);
      defineVariant(variantMap, variant, block);
    }
    if (!ownEntry(result.prose, sectionId)) result.prose[sectionId] = prose;
    return;
  }

  // Standard single-variant section
  const existing = ownEntry(result.sections, sectionId) as UWBlock | undefined;

  if (!existing) {
    result.sections[sectionId] = block;
    result.prose[sectionId] = prose;
    return;
  }

  // Format §2.7: the last non-superseded block is canonical, whatever its
  // revision; the block it overwrites stays retained (see above).
  retainSuperseded(result, sectionId, existing);
  result.sections[sectionId] = block;
  result.prose[sectionId] = prose;
}

function retainSuperseded(result: ParsedUWFile, sectionId: string, block: UWBlock): void {
  const history = ownEntry(result.superseded, sectionId);
  if (history) history.push(block);
  else result.superseded[sectionId] = [block];
}

/** An own member of a map keyed by document-authored ids; never an inherited one. */
function ownEntry<T>(map: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

/**
 * Section ids and variants select members of the parsed maps. The three
 * blocked segments are the doors from a property lookup back onto JS
 * internals, so a document naming one as a selection key is refused here, for
 * every caller, not only for guarded ones (Protocol §V.13.2 names the same set).
 */
function refuseReservedSelectionKey(annotation: UWFenceAnnotation, line: number): void {
  for (const [role, key] of [['section id', annotation.section], ['variant', annotation.variant]] as const) {
    if (key !== undefined && isBlockedSegment(key)) {
      throw new UWMDParseError(
        'RESERVED_SELECTION_KEY',
        `Block at line ${line} uses reserved ${role} '${key}'.`,
        { line },
      );
    }
  }
}

/**
 * Add or replace a variant peer as an own member. Variant maps have no
 * prototype; defining the member keeps that true even for a caller-built map.
 */
function defineVariant(map: { [v: string]: UWBlock }, variant: string, block: UWBlock): void {
  Object.defineProperty(map, variant, { value: block, writable: true, enumerable: true, configurable: true });
}

function isMultiVariantMap(val: unknown): boolean {
  if (typeof val !== 'object' || val === null) return false;
  // A UWBlock has annotation, meta, content — a variant map has string keys pointing to blocks
  return !hasBlockShape(val);
}

// ─── Convenience: get current block for a section ─────────────────────────────

/**
 * A block's user payload: Protocol §VIII.2's "canonical block's `content`" —
 * the block object minus its reserved members `_meta`, `_role`, `_overrides`
 * and `_notes` (Format §2.4, RFC 0081 §3). Every other member is payload,
 * including one named `content`. Every reader of calc inputs reads through
 * here: the evaluator, period paths, the cascade, refinement and the Excel
 * converter. A non-object body (a malformed fence kept by a non-strict parse)
 * is returned as is.
 */
export function blockPayload(block: UWBlock): unknown {
  const body: unknown = block.content;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const { _meta, _role, _overrides, _notes, ...payload } = body as Record<string, unknown>;
  const fields = evidence.get(body);
  if (fields) evidence.set(payload, fields);
  return payload;
}

export function getSection(parsed: ParsedUWFile, sectionId: string): UWBlock | null {
  const entry = ownEntry(parsed.sections, sectionId);
  if (!entry) return null;
  if (isMultiVariantMap(entry)) return null; // use getSectionVariant for multi-variant
  return entry as UWBlock;
}

export function getSectionVariant(
  parsed: ParsedUWFile,
  sectionId: string,
  variant: string,
): UWBlock | null {
  const entry = ownEntry(parsed.sections, sectionId);
  if (!entry || !isMultiVariantMap(entry)) return null;
  return ownEntry(entry as { [v: string]: UWBlock }, variant) ?? null;
}

// ─── Path segment safety ─────────────────────────────────────────────────────
// Paths and keys in a `.uw.md` file are document-authored: a path can name any
// segment the author types. These three are the doors from a plain property
// lookup back onto JS internals, so navigation never follows them and key
// writes never create them.

const BLOCKED_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/** True if `segment` must not be read from or written to a document object. */
export function isBlockedSegment(segment: string): boolean {
  return BLOCKED_SEGMENTS.has(segment);
}

/**
 * One step of path navigation, own-properties only. A blocked segment or an
 * inherited member resolves to `undefined` — the same answer a missing path
 * gives, which callers already handle (protocol §VIII.2: a missing path
 * resolves to null, not an error).
 */
export function getPathSegment(current: unknown, segment: string): unknown {
  if (current === null || current === undefined) return undefined;
  if (isBlockedSegment(segment)) return undefined;
  if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
  return (current as Record<string, unknown>)[segment];
}

// ─── Deep get utility (for cross-section checks) ─────────────────────────────
// Resolves dot-path notation: "noi_model.net_operating_income"
// Array indices: "dcf.annual_cash_flows[0].net_cash_flow_levered"

export function deepGet(obj: unknown, path: string): unknown {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = getPathSegment(current, part);
  }
  return current;
}
