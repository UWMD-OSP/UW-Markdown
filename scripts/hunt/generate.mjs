// Seeded documents for the twelve property classes.
//
// A document starts from the tracked example of its class (a valid record with
// made-up figures), receives changes that must not move any verdict (member
// order, spacing, line endings, prose, notes, retired history), and then, for
// a mutant, one to three small changes that may. Nothing here computes a
// financial figure: a changed figure is a spelling or a fixed constant.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { arr, cloneTree, lit, member, num, obj, rawToken, removeSlot, replaceSlot, slots, str, writeTree } from './jsontree.mjs';
import { cloneDocument, documentBytes, parseDocument, rng, sectionOf } from './model.mjs';

export const CLASSES = ['multifamily', 'office', 'retail', 'industrial', 'self_storage', 'hospitality', 'mixed_use',
  'senior_housing', 'student_housing', 'land', 'data_center', 'manufactured_housing'];

/** One template per class: the smallest tracked example that declares it. */
export function loadTemplates(root) {
  const directory = join(root, 'examples');
  const templates = new Map();
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.uwx.md')).sort()) {
    const text = readFileSync(join(directory, file), 'utf8');
    const assetClass = /^asset_class:\s*"?([a-z_]+)"?\s*$/m.exec(text)?.[1];
    if (!CLASSES.includes(assetClass)) continue;
    const known = templates.get(assetClass);
    if (!known || text.length < known.text.length) templates.set(assetClass, { assetClass, file: `examples/${file}`, text, model: parseDocument(text) });
  }
  const missing = CLASSES.filter((name) => !templates.has(name));
  if (missing.length) throw new Error(`no template for: ${missing.join(', ')}`);
  return CLASSES.map((name) => templates.get(name));
}

// ── Shared helpers ───────────────────────────────────────────────────────────

const WORDS = ['Cedar Hollow', 'Åker Yard', 'naïve café', 'Cafe\u0301 Row', '東の庭', 'Ωmega Park', 'Straße 9', 'İlk Gate',
  'plain words', 'a second look', '𝒜 court 🏢', 'مرفأ', 'x'.repeat(40), 'tab\there', 'quote " and \\ slash', 'line one\nline two'];
const blocks = (model) => model.body.filter((item) => item.kind === 'block');
const pathText = (block, path) => `/${sectionOf(block)}/${path.join('/')}`;
const inMeta = (slot) => slot.path[0] === '_meta';
const decimalsOf = (raw) => /^-?\d+\.(\d+)$/.exec(raw)?.[1].length ?? (/^-?\d+$/.test(raw) ? 0 : null);

/** A slot of a random block; content is preferred over metadata three times in four. */
function pickSlot(model, r, accept) {
  const list = r.shuffle(blocks(model));
  const wantMeta = r.chance(0.25);
  for (const pass of [0, 1]) {
    for (const block of list) {
      const all = slots(block.tree).filter((slot) => accept(slot) && (pass === 1 || inMeta(slot) === wantMeta));
      if (all.length) return { block, slot: r.pick(all) };
    }
  }
  return null;
}
const isNumber = (slot) => slot.node.t === 'n';
const isString = (slot) => slot.node.t === 's' && slot.node.v !== undefined;
const isDate = (slot) => isString(slot) && /^\d{4}-\d{2}-\d{2}/.test(slot.node.v);
const any = () => true;

/** Move the decimal point of a plain decimal spelling by `shift` places, exactly. */
export function shiftDecimal(raw, shift) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return null;
  let [, sign, whole, fraction = ''] = match;
  if (shift === 0) return raw;
  if (shift > 0) { fraction = fraction.padEnd(shift, '0'); whole += fraction.slice(0, shift); fraction = fraction.slice(shift); }
  else { whole = whole.padStart(-shift + 1, '0'); fraction = whole.slice(shift) + fraction; whole = whole.slice(0, shift); }
  whole = whole.replace(/^0+(?=\d)/, '');
  return sign + whole + (fraction ? `.${fraction}` : '');
}

/** Add `units` of the last stated decimal place to a plain decimal spelling, exactly. */
export const bumpLastPlace = (raw, units) => bumpAtPlace(raw, units, decimalsOf(raw));

/** Add `units` of decimal place `place` (0 = ones, 2 = hundredths) to a plain decimal spelling, exactly. */
export function bumpAtPlace(raw, units, place) {
  const places = decimalsOf(raw);
  if (places === null || place === null || place > places || place < 0) return null;
  const scaled = BigInt(shiftDecimal(raw, places)) + BigInt(units) * 10n ** BigInt(places - place);
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(places + 1, '0');
  return (negative ? '-' : '') + (places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits);
}

