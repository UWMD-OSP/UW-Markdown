import { encodeRecord, decodeRecord } from './record-wire.js';
import { buildViews } from './csv-views.js';
import { hasBlockShape } from './block-kind.js';
// RFC 0089 normalized mapping promoted from reviewed candidate.
import * as zipReader from './zip-safety.js';
import { check, object, put, readJSON, jcs, sha, esc, arrays, descriptors, validateModel, stamp, VERSION, REPRESENTATION } from './carrier-values.js';

export const DOC = ['envelope_version', 'format_version', 'generated_at_json', 'generator_json', 'semantic_digest', 'deal_id_json', 'deal_name_json', 'extra_json', 'empty_collections_json', 'decimal_paths_json'];
export const BLOCK = ['block_ref', 'collection', 'section_json', 'variant_json', 'ordinal', 'state', 'extension_mode'];
export const VALUE = ['block_ref', 'scope', 'pointer', 'json_type', 'value_json'];
export const PROSE = ['prose_ref', 'scope', 'block_ref', 'prose_json'];
export const FLAT = ['pointer', 'json_type', 'value_json'];
const REQUIRED = ['document.csv', 'frontmatter.csv', 'blocks.csv', 'block_values.csv', 'prose.csv'];
const SCOPES = ['annotation', 'meta', 'content', 'block-extra'];
const RESERVED = ['decimal_paths', 'envelope_version', 'format_version', 'generated_at', 'generator', 'semantic_digest', 'frontmatter', 'sections', ...arrays, 'extensions', 'superseded'];
export const utf8 = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
export const writeCSV = (rows: unknown[][]) => `${rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n')}\r\n`;

export function readCSV(text: string, header: string[]): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let at = 0; let quoted = false; let closed = false;
  while (at < text.length) {
    const c = text[at++];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[at] === '"') { cell += '"'; at++; }
      else { quoted = false; closed = true; }
      continue;
    }
    if (c === '"') { check(cell === '' && !closed, 'CSV quote'); quoted = true; continue; }
    if (c === ',' || c === '\r' || c === '\n') {
      check(c !== '\r' || text[at++] === '\n', 'CSV CRLF'); row.push(cell); cell = ''; closed = false;
      if (c !== ',') { rows.push(row); row = []; }
      continue;
    }
    check(!closed, 'CSV text after quoted cell'); cell += c;
  }
  check(!quoted, 'CSV unterminated quoted cell');
  if (cell !== '' || closed || row.length) { row.push(cell); rows.push(row); }
  check(jcs(rows[0]) === jcs(header) && rows.every(item => item.length === header.length), 'CSV header/width');
  return rows.slice(1);
}

function parts(pointer: string): string[] {
  if (pointer === '') return [];
  check(pointer.startsWith('/'), 'CSV pointer');
  return pointer.slice(1).split('/').map(segment => {
    check(!/~(?![01])/.test(segment), 'CSV pointer escape');
    const key = segment.replaceAll('~1', '/').replaceAll('~0', '~');
    check(esc(key) === segment, 'CSV pointer alias'); return key;
  });
}
const kind = (value: any) => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
export function flatten(value: any, pointer = ''): string[][] {
  const type = kind(value);
  const rows = [[pointer, type, jcs(type === 'object' ? {} : type === 'array' ? [] : value)]];
  if (type === 'array') value.forEach((child: any, index: number) => { for (const row of flatten(child, `${pointer}/${index}`)) rows.push(row); });
  if (type === 'object') for (const key of Object.keys(value).sort()) for (const row of flatten(value[key], `${pointer}/${esc(key)}`)) rows.push(row);
  return rows;
}
export function unflatten(rows: string[][]): any {
  type Node = {keys: string[]; type: string; value: any};
  const nodes = new Map<string, Node>();
  const childrenByParent = new Map<string, Node[]>();
  for (const [pointer, type, token] of rows) {
    const keys = parts(pointer); const id = jcs(keys);
    check(!nodes.has(id), 'CSV duplicate decoded path');
    const value = readJSON(token); check(kind(value) === type, 'CSV node type');
    check((type !== 'object' && type !== 'array') || Object.keys(value).length === 0, 'CSV hidden container values');
    const node = { keys, type, value }; nodes.set(id, node);
    if (keys.length) {
      const parent = jcs(keys.slice(0, -1));
      const children = childrenByParent.get(parent) ?? [];
      children.push(node); childrenByParent.set(parent, children);
    }
  }
  let visited = 0;
  function build(keys: string[]): any {
    const node = nodes.get(jcs(keys)); check(node, 'CSV missing parent/root'); visited++;
    const children = childrenByParent.get(jcs(keys)) ?? [];
    if (node.type !== 'object' && node.type !== 'array') { check(children.length === 0, 'CSV scalar children'); return node.value; }
    const out: any = node.type === 'array' ? [] : {};
    if (node.type === 'array') children.sort((a, b) => Number(a.keys.at(-1)) - Number(b.keys.at(-1)));
    children.forEach((child, index) => {
      const key = child.keys.at(-1);
      if (node.type === 'array') { check(key === String(index), 'CSV array index gap/alias'); out.push(build(child.keys)); }
      else put(out, key!, build(child.keys));
    });
    return out;
  }
  const value = build([]); check(visited === nodes.size, 'CSV orphan node'); return value;
}

