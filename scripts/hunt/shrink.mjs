// Reduce a document to the smallest one that still shows the same difference.
//
// `still(model)` answers whether the difference is still there. Each step
// removes or simplifies one thing and keeps the change only if it is.
import { member, str } from './jsontree.mjs';
import { documentBytes, sectionOf } from './model.mjs';

export async function shrink(model, still, { maxTests = 1500 } = {}) {
  let tests = 0;
  const attempt = async (change, undo) => {
    if (tests >= maxTests) return false;
    change();
    tests++;
    if (await still(model)) return true;
    undo();
    return false;
  };
  const setField = (target, key, value) => {
    if (target[key] === value) return Promise.resolve(false);
    const before = target[key];
    return attempt(() => { target[key] = value; }, () => { target[key] = before; });
  };

  async function reduceList(list, descend) {
    let changed = false;
    // Halves first, then single entries from the end.
    for (let size = Math.floor(list.length / 2); size >= 2; size = Math.floor(size / 2)) {
      for (let start = list.length - size; start >= 0; start -= size) {
        if (start + size > list.length) continue;
        let removed;
        if (await attempt(() => { removed = list.splice(start, size); }, () => { list.splice(start, 0, ...removed); })) changed = true;
      }
    }
    for (let index = list.length - 1; index >= 0; index--) {
      let removed;
      if (await attempt(() => { [removed] = list.splice(index, 1); }, () => { list.splice(index, 0, removed); })) changed = true;
      else if (descend && await descend(list[index], list, index)) changed = true;
    }
    return changed;
  }

  async function reduceTree(entry, list, index) {
    const node = Array.isArray(entry) ? entry[1] : entry;
    if (node.t === 'o' || node.t === 'a') return reduceList(node.e, reduceTree);
    if (node.t === 's' && node.v !== undefined && node.v.length > 3) {
      const short = str('x');
      const before = list[index];
      return attempt(() => { list[index] = Array.isArray(entry) ? [entry[0], short] : short; }, () => { list[index] = before; });
    }
    return false;
  }

  for (let round = 0; round < 4 && tests < maxTests; round++) {
    let changed = false;
    for (const [key, value] of [['inject', undefined], ['bom', false], ['mixedEol', undefined], ['eol', '\n'], ['finalNewline', true]])
      if (await setField(model, key, value)) changed = true;
    if (await reduceList(model.body, null)) changed = true;
    if (await reduceList(model.fm, null)) changed = true;
    for (const block of model.body.filter((item) => item.kind === 'block')) {
      const id = sectionOf(block);
      if (id && await setField(block, 'info', `json uw:section=${id}`)) changed = true;
      for (const [key, value] of [['indent', 2], ['colon', ': '], ['close', '```']]) if (await setField(block, key, value)) changed = true;
      if (block.raw !== undefined) continue;
      const meta = member(block.tree, '_meta');
      if (meta && await reduceList(meta.e, reduceTree)) changed = true;
      if (await reduceList(block.tree.e, reduceTree)) changed = true;
    }
    for (const item of model.body) if (item.kind === 'prose' && item.text !== '' && await setField(item, 'text', '')) changed = true;
    if (!changed) break;
  }
  return { model, bytes: documentBytes(model), tests };
}
