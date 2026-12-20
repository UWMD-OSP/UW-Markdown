import {
  assessRecord, canonicalize, computeBlockHash, diagnostic, ExactDecimal, minorUnits,
  parseActorSource, parseExactRecord, sha256BytesHex, snapshotJSONValue,
  type Diagnostic, type UWBlock,
} from '@uwmd/verify';
import { checkAuthority, resolvePolicy, type EditContext } from './editor.js';

interface Edit {
  start: number;
  end: number;
  replacement: string;
  category: 'input' | 'host';
  reason: string;
}
export interface InputPreview {
  readonly ok: true;
  readonly base: string;
  readonly approval: string;
  readonly content: string;
  readonly manifest: readonly Readonly<Edit>[];
  readonly invalidated: readonly string[];
}
type Refusal = {ok:false; diagnostic:Diagnostic};
const previews = new WeakMap<InputPreview,string>();
const bytes = new TextEncoder();
const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const hash = async (s: string) => `sha256:${await sha256BytesHex(bytes.encode(s))}`;
const refusal = (issue: Diagnostic): Refusal => ({ok:false,diagnostic:issue});
const unsafe = (constraint: string) => refusal(diagnostic('PATCH-03','',{constraint}));
const stale = (base: string,current: string) => refusal(diagnostic('PATCH-01','',{base,current}));
const ambiguous = (path: string) => refusal(diagnostic('PATCH-02',path,{candidate_paths:[]}));
function closed(value: unknown, keys: string): value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(' ') === keys && Object.keys(value).length === keys.split(' ').length;
}
function splice(raw: Uint8Array, edits: Edit[], start = 0, end = raw.length) {
  let suffix = '';
  for (const e of [...edits].sort((a,b) => b.start-a.start)) {
    if (e.start < start || e.end > end || e.start > e.end) throw Error('overlap');
    suffix = e.replacement + text.decode(raw.subarray(e.end,end)) + suffix;
    end = e.start;
  }
  return text.decode(raw.subarray(start,end)) + suffix;
}

