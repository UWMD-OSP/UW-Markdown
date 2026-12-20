import { ExactDecimal } from './calc/exact.js';
import { numericSource, rememberNumericSource } from './parser.js';
import { assertJSONValue, snapshotJSONValue } from './json-admission.js';

export type ScalarSpan = {start: number; end: number};
export type DecimalEvidence = {lexeme: string; coefficient: string; scale: number; span?: ScalarSpan};
export const child = (path: string, key: string) => `${path}/${key.replaceAll('~','~0').replaceAll('/','~1')}`;

/** The logical model stays typed. Only the wire tree contains the reserved index. */
export function encodeRecord(model: object, tokens?: Record<string, DecimalEvidence>, spans?: Record<string, ScalarSpan>) {
  assertJSONValue(model);
  if (Object.hasOwn(model, 'decimal_paths')) throw new TypeError('Reserved decimal_paths');
  const paths: string[] = [];
  function walk(value: unknown, path: string, parent: object, key: string): unknown {
    if (typeof value === 'number') {
      const lexeme = numericSource(parent, key, value) ?? (Number.isSafeInteger(value) ? String(value) : undefined);
      if (!lexeme) throw new TypeError(`REQ-06: missing decimal evidence at ${path}`);
      const plain = ExactDecimal.parse(lexeme).canonical!;
      paths.push(path);
      if (tokens) tokens[path] = {lexeme, coefficient: BigInt(plain.replace('.','')).toString(), scale: plain.split('.')[1]?.length ?? 0, span: spans?.[path]};
      return plain;
    }
    if (Array.isArray(value)) return value.map((v,i) => walk(v,child(path,String(i)),value,String(i)));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k,walk(v,child(path,k),value,k)]));
    return value;
  }
  const result = walk(model,'',model,'') as Record<string, unknown>;
  result.decimal_paths = paths.sort();
  return result;
}

/** Enumerate real addresses; no lookup through inherited keys or array aliases. */
export function decodeRecord(wire: Record<string, unknown>) {
  const {decimal_paths: paths, ...model} = snapshotJSONValue(wire);
  if (!Array.isArray(paths) || paths.some((p,i) => typeof p !== 'string' || (i && paths[i-1] >= p))) throw new TypeError('Invalid decimal_paths');
  const remaining = new Set(paths);
  function restore(container: object, path: string) {
    for (const [key,value] of Object.entries(container)) {
      const address = child(path,key);
      if (typeof value === 'number') throw new TypeError('Unindexed numeric wire value');
      if (remaining.delete(address)) {
        if (typeof value !== 'string' || ExactDecimal.parse(value).canonical !== value) throw new TypeError('Invalid indexed decimal');
        Object.defineProperty(container,key,{value:Number(value)});
        rememberNumericSource(container,key,value);
      } else if (value && typeof value === 'object') restore(value,address);
    }
  }
  restore(model,'');
  if (remaining.size) throw new TypeError('Unresolved decimal_paths');
  return model;
}

/** A spread copies own values, not precision evidence keyed on the parent. */
export function transferNumbers<T extends object>(from: object | undefined, to: T): T {
  if (from) for (const [key,value] of Object.entries(to)) {
    if (typeof value !== 'number') continue;
    const token = numericSource(from,key,value);
    if (token) rememberNumericSource(to,key,token);
  }
  return to;
}

/** Preserve numeric evidence through a private clone. Never recover from stale raw text. */
export function cloneWithDecimals<T>(source: T): T {
  const copy = structuredClone(source);
  const seen = new Set<object>();
  function visit(original: unknown, target: unknown) {
    if (!original || typeof original !== 'object' || !target || typeof target !== 'object' || seen.has(original)) return;
    seen.add(original);
    transferNumbers(original,target);
    for (const [key,value] of Object.entries(original)) visit(value,(target as Record<string,unknown>)[key]);
  }
  visit(source,copy);
  return copy;
}

/** Explicit producer evidence for an object leaf, never inferred from a float. */
export function bindRecordDecimal(parent: object, key: string, token: string) {
  const field = Object.getOwnPropertyDescriptor(parent,key);
  const canonical = ExactDecimal.parse(token).canonical!;
  if (!field || !Object.hasOwn(field,'value') || field.value !== Number(canonical)) throw new TypeError('REQ-06: inconsistent decimal evidence');
  rememberNumericSource(parent,key,token);
}
