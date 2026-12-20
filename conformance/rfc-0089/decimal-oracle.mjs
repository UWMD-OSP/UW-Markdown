// Independent RFC 0137 adaptation for the integer-only physical selection probes.
export function indexed(model) {
  const decimal_paths = [];
  const visit = (value,path) => {
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) throw Error('integer fixture required');
      decimal_paths.push(path);
      return String(value);
    }
    if (Array.isArray(value)) return value.map((v,i)=>visit(v,`${path}/${i}`));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,visit(v,`${path}/${k.replaceAll('~','~0').replaceAll('/','~1')}`)]));
  };
  return {...visit(model,''),decimal_paths:decimal_paths.sort()};
}