// Front matter is kept as lines. A group is a top-level member with its nested lines.
function fmGroups(fm) {
  const groups = [];
  fm.forEach((line, index) => {
    if (/^[A-Za-z_][\w]*:/.test(line)) groups.push({ start: index, end: index + 1, key: line.slice(0, line.indexOf(':')) });
    else if (groups.length && line.trim() !== '') groups[groups.length - 1].end = index + 1;
  });
  return groups;
}
const FM_SCALAR = /^(\s*(?:- )?[A-Za-z_][\w]*:)(\s*)(\S.*)$/;
function pickFmScalar(model, r, accept = any) {
  const candidates = model.fm.map((line, index) => ({ index, match: FM_SCALAR.exec(line) })).filter((entry) => entry.match && accept(entry.match[3]));
  return candidates.length ? r.pick(candidates) : null;
}
const setFm = (model, entry, value) => { model.fm[entry.index] = `${entry.match[1]}${entry.match[2] || ' '}${value}`; };

// ── Changes that must not move a verdict ─────────────────────────────────────

const TRANSFORMS = {
  member_order(model, r) {
    // Format §2.4 wants `_meta` stated first; every other member may come in any order.
    for (const block of blocks(model)) for (const slot of [{ node: block.tree }, ...slots(block.tree)]) {
      if (slot.node.t !== 'o' || !r.chance(0.5)) continue;
      const shuffled = r.shuffle(slot.node.e);
      slot.node.e = [...shuffled.filter(([key]) => key === '_meta'), ...shuffled.filter(([key]) => key !== '_meta')];
    }
    return 'member order shuffled';
  },
  spacing(model, r) {
    for (const block of blocks(model)) { block.indent = r.pick([0, 1, 2, 4, 8]); block.colon = r.pick([': ', ':', ' : ', ':  ']); }
    return 'payload spacing changed';
  },
  line_endings(model) { model.eol = '\r\n'; return 'CRLF line endings'; },
  prose(model, r) {
    const prose = model.body.filter((item) => item.kind === 'prose');
    for (const item of prose) if (r.chance(0.5)) item.text += `\n\n${r.pick(WORDS).replace(/\n/g, ' ')} — ${r.pick(WORDS).replace(/\n/g, ' ')}.\n`;
    return 'prose extended';
  },
  notes(model, r) {
    let count = 0;
    for (const block of blocks(model)) for (const slot of slots(block.tree))
      if ((slot.key === '_notes' || slot.key === 'notes') && slot.node.t === 's' && r.chance(0.7)) { replaceSlot(slot, str(`${r.pick(WORDS)} / ${r.pick(WORDS)}`)); count++; }
    return count ? `${count} notes rewritten` : null;
  },
  final_newlines(model, r) {
    if (r.chance(0.5)) model.finalNewline = !model.finalNewline;
    else model.body.push({ kind: 'prose', text: '\n'.repeat(r.int(3)) });
    return 'trailing newlines changed';
  },
  retired_history(model, r) {
    // Format §2.7: the earlier block of a section stays in the file, marked superseded.
    const candidates = blocks(model).filter((block) => !/\b(?:variant|superseded)=/.test(block.info) && /\bv=1\b/.test(block.info)
      && member(member(member(block.tree, '_meta'), 'lifecycle'), 'revision')?.raw === '1' && sectionOf(block) !== 'pipeline_log');
    if (!candidates.length) return null;
    const current = r.pick(candidates);
    const prior = { ...current, tree: cloneTree(current.tree), info: current.info.replace(/(uw:section=\S+)/, '$1 superseded=true') };
    const lifecycle = (tree) => member(member(tree, '_meta'), 'lifecycle');
    lifecycle(prior.tree).e = lifecycle(prior.tree).e.map(([key, value]) => key === 'superseded' ? [key, lit(true)] : [key, value]);
    lifecycle(current.tree).e = lifecycle(current.tree).e.map(([key, value]) => key === 'revision' ? [key, num(2)] : [key, value]);
    current.info = current.info.replace(/\bv=1\b/, 'v=2');
    model.body.splice(model.body.indexOf(current), 0, prior, { kind: 'prose', text: '' });
    return `retired history added to ${sectionOf(current)}`;
  },
};
export const TRANSFORM_NAMES = Object.keys(TRANSFORMS);

// ── Small changes that may move a verdict ────────────────────────────────────

const BOUNDARIES = ['0', '1', '-1', '0.0', '-0', '-0.0', '1.0', '0.9999', '1.0001', '100', '9007199254740991', '9007199254740992',
  '9007199254740993', '1e21', '0.5', '0.05', '99999999999', '2147483648', '1e-7', '0.000001'];