/** In-memory transaction: only the trusted host supplies authority and time. */
export async function previewInputPatch(source: string, request: unknown, context: EditContext & {now?:string}): Promise<InputPreview | Refusal> {
  try {
    const host = snapshotJSONValue(context);
    const input = snapshotJSONValue(request);
    if (!closed(input,'base ops patch_version') || input.patch_version !== '1' || typeof input.base !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(input.base) || !Array.isArray(input.ops) || !input.ops.length) return unsafe('precondition');
    const base = await hash(source);
    if (input.base !== base) return stale(input.base,base);
    const record = parseExactRecord(source);
    const doc = record.logical;
    if (!assessRecord(doc).valid) return unsafe('validation');
    const roll = doc.sections.rent_roll;
    const direct = roll && typeof roll.lineStart === 'number';
    const block = (direct ? roll : (roll as Record<string,UWBlock> | undefined)?.commercial) as UWBlock | undefined;
    const prefix = `/sections/rent_roll${direct ? '' : '/commercial'}`;
    const rows = block?.content.tenants;
    if (!block || !Array.isArray(rows) || (block.annotation.variant ?? block.content.rent_roll_type) !== 'commercial' || (block.content.rent_roll_type !== undefined && block.content.rent_roll_type !== 'commercial')) return unsafe('unsupported_target');
    const {provenance, lifecycle, integrity} = block.meta;
    const policy = resolvePolicy(provenance.source);
    const actor = parseActorSource(host.source);
    if (!policy || !checkAuthority(host.source,policy).ok || actor.kind === 'invalid' || (actor.kind === 'namespaced' && actor.namespace === 'document') || !host.actor) return unsafe('policy');
    const agent = actor.kind === 'namespaced' && actor.namespace === 'agent';
    if (agent ? !host.agentId || !host.agentVersion : host.agentId || host.agentVersion) return unsafe('policy');
    const revision = lifecycle.revision;
    if (!Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(revision+1) || block.annotation.v !== revision || block.annotation.source !== provenance.source || lifecycle.superseded !== false) return unsafe('precondition');
    const raw = record.bytes;
    const edits: Edit[] = [];
    const seen = new Set<string>();
    const changed = new Map<number,string>();
    for (const op of input.ops) {
      if (!closed(op,'op path revision row test unit value') || op.op !== 'replace_input' || typeof op.path !== 'string' || typeof op.unit !== 'string') return unsafe('unsupported_target');
      const match = /^\/content\/tenants\/(0|[1-9]\d*)\/base_rent_annual$/.exec(op.path.slice(prefix.length));
      if (!op.path.startsWith(prefix) || !match) return unsafe('unsupported_target');
      if (seen.has(op.path)) return unsafe('overlap');
      seen.add(op.path);
      const index = Number(match[1]);
      const row = rows[index];
      if (!row || typeof row !== 'object') return ambiguous(op.path);
      const key = Object.hasOwn(row,'lease_id') ? 'lease_id' : 'tenant_id';
      if (!closed(op.row,key) || typeof row[key] !== 'string' || !row[key].trim() || row[key] !== op.row[key] || rows.filter(r => r?.[key] === row[key]).length !== 1) return ambiguous(op.path);
      const currency = doc.frontmatter.currency_code;
      if (!currency) return unsafe('precondition');
      minorUnits(currency);
      const unit = `${currency}/year`;
      if (unit !== op.unit) return refusal(diagnostic('UNIT-01',op.path,{expected_unit:unit,actual_unit:op.unit}));
      const token = record.decimals[op.path];
      if (!token?.span || revision !== op.revision || ExactDecimal.parse(token.lexeme).canonical !== op.test || typeof op.value !== 'string' || ExactDecimal.parse(op.value).canonical !== op.value) return unsafe('precondition');
      if (op.value === op.test) continue;
      changed.set(index,op.value);
      edits.push({...token.span,replacement:op.value,category:'input',reason:op.path});
    }
    const expected = structuredClone(record.wire);
    const manifest: Edit[] = [];
    if (edits.length) {
      const now = host.now ?? new Date().toISOString();
      if (new Date(now).toISOString() !== now) return unsafe('policy');
      const lines = source.split('\n');
      const start = bytes.encode(`${lines.slice(0,block.lineStart-1).join('\n')}\n`).length;
      const fence = lines[block.lineStart-1]!.replace(/\r$/,'');
      const end = start + bytes.encode(lines.slice(block.lineStart-1,block.lineEnd).join('\n').replace(/\r$/,'')).length;
      const newline = lines[block.lineStart-1]!.endsWith('\r') ? '\r\n' : '\n';
      const supersede = policy.supersede_on_edit || !!integrity?.content_hash;
      function stamp(key: string,value: unknown) {
        const span = record.spans[`${prefix}/content/_meta/${key}`];
        if (!span) throw Error('missing bookkeeping token');
        edits.push({...span,replacement:JSON.stringify(value),category:'host',reason:key});
      }
      stamp('lifecycle/revision',revision+1);
      stamp('provenance/timestamp',now);
      stamp('provenance/source',host.source);
      stamp('provenance/actor',host.actor);
      for (const [key,value] of [['agent_id',host.agentId ?? null],['agent_version',host.agentVersion ?? null],['notes',host.notes ?? null]] as const) {
        if (provenance[key] !== value && (value !== null || provenance[key] !== undefined)) stamp(`provenance/${key}`,value);
      }
      if (integrity?.content_hash) {
        if (await computeBlockHash(block) !== integrity.content_hash) return unsafe('precondition');
        const updated = structuredClone(block);
        for (const [i,value] of changed) (updated.content.tenants as Record<string,unknown>[])[i]!.base_rent_annual = Number(value);
        stamp('integrity/parent_hash',integrity.content_hash);
        stamp('integrity/content_hash',await computeBlockHash(updated));
      }
      for (const [key,value] of Object.entries({source:host.source,ts:now,v:String(revision+1)})) {
        const hits = [...fence.matchAll(new RegExp(`\\s${key}=(\\S+)`,'g'))];
        if (hits.length !== 1) return unsafe('mapping');
        const hit = hits[0]!;
        const pos = start+bytes.encode(fence.slice(0,hit.index+key.length+2)).length;
        edits.push({start:pos,end:pos+bytes.encode(hit[1]).length,replacement:value,category:'host',reason:`annotation/${key}`});
      }
      // Derive the permitted semantic diff independently of byte offsets.
      const sections = expected.sections as Record<string,Record<string,unknown>>;
      const current = (direct ? sections.rent_roll : sections.rent_roll!.commercial) as {
        annotation: Record<string,unknown>; prose?:string;
        content: {tenants:Record<string,unknown>[];_meta:Record<string,Record<string,unknown>>};
      };
      const prior = structuredClone(current);
      Object.assign(current.annotation,{source:host.source,ts:now,v:String(revision+1)});
      (expected.frontmatter as Record<string,unknown>).last_modified = now;
      for (const [i,value] of changed) current.content.tenants[i]!.base_rent_annual = value;
      for (const edit of edits) {
        const [group,key] = edit.reason.split('/');
        if (group && key && ['provenance','lifecycle','integrity'].includes(group)) {
          current.content._meta[group]![key] = group === 'lifecycle' ? edit.replacement : JSON.parse(edit.replacement);
        }
      }
      if (supersede) {
        const history = expected.superseded as Record<string,unknown[]>;
        history.rent_roll ??= [];
        const archive = history.rent_roll;
        const paths = expected.decimal_paths as string[];
        paths.push(...paths.filter(p => p.startsWith(`${prefix}/`)).map(p => `/superseded/rent_roll/${archive.length}${p.slice(prefix.length)}`));
        paths.sort();
        prior.annotation.superseded = true;
        prior.content._meta.lifecycle!.superseded = true;
        archive.push(prior);
        delete current.prose;
        const pos = start+bytes.encode(fence).length;
        if (block.annotation.superseded !== undefined) return unsafe('mapping');
        const span = record.spans[`${prefix}/content/_meta/lifecycle/superseded`];
        if (!span) return unsafe('mapping');
        manifest.push({start:pos,end:pos,replacement:' superseded=true',category:'host',reason:'retire fence'},
          {...span,replacement:'true',category:'host',reason:'retire lifecycle'},
          {start:end,end,replacement:newline+newline+splice(raw,edits,start,end),category:'host',reason:'successor'});
      } else manifest.push(...edits);
      const front = lines.slice(0,lines.findIndex((line,i) => i>0 && /^---\s*$/.test(line))).join('\n');
      const date = /^last_modified:[ \t]*([^\s#]+)/m.exec(front);
      if (!date) return unsafe('mapping');
      const dateStart = bytes.encode(front.slice(0,date.index+date[0].length-date[1].length)).length;
      manifest.push({start:dateStart,end:dateStart+bytes.encode(date[1]).length,replacement:JSON.stringify(now),category:'host',reason:'last_modified'});
    }
    manifest.sort((a,b) => a.start-b.start);
    const content = splice(raw,manifest);
    const candidate = parseExactRecord(content);
    if (canonicalize(expected) !== canonicalize(candidate.wire) || !assessRecord(candidate.logical).valid) return unsafe('validation');
    for (const [i,value] of changed) if (candidate.decimals[`${prefix}/content/tenants/${i}/base_rent_annual`]?.lexeme !== value) return unsafe('validation');
    const invalidated = Object.freeze(edits.length ? ['dependent_checks','signature_status'] : []);
    const approval = await hash(canonicalize({base,manifest,invalidated}));
    const preview = Object.freeze({ok:true as const,base,approval,content,manifest:Object.freeze(manifest.map(e => Object.freeze(e))),invalidated});
    previews.set(preview,source);
    return preview;
  } catch { return unsafe('mapping'); }
}

/** Pure compare-and-swap on a live string. A persistent host must hold its
 * transaction lock across read, compare, write and readback. */
export async function commitInputPatch(live: string, preview: InputPreview, approval: string) {
  if (!previews.has(preview) || approval !== preview.approval) return unsafe('precondition');
  if (live !== previews.get(preview)) return stale(preview.base,await hash(live));
  const content = splice(bytes.encode(live),[...preview.manifest]);
  if (content !== preview.content || !assessRecord(content).valid) return unsafe('validation');
  return {ok:true as const,content,invalidated:preview.invalidated};
}
