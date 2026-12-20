/** RFC 6901 string form on the logical Envelope. Never infer a variant. */
export function resolvePointer(root: unknown, path: string): unknown {
  if (path === '') return root;
  if (typeof path !== 'string' || !path.startsWith('/') || /~(?![01])/.test(path)) {
    throw new Error('Invalid JSON pointer');
  }
  let value = root;
  for (const token of path.slice(1).split('/')) {
    const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
    if (Array.isArray(value)) {
      if (!/^(?:0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length || !Object.hasOwn(value, key)) {
        throw new Error('Invalid JSON pointer array index');
      }
      value = value[Number(key)];
    } else if (value !== null && typeof value === 'object' && Object.hasOwn(value, key)) {
      value = (value as Record<string, unknown>)[key];
    } else {
      throw new Error('Unresolved JSON pointer');
    }
  }
  return value;
}