const EXTREMES = ['1e308', '1.7976931348623157e308', '1.7976931348623159e308', '1e309', '-1e309', '5e-324', '2e-324', '1e-320', '1e-400',
  '123456789012345678901234567890', '0.1000000000000000055511151231257827', '0.30000000000000004', '1.005', '1E5', '1e+5',
  '4.35', '2.675', `0.${'0'.repeat(30)}1`, `1${'0'.repeat(40)}`, `1.${'9'.repeat(25)}`, '8.5e-5', '1.0e2'];
const DATES = ['2027-02-30', '2027-02-29', '2028-02-29', '9999-12-31', '0000-01-01', '2027-1-5', '2027-13-01', '2027-00-10',
  '2027-01-01T00:00:00+14:00', '2027-01-01T00:00:00-00:00', '2027-01-01t00:00:00z', '2027-01-01T23:59:60Z', '2027-01-01T24:00:00Z',
  '2027-01-01T00:00:00.123456789Z', '2027-01-01T00:00:00', '2027-01-01 00:00:00Z', '20270101', '2027-W01-1', '01/02/2027',
  '2027-01-01T00:00Z', '+002027-01-01', '2027-06-31', '1900-02-29', '2000-02-29', ' 2027-01-01', '2027-01-01Z', '２０２７-01-01'];
const UNICODE = ['\u0301', '\u200d', '\u200b', '\u202e', '\ufeff', '\u00a0', ' ', '\t', '🏢', '\u2028', '\u0085', 'İ', 'ı', 'ß', '\ufb01', '\u0000', '\u001f', '\ud83d'];
const FM_SCALARS = ['~', 'null', 'Null', 'NULL', '""', "''", 'true', 'True', 'yes', 'no', 'on', '0x1F', '0o17', '017', '1_000_000', '.inf', '-.inf',
  '.nan', '1e3', '+5', '5.', '.5', '2026-08-21', '2026-08-21T09:00:00Z', '"0.0542"', "'0.0542'", '0.0542 # stated', '!!str 5', '&a 5', '*a',
  '[1, 2]', '{a: 1}', '|', '>', '- item', '"unterminated', '@reserved', '`tick`', '%percent', '5 %', '1,000', '$5', '"\\u00e9"', "'it''s'",
  'multi word value', '"a: b"', 'a: b', '? x', '<<', '=', '0.0542\t', '1e400', '-0', '0b101', '12:30:00', '1__0', '"\\x41"', '"tab\\there"'];

const wrongType = (node, r) => {
  const options = node.t === 'n' ? [str(node.raw), lit(true), obj(), arr([cloneTree(node)]), obj([['value', cloneTree(node)]])]
    : node.t === 's' ? [num(r.pick(['0', '1', '42'])), lit(false), arr([cloneTree(node)]), obj()]
      : node.t === 'l' ? [str(String(node.v)), num('0'), obj(), arr()]
        : node.t === 'o' ? [arr(node.e.map((entry) => cloneTree(entry[1]))), str('object'), num('1'), arr([cloneTree(node)])]
          : node.t === 'r' ? [str(node.raw), lit(true), obj(), arr()] // an earlier mutation left a token that is not JSON
          : [obj(node.e.map((entry, index) => [String(index), cloneTree(entry)])), str('list'), num(String(node.e.length)), node.e[0] ? cloneTree(node.e[0]) : lit(null)];
  return r.pick(options);
};