function emptySlots(model: any) {
  return Object.keys(model.superseded).filter(id => model.superseded[id].length === 0)
    .map(id => ({ path: `/superseded/${esc(id)}`, kind: 'array' })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
export async function encodeCSV(input: import('./envelope.js').UWDocumentEnvelope) {
  const model = encodeRecord(await stamp(input)) as Record<string,any>;
  const rows = descriptors(model);
  const extra = Object.fromEntries(Object.entries(model).filter(([key]) => !RESERVED.includes(key)));
  const files: Record<string, string> = {};
  files['document.csv'] = writeCSV([DOC, [model.envelope_version, model.format_version,
    jcs(model.generated_at ?? null), jcs(model.generator ?? null), model.semantic_digest,
    jcs(model.frontmatter.deal_id), jcs(model.frontmatter.deal_name), jcs(extra), jcs(emptySlots(model)), jcs(model.decimal_paths)]]);
  files['frontmatter.csv'] = writeCSV([FLAT, ...flatten(model.frontmatter)]);
  files['blocks.csv'] = writeCSV([BLOCK, ...rows.map(row => [row.ref, row.collection, jcs(row.section), jcs(row.variant), row.ordinal ?? '', row.state, row.mode])]);
  const values = [VALUE]; const prose = [PROSE];
  for (const row of rows) {
    const { _meta, ...content } = row.block.content;
    const extra = Object.fromEntries(Object.entries(row.block).filter(([key]) => !['annotation', 'content', 'prose'].includes(key)));
    const scopes: Record<string, any> = { annotation: row.block.annotation, meta: _meta, content, 'block-extra': extra };
    for (const scope of SCOPES) for (const value of flatten(scopes[scope])) values.push([row.ref, scope, ...value]);
    if (Object.hasOwn(row.block, 'prose')) prose.push([`${row.ref}/prose`, 'block', row.ref, jcs(row.block.prose)]);
  }
  files['block_values.csv'] = writeCSV(values); files['prose.csv'] = writeCSV(prose);
  const views = buildViews(model as import('./envelope.js').UWDocumentEnvelope);
  for (const view of views) files[view.path] = view.csv;
  const manifest = { bundle_version: REPRESENTATION, envelope_version: VERSION, format_version: model.format_version,
    canonicalization_version: VERSION, semantic_digest: model.semantic_digest, normalized_value_encoding: 'canonical-json', csv_dialect: 'rfc4180',
    files: await Promise.all(Object.keys(files).sort().map(async path => ({ path, media_type: 'text/csv; charset=utf-8', sha256: await sha(new TextEncoder().encode(files[path])), bytes: new TextEncoder().encode(files[path]).byteLength, fidelity: path.startsWith('views/') ? 'view' : 'model', ...(path.startsWith('views/') ? {profile: views.find(view => view.path === path)!.profile} : {}) }))), views: views.map(view => ({path: view.path, profile: view.profile, fidelity: 'view', source_sections: view.sourceSections, column_schema_version: '1.0.0', spreadsheet_safety: 'apostrophe-prefix'})) };
  files['manifest.json'] = JSON.stringify(manifest);
  return files;
}

export async function decodeCSV(input: Record<string, string | Uint8Array>, options: import('./uwcsv.js').UWCSVDecodeOptions = {}) {
  const files = Object.fromEntries(Object.entries(input).map(([path, value]) => [path, typeof value === 'string' ? new TextEncoder().encode(value) : value]));
  check(Object.keys(files).length <= (options.maxFiles ?? 100) && Object.keys(files).every(zipReader.isSafeZipPath), 'CSV file/path limit');
  check(Object.values(files).reduce((sum, bytes) => sum + bytes.byteLength, 0) <= (options.maxUncompressedBytes ?? 200 * 1024 * 1024), 'CSV size limit');
  const manifest = readJSON(utf8(files['manifest.json']));
  check(manifest.bundle_version === REPRESENTATION && manifest.envelope_version === VERSION && manifest.canonicalization_version === VERSION, 'CSV supported regime');
  check(manifest.normalized_value_encoding === 'canonical-json' && manifest.csv_dialect === 'rfc4180' && Array.isArray(manifest.views), 'CSV manifest encoding');
  const listed = new Set();
  for (const entry of manifest.files) {
    check(typeof entry.path === 'string' && !listed.has(entry.path), 'CSV inventory duplicate'); listed.add(entry.path);
    const bytes = files[entry.path]; check(bytes && bytes.length === entry.bytes, 'CSV raw byte count');
    check(await sha(bytes) === entry.sha256, 'CSV raw byte hash');
    if (!REQUIRED.includes(entry.path)) check(entry.fidelity === 'view' && manifest.views.some((view: any) => view.path === entry.path), 'CSV unbound model file');
    else check(entry.fidelity === 'model', 'CSV model/view substitution');
  }
  check(REQUIRED.every(path => listed.has(path)) && Object.keys(files).every(path => path === 'manifest.json' || listed.has(path)), 'CSV inventory membership');
  const decoded = Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, utf8(bytes)]));
  const table = (path: string, header: string[]) => readCSV(decoded[path], header);
  const documents = table('document.csv', DOC); check(documents.length === 1, 'CSV document cardinality');
  const doc = documents[0]; const extra = readJSON(doc[7]);
  check(object(extra) && Object.keys(extra).every(key => !RESERVED.includes(key)), 'CSV outer overlap');
  const model: any = { ...extra, decimal_paths: readJSON(doc[9]), envelope_version: doc[0], format_version: doc[1], semantic_digest: doc[4], frontmatter: unflatten(table('frontmatter.csv', FLAT)),
    sections: {}, pipeline_log: [], custom_calculations: [], custom_scenarios: [], extensions: {}, superseded: {} };
  const generated = readJSON(doc[2]); const generator = readJSON(doc[3]);
  if (generated !== null) model.generated_at = generated;
  if (generator !== null) model.generator = generator;
  check(jcs(readJSON(doc[5])) === jcs(model.frontmatter.deal_id) && jcs(readJSON(doc[6])) === jcs(model.frontmatter.deal_name), 'CSV frontmatter echoes');
  const empty = readJSON(doc[8]); check(Array.isArray(empty), 'CSV empty slots');
  const emptyAddresses: string[][] = [];
  let previous = '';
  for (const record of empty) {
    check(object(record) && Object.keys(record).sort().join(',') === 'kind,path' && record.path > previous, 'CSV empty descriptor order/shape'); previous = record.path;
    const path = parts(record.path); check(path.length === 2 && ['sections', 'superseded'].includes(path[0]), 'CSV empty descriptor location');
    emptyAddresses.push(path);
    check(record.kind === (path[0] === 'sections' ? 'object' : 'array'), 'CSV empty descriptor kind');
    put(model[path[0]], path[1], record.kind === 'array' ? [] : {});
  }
  const valueRows = new Map<string, string[][]>();
  for (const [ref, scope, ...value] of table('block_values.csv', VALUE)) {
    check(SCOPES.includes(scope), 'CSV unknown scope'); parts(ref);
    const key = `${ref}\0${scope}`; if (!valueRows.has(key)) valueRows.set(key, []); valueRows.get(key)!.push(value);
  }
  const prose = new Map();
  for (const [ref, scope, block, token] of table('prose.csv', PROSE)) {
    check(scope === 'block' && ref === `${block}/prose` && !prose.has(block), 'CSV prose descriptor');
    const value = readJSON(token); check(typeof value === 'string', 'CSV prose type'); prose.set(block, value);
  }
  const seen = new Set(); const received: string[][] = [];
  const append = (parent: any[], index: string, block: any) => { check(String(parent.length) === index, 'CSV block ordinal gap/alias'); parent.push(block); };
  const rank = new Map(['sections', ...arrays, 'extensions', 'superseded'].map((key, index) => [key, index]));
  const sourceRows = table('blocks.csv', BLOCK).map(row => {
    const section = readJSON(row[2]); const variant = readJSON(row[3]);
    check(typeof section === 'string' && (variant === null || typeof variant === 'string'), 'CSV descriptor identities');
    check(row[4] === '' || /^(?:0|[1-9][0-9]*)$/.test(row[4]), 'CSV canonical ordinal');
    return { row, section };
  }).sort((a, b) => {
    const collection = (rank.get(a.row[1]) ?? 99) - (rank.get(b.row[1]) ?? 99);
    if (collection) return collection;
    if (!arrays.includes(a.row[1]) && a.section !== b.section) return a.section < b.section ? -1 : 1;
    const ordinal = Number(a.row[4] || -1) - Number(b.row[4] || -1);
    return ordinal || (a.row[0] < b.row[0] ? -1 : a.row[0] > b.row[0] ? 1 : 0);
  });
  for (const { row } of sourceRows) {
    const [ref, collection, sectionToken, variantToken, ordinal, state, mode] = row;
    check(!seen.has(ref), 'CSV duplicate block'); seen.add(ref);
    const section = readJSON(sectionToken); const variant = readJSON(variantToken);
    check(typeof section === 'string' && (variant === null || typeof variant === 'string'), 'CSV identity types');
    const path = parts(ref);
    check(!emptyAddresses.some(empty => empty.length <= path.length && empty.every((part, index) => part === path[index])), 'CSV empty/nonempty overlap');
    const values: Record<string, any> = {};
    for (const scope of SCOPES) {
      const key = `${ref}\0${scope}`; check(valueRows.has(key), 'CSV missing scope');
      values[scope] = unflatten(valueRows.get(key)!); valueRows.delete(key);
      check(object(values[scope]), 'CSV scope root type');
    }
    check(!Object.hasOwn(values.content, '_meta') && !['annotation', 'content', 'prose'].some(key => Object.hasOwn(values['block-extra'], key)), 'CSV block reserved overlap');
    const block = { ...values['block-extra'], annotation: values.annotation, content: { _meta: values.meta, ...values.content } };
    if (prose.has(ref)) { block.prose = prose.get(ref); prose.delete(ref); }
    check(state === (collection === 'superseded' ? 'superseded' : 'current'), 'CSV state');
    if (collection !== 'extensions') check(mode === '', 'CSV extension mode outside extensions');
    if (collection === 'sections') {
      check(ordinal === '' && path[0] === collection && path[1] === section && [2, 3].includes(path.length), 'CSV section descriptor');
      if (path.length === 2) { check(!Object.hasOwn(model.sections, section), 'CSV section overlap'); put(model.sections, section, block); }
      else {
        check(path[2] === variant, 'CSV section variant');
        if (!Object.hasOwn(model.sections, section)) put(model.sections, section, {});
        check(object(model.sections[section]) && !hasBlockShape(model.sections[section]) && !Object.hasOwn(model.sections[section], variant), 'CSV section collision');
        put(model.sections[section], variant, block);
      }
    } else if (arrays.includes(collection)) {
      check(path.join('/') === `${collection}/${ordinal}` && variant === null, 'CSV append descriptor'); append(model[collection], ordinal, block);
    } else if (collection === 'superseded') {
      check(path.length === 3 && path[0] === collection && path[1] === section && path[2] === ordinal && variant === null, 'CSV history descriptor');
      if (!Object.hasOwn(model.superseded, section)) put(model.superseded, section, []);
      check(!empty.some((record: any) => record.path === `/superseded/${esc(section)}`), 'CSV empty/nonempty overlap'); append(model.superseded[section], ordinal, block);
    } else {
      check(collection === 'extensions' && path[0] === collection && path[1] === section, 'CSV collection');
      if (mode === 'single') {
        check(path.length === 3 && path[2] === 'block' && ordinal === '' && !Object.hasOwn(model.extensions, section), 'CSV single descriptor');
        check(variant === (block.annotation.variant ?? null), 'CSV single identity'); put(model.extensions, section, { mode, block });
      } else {
        check(mode === 'variants' && path.length === 5 && path[2] === 'blocks' && path[3] === ordinal && path[4] === 'block', 'CSV variants descriptor');
        if (!Object.hasOwn(model.extensions, section)) put(model.extensions, section, { mode, blocks: [] });
        check(model.extensions[section].mode === mode, 'CSV extension mode collision'); append(model.extensions[section].blocks, ordinal, { variant, block });
      }
    }
    received.push([ref, collection, jcs(section), jcs(variant), ordinal, state, mode]);
  }
  check(valueRows.size === 0 && prose.size === 0, 'CSV unused rows');
  // Complete carrier/descriptor grammar precedes received semantic commitments.
  check(jcs(model.decimal_paths) === doc[9], 'CSV canonical decimal index');
  const logical = decodeRecord(model);
  await validateModel(logical, false);
  const expected = descriptors(logical).map(row => [row.ref, row.collection, jcs(row.section), jcs(row.variant), String(row.ordinal ?? ''), row.state, row.mode]);
  const byRef = (a: string[], b: string[]) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  check(jcs(received.sort(byRef)) === jcs(expected.sort(byRef)), 'CSV descriptor agreement');
  check(manifest.semantic_digest === model.semantic_digest && manifest.format_version === model.format_version, 'CSV manifest/model identity');
  return validateModel(logical, true);
}

