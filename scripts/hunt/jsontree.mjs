// A JSON tree that keeps what `JSON.parse` loses: the spelling of every
// number, the order of members and repeated member names. The generator edits
// this tree, so a document can state `1.510`, repeat a key, or carry a token
// that is not JSON at all.
//
// Nodes: {t:'o', e:[[key, node], ...]} · {t:'a', e:[node, ...]} · {t:'n', raw}
//        {t:'s', v} or {t:'s', raw} · {t:'l', v: true|false|null} · {t:'r', raw}

export const num = (raw) => ({ t: 'n', raw: String(raw) });
export const str = (v) => ({ t: 's', v });
export const lit = (v) => ({ t: 'l', v });
export const rawToken = (raw) => ({ t: 'r', raw });
export const obj = (e = []) => ({ t: 'o', e });
export const arr = (e = []) => ({ t: 'a', e });

export function parseTree(text) {
  let at = 0;
  const fail = (what) => { throw new SyntaxError(`${what} at ${at}`); };
  const space = () => { while (at < text.length && ' \t\r\n'.includes(text[at])) at++; };
  function string() {
    const start = at++;
    while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
    if (at >= text.length) fail('unterminated string');
    at++;
    return JSON.parse(text.slice(start, at));
  }
  function value() {
    space();
    const c = text[at];
    if (c === '{') {
      at++;
      const e = [];
      space();
      if (text[at] === '}') { at++; return obj(e); }
      for (;;) {
        space();
        if (text[at] !== '"') fail('expected a member name');
        const key = string();
        space();
        if (text[at++] !== ':') fail('expected a colon');
        e.push([key, value()]);
        space();
        if (text[at] === ',') { at++; continue; }
        if (text[at] === '}') { at++; return obj(e); }
        fail('expected a comma or a closing brace');
      }
    }
    if (c === '[') {
      at++;
      const e = [];
      space();
      if (text[at] === ']') { at++; return arr(e); }
      for (;;) {
        e.push(value());
        space();
        if (text[at] === ',') { at++; continue; }
        if (text[at] === ']') { at++; return arr(e); }
        fail('expected a comma or a closing bracket');
      }
    }
    if (c === '"') return str(string());
    const word = /^(?:true|false|null)/.exec(text.slice(at, at + 5));
    if (word) { at += word[0].length; return lit(word[0] === 'null' ? null : word[0] === 'true'); }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(at, at + 400));
    if (!number) fail('unexpected token');
    at += number[0].length;
    return num(number[0]);
  }
  const tree = value();
  space();
  if (at !== text.length) fail('trailing text');
  return tree;
}

/** `indent` 0 writes one line; `colon` and `comma` let a style vary the spacing. */
export function writeTree(node, { indent = 2, colon = ': ', eol = '\n' } = {}, depth = 0) {
  switch (node.t) {
    case 'n': case 'r': return node.raw;
    case 's': return node.raw ?? JSON.stringify(node.v);
    case 'l': return String(node.v);
    default: {
      const open = node.t === 'o' ? '{' : '[';
      const close = node.t === 'o' ? '}' : ']';
      if (node.e.length === 0) return open + close;
      const items = node.e.map((entry) => node.t === 'o'
        ? `${JSON.stringify(entry[0])}${indent ? colon : ':'}${writeTree(entry[1], { indent, colon, eol }, depth + 1)}`
        : writeTree(entry, { indent, colon, eol }, depth + 1));
      if (!indent) return open + items.join(',') + close;
      const pad = ' '.repeat(indent * (depth + 1));
      return `${open}${eol}${items.map((item) => pad + item).join(`,${eol}`)}${eol}${' '.repeat(indent * depth)}${close}`;
    }
  }
}

export const cloneTree = (node) => node.t === 'o' ? obj(node.e.map(([key, value]) => [key, cloneTree(value)]))
  : node.t === 'a' ? arr(node.e.map(cloneTree)) : { ...node };

/** First member with this name, or undefined. */
export const member = (node, key) => node?.t === 'o' ? node.e.find((entry) => entry[0] === key)?.[1] : undefined;

/**
 * Every node with its parent slot, depth first. A slot is
 * `{parent, index, key, path}`; `path` is a list of member names and indexes.
 */
export function slots(root) {
  const out = [];
  (function visit(node, path) {
    if (node.t !== 'o' && node.t !== 'a') return;
    node.e.forEach((entry, index) => {
      const child = node.t === 'o' ? entry[1] : entry;
      const key = node.t === 'o' ? entry[0] : index;
      const slot = { parent: node, index, key, node: child, path: [...path, key] };
      out.push(slot);
      visit(child, slot.path);
    });
  })(root, []);
  return out;
}

export function replaceSlot(slot, node) {
  if (slot.parent.t === 'o') slot.parent.e[slot.index] = [slot.parent.e[slot.index][0], node];
  else slot.parent.e[slot.index] = node;
}

export const removeSlot = (slot) => { slot.parent.e.splice(slot.index, 1); };