const MUTATIONS = {
  missing(model, r) {
    const kind = r.int(10);
    if (kind === 0) {
      const block = r.pick(blocks(model));
      model.body.splice(model.body.indexOf(block), 1);
      return `section ${sectionOf(block)} removed`;
    }
    if (kind <= 2) {
      const group = r.pick(fmGroups(model.fm));
      if (r.chance(0.5) || group.end - group.start === 1) { model.fm.splice(group.start, group.end - group.start); return `front matter ${group.key} removed`; }
      const line = group.start + 1 + r.int(group.end - group.start - 1);
      const [removed] = model.fm.splice(line, 1);
      return `front matter line removed: ${removed.trim()}`;
    }
    const target = pickSlot(model, r, any);
    removeSlot(target.slot);
    return `${pathText(target.block, target.slot.path)} removed`;
  },
  null(model, r) {
    if (r.chance(0.2)) {
      const entry = pickFmScalar(model, r);
      setFm(model, entry, r.pick(['null', '~', '']));
      return `front matter ${entry.match[1].trim()} made null`;
    }
    const target = pickSlot(model, r, (slot) => !(slot.node.t === 'l' && slot.node.v === null));
    replaceSlot(target.slot, lit(null));
    return `${pathText(target.block, target.slot.path)} made null`;
  },
  wrong_type(model, r) {
    if (r.chance(0.2)) {
      const entry = pickFmScalar(model, r);
      const value = entry.match[3];
      setFm(model, entry, /^-?\d/.test(value) ? r.pick([`"${value}"`, 'true', '[]', '{}']) : r.pick(['5', 'false', '[]', '{}', '3.5']));
      return `front matter ${entry.match[1].trim()} given another type`;
    }
    const target = pickSlot(model, r, any);
    replaceSlot(target.slot, wrongType(target.slot.node, r));
    return `${pathText(target.block, target.slot.path)} given another type`;
  },
  other_unit(model, r) {
    const shift = r.pick([2, -2, 3, -3, 1, -1, 6]);
    if (r.chance(0.25)) {
      const entry = pickFmScalar(model, r, (value) => /^-?\d+(\.\d+)?$/.test(value));
      if (!entry) return null;
      setFm(model, entry, shiftDecimal(entry.match[3], shift));
      return `front matter ${entry.match[1].trim()} in another unit (decimal point moved ${shift})`;
    }
    const target = pickSlot(model, r, (slot) => isNumber(slot) && shiftDecimal(slot.node.raw, 1) !== null);
    if (!target) return null;
    replaceSlot(target.slot, num(shiftDecimal(target.slot.node.raw, shift)));
    return `${pathText(target.block, target.slot.path)} in another unit (decimal point moved ${shift})`;
  },
  sign(model, r) {
    if (r.chance(0.2)) {
      const entry = pickFmScalar(model, r, (value) => /^\d+(\.\d+)?$/.test(value));
      if (!entry) return null;
      setFm(model, entry, `-${entry.match[3]}`);
      return `front matter ${entry.match[1].trim()} negated`;
    }
    const target = pickSlot(model, r, isNumber);
    if (!target) return null;
    const raw = target.slot.node.raw;
    replaceSlot(target.slot, num(raw.startsWith('-') ? raw.slice(1) : `-${raw}`));
    return `${pathText(target.block, target.slot.path)} negated`;
  },
  boundary(model, r) {
    const value = r.pick(BOUNDARIES);
    if (r.chance(0.2)) {
      const entry = pickFmScalar(model, r, (text) => /^-?\d/.test(text));
      if (!entry) return null;
      setFm(model, entry, value);
      return `front matter ${entry.match[1].trim()} set to ${value}`;
    }
    const target = pickSlot(model, r, isNumber);
    if (!target) return null;
    replaceSlot(target.slot, num(value));
    return `${pathText(target.block, target.slot.path)} set to ${value}`;
  },
  rounding_tie(model, r) {
    // Stay exact: only spellings change. A tie is one more digit, a 5, after the stated places.
    const fromFm = r.chance(0.3);
    const entry = fromFm ? pickFmScalar(model, r, (value) => /^-?\d+\.\d+$/.test(value)) : null;
    const target = entry ? null : pickSlot(model, r, (slot) => isNumber(slot) && /^-?\d+\.\d+$/.test(slot.node.raw))
      ?? pickSlot(model, r, (slot) => isNumber(slot) && decimalsOf(slot.node.raw) !== null);
    if (!entry && !target) return null;
    const raw = entry ? entry.match[3] : target.slot.node.raw;
    const places = decimalsOf(raw);
    const next = r.pick([
      () => `${raw}${places ? '' : '.'}5`,
      () => `${bumpLastPlace(raw, -1)}${places ? '' : '.'}5`,
      () => `${raw}${places ? '' : '.'}4999999999999999`,
      () => `${raw}${places ? '' : '.'}5000000000000001`,
      () => bumpLastPlace(raw, 1),
      () => bumpLastPlace(raw, -1),
      () => `${raw}${places ? '' : '.'}0`,
      () => `${raw}${places ? '' : '.'}000`,
      () => places > 1 ? raw.slice(0, -1) : `${raw}${places ? '' : '.'}00`,
      () => places > 0 ? `${raw}49` : `${raw}.49`,
    ])();
    if (entry) setFm(model, entry, next); else replaceSlot(target.slot, num(next));
    return `${entry ? `front matter ${entry.match[1].trim()}` : pathText(target.block, target.slot.path)} respelled ${raw} → ${next}`;
  },
  retired(model, r) {
    const block = r.pick(blocks(model));
    const lifecycle = member(member(block.tree, '_meta'), 'lifecycle');
    const flag = () => { if (lifecycle) lifecycle.e = lifecycle.e.map(([key, value]) => key === 'superseded' ? [key, lit(true)] : [key, value]); };
    const copy = () => ({ ...block, tree: cloneTree(block.tree) });
    const kind = r.int(7);
    const at = model.body.indexOf(block);
    if (kind === 0) { block.info = block.info.replace(/(uw:section=\S+)/, '$1 superseded=true'); return `${sectionOf(block)} retired in the fence only`; }
    if (kind === 1) { flag(); return `${sectionOf(block)} retired in lifecycle only`; }
    if (kind === 2) { flag(); block.info = block.info.replace(/(uw:section=\S+)/, '$1 superseded=true'); return `${sectionOf(block)} retired, nothing current`; }
    if (kind === 3) { model.body.splice(at + 1, 0, copy()); return `${sectionOf(block)} current twice`; }
    if (kind === 4) {
      const later = copy();
      later.info = later.info.replace(/(uw:section=\S+)/, '$1 superseded=true');
      model.body.splice(at + 1, 0, later);
      return `${sectionOf(block)} followed by a retired copy`;
    }
    if (kind === 5) { block.info = block.info.replace(/(uw:section=\S+)/, `$1 superseded=${r.pick(['TRUE', 'yes', '1', 'false', ''])}`); return `${sectionOf(block)} odd superseded flag`; }
    model.fm.splice(r.int(model.fm.length + 1), 0, 'pipeline_state:', '  L0_ingestion: complete');
    return 'retired front matter member pipeline_state added';
  },
  variant(model, r) {
    const block = r.pick(blocks(model));
    const at = model.body.indexOf(block);
    const name = r.pick(['base', 'downside', 't12', 'senior', 'Base', 'a b', '', '*', 'base,alt', '__proto__', 'constructor', 'ｂａｓｅ']);
    const kind = r.int(6);
    const tag = (info, value) => /\bvariant=/.test(info) ? info.replace(/\bvariant=\S*/, `variant=${value}`) : info.replace(/(uw:section=\S+)/, `$1 variant=${value}`);
    if (kind === 0) { block.info = tag(block.info, name); return `${sectionOf(block)} given variant "${name}"`; }
    if (kind === 1) {
      const twin = { ...block, tree: cloneTree(block.tree), info: tag(block.info, 'alt') };
      block.info = tag(block.info, 'base');
      model.body.splice(at + 1, 0, twin);
      return `${sectionOf(block)} split into variants base and alt`;
    }
    if (kind === 2) {
      const twin = { ...block, tree: cloneTree(block.tree), info: tag(block.info, name) };
      block.info = tag(block.info, name);
      model.body.splice(at + 1, 0, twin);
      return `${sectionOf(block)} states variant "${name}" twice`;
    }
    if (kind === 3) { block.tree.e.splice(r.int(block.tree.e.length + 1), 0, ['_role', r.pick([str('primary'), str('senior'), str('junior'), str('summary'), str('detail'), str('component'), str('Primary'), lit(null), arr([str('primary')]), num('1')])]); return `${sectionOf(block)} given a role`; }
    if (kind === 4) {
      const twin = { ...block, tree: cloneTree(block.tree), info: tag(block.info, 'alt') };
      model.body.splice(at + 1, 0, twin);
      return `${sectionOf(block)} gains a variant peer beside the unlabelled block`;
    }
    block.info = block.info.replace(/\bvariant=\S*\s?/, '');
    return `${sectionOf(block)} variant label removed`;
  },
  duplicate_id(model, r) {
    const kind = r.int(5);
    if (kind === 0) {
      const group = r.pick(fmGroups(model.fm));
      model.fm.splice(r.chance(0.5) ? group.end : model.fm.length, 0, ...model.fm.slice(group.start, group.end));
      return `front matter ${group.key} stated twice`;
    }
    if (kind === 1) {
      const target = pickSlot(model, r, (slot) => slot.parent.t === 'o');
      const twin = r.chance(0.5) ? cloneTree(target.slot.node) : r.pick([lit(null), num('0'), str('')]);
      target.slot.parent.e.splice(r.chance(0.5) ? target.slot.index + 1 : target.slot.parent.e.length, 0, [target.slot.key, twin]);
      return `${pathText(target.block, target.slot.path)} stated twice`;
    }
    const lists = (slot) => slot.node.t === 'a' && slot.node.e.length >= (kind === 2 ? 1 : 2) && slot.node.e.every((item) => item.t === 'o');
    const target = pickSlot(model, r, lists);
    if (!target) return null;
    const list = target.slot.node;
    if (kind === 2) { list.e.splice(r.int(list.e.length + 1), 0, cloneTree(r.pick(list.e))); return `${pathText(target.block, target.slot.path)} repeats a row`; }
    const [from, to] = r.shuffle(list.e).slice(0, 2);
    const ids = from.e.filter(([key, value]) => (value.t === 's' || value.t === 'n') && (/(^|_)(id|name|key|label|position|code)$/.test(key) || key === 'start' || key === 'date'));
    if (!ids.length) return null;
    const [key, value] = r.pick(ids);
    const existing = to.e.findIndex((entry) => entry[0] === key);
    if (existing >= 0) to.e[existing] = [key, cloneTree(value)]; else to.e.push([key, cloneTree(value)]);
    return `${pathText(target.block, target.slot.path)} repeats ${key}`;
  },
  odd_date(model, r) {
    const value = r.pick(DATES);
    const kind = r.int(10);
    if (kind === 0) {
      const block = r.pick(blocks(model));
      if (!/\bts=\S+/.test(block.info)) return null;
      block.info = block.info.replace(/\bts=\S+/, `ts=${value.replace(/ /g, '_')}`);
      return `${sectionOf(block)} fence timestamp set to ${value}`;
    }
    if (kind <= 2) {
      const entry = pickFmScalar(model, r, (text) => /\d{4}-\d{2}-\d{2}/.test(text));
      if (!entry) return null;
      setFm(model, entry, r.chance(0.5) ? `"${value}"` : value);
      return `front matter ${entry.match[1].trim()} set to ${value}`;
    }
    const target = pickSlot(model, r, isDate);
    if (!target) return null;
    if (kind === 3) {
      // Swap two dates of one object: an interval that ends before it starts.
      const siblings = target.slot.parent.e.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry[1]?.t === 's' && /^\d{4}-\d{2}-\d{2}/.test(entry[1].v ?? ''));
      if (target.slot.parent.t === 'o' && siblings.length >= 2) {
        const [a, b] = r.shuffle(siblings);
        [a.entry[1], b.entry[1]] = [b.entry[1], a.entry[1]];
        return `${pathText(target.block, target.slot.path.slice(0, -1))} dates swapped`;
      }
    }
    replaceSlot(target.slot, str(value));
    return `${pathText(target.block, target.slot.path)} set to ${value}`;
  },
  unicode(model, r) {
    const mark = r.pick(UNICODE);
    const place = (text) => { const at = r.pick([0, text.length, r.int(text.length + 1)]); return text.slice(0, at) + mark + text.slice(at); };
    const shown = JSON.stringify(mark);
    const kind = r.int(10);
    if (kind === 0) {
      const entry = pickFmScalar(model, r);
      setFm(model, entry, place(entry.match[3]));
      return `front matter ${entry.match[1].trim()} gains ${shown}`;
    }
    if (kind === 1) {
      const target = pickSlot(model, r, (slot) => slot.parent.t === 'o');
      target.slot.parent.e[target.slot.index] = [place(target.slot.key), target.slot.node];
      return `${pathText(target.block, target.slot.path)} member name gains ${shown}`;
    }
    if (kind === 2) {
      const target = pickSlot(model, r, isString);
      const text = target.slot.node.v;
      const form = r.pick([text.normalize('NFD'), text.toUpperCase(), text.toLocaleUpperCase('tr'), [...text].map((c) => /[!-~]/.test(c) ? String.fromCodePoint(c.codePointAt(0) + 0xfee0) : c).join('')]);
      replaceSlot(target.slot, str(form));
      return `${pathText(target.block, target.slot.path)} in another Unicode form`;
    }
    if (kind === 3) {
      const target = pickSlot(model, r, isString);
      replaceSlot(target.slot, { t: 's', raw: r.pick(['"\\ud800"', '"\\udc00\\ud800"', '"\\u0000"', '"\\/"', '"\\u00e9"', '"\\uD83C\\uDFE2"', '"\\x41"', '"\\u12"', '"\t"', '"a\\\nb"']) });
      return `${pathText(target.block, target.slot.path)} given an unusual escape`;
    }
    if (kind === 4) {
      const block = r.pick(blocks(model));
      block.info = place(block.info);
      return `${sectionOf(block)} fence gains ${shown}`;
    }
    const target = pickSlot(model, r, isString);
    replaceSlot(target.slot, str(place(target.slot.node.v)));
    return `${pathText(target.block, target.slot.path)} gains ${shown}`;
  },
  line_endings(model, r) {
    const kind = r.int(11);
    if (kind === 0) { model.eol = '\r'; return 'CR-only line endings'; }
    if (kind === 1) { model.mixedEol = true; return 'CRLF and LF line endings mixed'; }
    if (kind === 2) { model.bom = true; return 'byte order mark first'; }
    if (kind === 3) { const at = r.int(model.fm.length); model.fm[at] = `${model.fm[at]}${r.pick([' ', '\t', '  ', '\r'])}`; return `front matter line ${at + 1} gains trailing white space`; }
    if (kind === 4) { const entry = pickFmScalar(model, r, () => true); if (!/^\s/.test(model.fm[entry.index])) return null; model.fm[entry.index] = model.fm[entry.index].replace(/^ +/, '\t'); return 'front matter indented with a tab'; }
    if (kind === 5) { const block = r.pick(blocks(model)); block.info = `${block.info}${r.pick([' ', '\t', '   ', '\r'])}`; return `${sectionOf(block)} fence gains trailing white space`; }
    if (kind === 6) { const block = r.pick(blocks(model)); block.close = r.pick(['``` ', '````', '```\t', ' ```', '```json', '~~~', '``']); return `${sectionOf(block)} closing fence written ${JSON.stringify(block.close)}`; }
    if (kind === 7) { const block = r.pick(blocks(model)); block.info = block.info.replace(/ /g, () => r.pick([' ', '  ', '\t'])); return `${sectionOf(block)} fence spacing changed`; }
    if (kind === 8) { model.fm.splice(r.int(model.fm.length + 1), 0, r.pick(['', '   ', '# a comment', '\t', '...', '---'])); return 'front matter gains a blank, comment or marker line'; }
    if (kind === 9) { model.inject = { at: r.next(), bytes: r.pick([[0xff], [0xc3], [0xed, 0xa0, 0x80], [0xc0, 0xaf], [0xf8, 0x88, 0x80, 0x80, 0x80], [0x00], [0x1a], [0xe2, 0x80, 0xa8]]) }; return `bytes ${model.inject.bytes.map((b) => b.toString(16)).join(' ')} placed in the text`; }
    const block = r.pick(blocks(model));
    block.info = block.info.replace(/^json/, r.pick(['JSON', 'json5', ' json', 'jsonc', 'Json']));
    return `${sectionOf(block)} fence language respelled`;
  },
  reorder(model, r) {
    const kind = r.int(4);
    if (kind === 0) {
      const all = blocks(model);
      const order = r.shuffle(all);
      let next = 0;
      model.body = model.body.map((item) => item.kind === 'block' ? order[next++] : item);
      return 'sections reordered';
    }
    if (kind === 1) {
      const groups = fmGroups(model.fm);
      const first = groups[0]?.start ?? 0;
      model.fm = [...model.fm.slice(0, first), ...r.shuffle(groups).flatMap((group) => model.fm.slice(group.start, group.end))];
      return 'front matter members reordered';
    }
    const target = pickSlot(model, r, (slot) => slot.node.t === 'a' && slot.node.e.length > 1);
    if (!target) return null;
    target.slot.node.e = kind === 2 ? [...target.slot.node.e].reverse() : r.shuffle(target.slot.node.e);
    return `${pathText(target.block, target.slot.path)} rows reordered`;
  },
  extreme_decimal(model, r) {
    const value = (r.chance(0.3) ? '-' : '') + r.pick(EXTREMES);
    if (r.chance(0.2)) {
      const entry = pickFmScalar(model, r, (text) => /^-?\d/.test(text));
      if (!entry) return null;
      setFm(model, entry, value);
      return `front matter ${entry.match[1].trim()} set to ${value.slice(0, 40)}`;
    }
    const target = pickSlot(model, r, isNumber);
    if (!target) return null;
    replaceSlot(target.slot, num(value));
    return `${pathText(target.block, target.slot.path)} set to ${value.slice(0, 40)}`;
  },
  spelling(model, r) {
    const respell = (raw) => {
      const value = Number(raw);
      return r.pick([value.toExponential(), `${raw}${raw.includes('.') || /e/i.test(raw) ? '' : '.0'}`, value.toExponential().replace('e', 'E').replace('+', ''),
        `+${raw}`, `0${raw}`, raw.replace(/^(-?)0\./, '$1.'), `${raw}e0`, `${raw}E+00`, `0x${Math.trunc(Math.abs(value)).toString(16)}`, `${raw}_0`,
        raw.replace(/\B(?=(\d{3})+(?!\d))/, ','), `${raw}f`, `${raw} `]);
    };
    if (r.chance(0.25)) {
      const entry = pickFmScalar(model, r, (text) => /^-?\d+(\.\d+)?$/.test(text));
      if (!entry) return null;
      const next = respell(entry.match[3]);
      setFm(model, entry, next);
      return `front matter ${entry.match[1].trim()} respelled ${entry.match[3]} → ${next}`;
    }
    const target = pickSlot(model, r, isNumber);
    if (!target) return null;
    const next = respell(target.slot.node.raw);
    replaceSlot(target.slot, rawToken(next));
    return `${pathText(target.block, target.slot.path)} respelled ${target.slot.node.raw} → ${next}`;
  },
  syntax(model, r) {
    const kind = r.int(8);
    const block = r.pick(blocks(model));
    if (kind === 0) { const target = pickSlot(model, r, any); replaceSlot(target.slot, rawToken(r.pick(['NaN', 'Infinity', '-Infinity', 'undefined', 'None', 'True', "'text'", '.5', '5.', '1e', '--1', '0x10', '1 2', '/* c */ 1', '']))); return `${pathText(target.block, target.slot.path)} holds a token that is not JSON`; }
    if (kind === 1) { block.close = null; return `${sectionOf(block)} fence never closes`; }
    if (kind === 2) { block.raw = `${renderPayload(block)}${r.pick([',', ' x', '\n{}', '\n// note', ']', '}'])}`; return `${sectionOf(block)} payload has trailing text`; }
    if (kind === 3) { block.raw = r.pick(['', '[]', 'null', '42', '"text"', '{', '{"a":}', '\n\n', '{}']); return `${sectionOf(block)} payload replaced by ${JSON.stringify(block.raw)}`; }
    if (kind === 4) { const target = pickSlot(model, r, isString); replaceSlot(target.slot, str(`${target.slot.node.v}\n\`\`\`\n\`\`\`json uw:section=property\n{}`)); return `${pathText(target.block, target.slot.path)} holds fence text`; }
    if (kind === 5) { model.fm.splice(r.int(model.fm.length + 1), 0, r.pick(['key without colon', ': value', 'a: b: c', '  orphan: 1', '- stray', '[flow]', '"quoted": 1', 'a:b', 'dup: 1', '? complex'])); return 'front matter gains a malformed line'; }
    if (kind === 6) { block.info = block.info.replace(/uw:section=\S+/, `uw:section=${r.pick(['', 'Property', 'no_such_section', 'property/x', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'property#1', 'org.example.custom', 'x_custom'])}`); return `${block.info.slice(0, 40)}: section id replaced`; }
    block.info = `${block.info} ${r.pick(['v=0', 'v=-1', 'v=1.5', 'v=x', 'confidence=certain', 'source=', 'unknown=1', 'ts=', 'v=1 v=2', 'uw:section=valuation'])}`;
    return `${sectionOf(block)} fence gains an odd annotation`;
  },
  front_matter_scalar(model, r) {
    const entry = pickFmScalar(model, r);
    const value = r.pick(FM_SCALARS);
    setFm(model, entry, value);
    return `front matter ${entry.match[1].trim()} set to ${value}`;
  },
};
export const MUTATION_NAMES = Object.keys(MUTATIONS);

