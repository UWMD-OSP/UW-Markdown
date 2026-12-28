// The seeded random source and the editable model of one structured document.
import { cloneTree, parseTree, writeTree } from './jsontree.mjs';

/** A small deterministic generator (32-bit state mix); same seed, same stream. */
export function rng(seed, stream = 0) {
  let a = (Math.imul(seed >>> 0, 0x9e3779b1) ^ Math.imul((stream >>> 0) + 0x85ebca6b, 0xc2b2ae35)) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 4; i++) next();
  const api = {
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) { const j = api.int(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
      return out;
    },
  };
  return api;
}

const FENCE = /^```json uw:section=/;

/** Split a structured document into front matter lines, prose and section blocks. */
export function parseDocument(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines[0] !== '---') throw new Error('a template must open with front matter');
  const end = lines.indexOf('---', 1);
  const model = { bom: false, eol: '\n', fm: lines.slice(1, end), body: [], finalNewline: text.endsWith('\n') };
  let prose = [];
  const flush = () => { if (prose.length) model.body.push({ kind: 'prose', text: prose.join('\n') }); prose = []; };
  const rest = lines.slice(end + 1);
  if (model.finalNewline) rest.pop();
  for (let i = 0; i < rest.length; i++) {
    if (!FENCE.test(rest[i])) { prose.push(rest[i]); continue; }
    const close = rest.indexOf('```', i + 1);
    if (close < 0) throw new Error('unclosed block in a template');
    flush();
    model.body.push({ kind: 'block', info: rest[i].slice(3), tree: parseTree(rest.slice(i + 1, close).join('\n')), indent: 2, colon: ': ', close: '```' });
    i = close;
  }
  flush();
  return model;
}

export const sectionOf = (block) => /uw:section=(\S+)/.exec(block.info)?.[1];

export function cloneDocument(model) {
  return { ...model, fm: [...model.fm], body: model.body.map((item) => item.kind === 'block' ? { ...item, tree: cloneTree(item.tree) } : { ...item }) };
}

/** The exact text of a model. Byte-level oddities live in the model, so this is the only writer. */
export function renderDocument(model) {
  const eol = model.eol;
  const out = ['---', ...model.fm, '---'];
  for (const item of model.body) {
    if (item.kind === 'prose') out.push(...item.text.split('\n'));
    else {
      out.push(`\`\`\`${item.info}`);
      out.push(...(item.raw ?? writeTree(item.tree, { indent: item.indent, colon: item.colon, eol: '\n' })).split('\n'));
      if (item.close !== null) out.push(item.close);
    }
  }
  const text = model.mixedEol ? out.map((line, index) => line + (index === out.length - 1 ? '' : index % 2 ? '\r\n' : '\n')).join('') : out.join(eol);
  return (model.bom ? '\uFEFF' : '') + text + (model.finalNewline ? eol : '');
}

/** Text to bytes. `model.inject` ({at: 0..1, bytes: [...]}) places bytes that are not text. */
export function documentBytes(model) {
  const bytes = Buffer.from(renderDocument(model), 'utf8');
  if (!model.inject) return bytes;
  const at = Math.floor(model.inject.at * bytes.length);
  return Buffer.concat([bytes.subarray(0, at), Buffer.from(model.inject.bytes), bytes.subarray(at)]);
}
