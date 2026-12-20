import { isBlockedSegment, parseUWFile, parsedPhysicalBlocks } from './parser.js';
import { assertSourceBlockAccounting, envelopeSemanticValue, toUWEnvelope } from './envelope.js';
import { canonicalize } from './integrity-canonical.js';
import { child, encodeRecord, type DecimalEvidence, type ScalarSpan } from './record-wire.js';

const utf8 = new TextEncoder();
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    if (!ArrayBuffer.isView(value)) Object.freeze(value);
  }
  return value;
}

/** Consume already admitted JSON in physical order, including escaped keys.
 * Advance byte offset monotonically, even for long blocks and mixed line endings. */
function mapJSON(text: string, offset: number, prefix: string, spans: Record<string, ScalarSpan>) {
  const tokens = text.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g);
  let cursor = 0;
  function next() {
    const match = tokens.next().value!;
    offset += utf8.encode(text.slice(cursor,match.index)).length;
    cursor = match.index + match[0].length;
    const start = offset;
    offset += utf8.encode(match[0]).length;
    return {start, text: match[0]};
  }
  function visit(path: string, token: ReturnType<typeof next>) {
    if (token.text === '{') {
      for (let key = next(); key.text !== '}'; key = next()) visit(child(path,JSON.parse(key.text)),next());
    } else if (token.text === '[') {
      let index = 0;
      for (let item = next(); item.text !== ']'; item = next()) visit(child(path,String(index++)),item);
    }
    spans[path] = {start:token.start,end:offset};
  }
  visit(prefix,next());
}

export function projectWithSpans(source: string | Uint8Array) {
  const raw = typeof source === 'string' ? source : new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(source);
  canonicalize(raw);
  const members = new Set<string>();
  const logical = parseUWFile(raw,{strict:true,onFrontmatterMember(path) {
    const id = JSON.stringify(path);
    if (path.some(key => key.split('.').some(isBlockedSegment))) throw new TypeError('Unsafe frontmatter member');
    if (members.has(id)) throw new TypeError(`Duplicate frontmatter member ${id}`);
    members.add(id);
  }});
  assertSourceBlockAccounting(logical);
  const model = envelopeSemanticValue(toUWEnvelope(logical));
  const spans: Record<string,ScalarSpan> = Object.create(null);
  const decimals: Record<string,DecimalEvidence> = Object.create(null);
  const blocks = new Map(parsedPhysicalBlocks(logical).map(b => [b.content,b]));
  const lines = raw.split('\n');
  const starts = [0];
  for (const line of lines) starts.push(starts[starts.length-1]! + utf8.encode(line).length + 1);
  function locate(value: unknown, path: string) {
    if (!value || typeof value !== 'object') return;
    const block = blocks.get(value as Record<string,unknown>);
    if (block) {
      const attributes = lines[block.lineStart-1]!.trim().split(/\s+/).slice(2);
      const seen = new Set(['section']);
      for (const attr of attributes) {
        const match = /^(\w+)=([^\s=]+)$/.exec(attr);
        if (!match) throw new TypeError('Malformed annotation');
        const name = match[1]!;
        if ((name === 'v' && !/^v=[1-9]\d*$/.test(attr)) ||
            (name === 'superseded' && !/^superseded=(true|false)$/.test(attr))) throw new TypeError('Malformed annotation');
        if (seen.has(name) || !Object.hasOwn(block.annotation,name)) throw new TypeError('Unaccounted annotation');
        seen.add(name);
      }
      mapJSON(lines.slice(block.lineStart,block.lineEnd-1).join('\n'),starts[block.lineStart]!,path,spans);
      return;
    }
    for (const [key,item] of Object.entries(value)) locate(item,child(path,key));
  }
  locate(model,'');
  const wire = encodeRecord(model,decimals,spans);
  wire.envelope_version = '3.0';
  return freeze({logical,decimals,spans,wire,get bytes() { return utf8.encode(raw); }});
}
export const parseExactRecord = projectWithSpans;
export type ExactRecord = ReturnType<typeof projectWithSpans>;
export function canonicalRecordBytes(record: ExactRecord): Uint8Array {
  return utf8.encode(canonicalize(record.wire));
}