const renderPayload = (block) => block.raw ?? writeTree(block.tree, { indent: block.indent, colon: block.colon });

// ── One document ─────────────────────────────────────────────────────────────

/**
 * Document `index` of run `seed`. `kind` is 'valid' (transforms only) or
 * 'mutant' (transforms, then one to three mutations). The same arguments always
 * give the same bytes.
 */
export function generateDocument(templates, seed, index, { mutantShare = 0.75 } = {}) {
  const r = rng(seed, index);
  const template = templates[index % templates.length];
  const model = cloneDocument(template.model);
  const transforms = [];
  for (const name of r.shuffle(TRANSFORM_NAMES).slice(0, r.int(4))) {
    const note = TRANSFORMS[name](model, r);
    if (note) transforms.push({ name, note });
  }
  const mutations = [];
  const kind = r.chance(mutantShare) ? 'mutant' : 'valid';
  if (kind === 'mutant') {
    const wanted = 1 + r.int(3);
    for (let attempt = 0; mutations.length < wanted && attempt < 12; attempt++) {
      const name = r.pick(MUTATION_NAMES);
      const note = MUTATIONS[name](model, r);
      if (note) mutations.push({ name, note });
    }
  }
  return { seed, index, kind, assetClass: template.assetClass, template, transforms, mutations, model, bytes: documentBytes(model) };
}

/** Apply one named mutation with its own stream; used by the laws and by tests. */
export function applyMutation(model, name, r) { return MUTATIONS[name](model, r); }
export function applyTransform(model, name, r) { return TRANSFORMS[name](model, r); }
