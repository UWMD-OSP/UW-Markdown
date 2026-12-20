import { expect, test } from 'vitest';
import { decodeRecord, encodeRecord } from './record-wire.js';

test('restore an independent tree without overwriting evidence on success or refusal', () => {
  const packet = { items:['1.00','1.00','9007199254740993'], decimal_paths:['/items/0','/items/2'] };
  const wire = structuredClone(packet);
  const restored = decodeRecord(wire);
  expect(wire).toEqual(packet);
  expect(encodeRecord(restored)).toEqual(packet);
  for (const decimal_paths of [['/items/0','/unused'], ['/items/1','/items/0'], ['/items/0','/items/0'], ['/items/01'], ['/decimal_paths/0']]) {
    expect(() => decodeRecord({...wire,decimal_paths})).toThrow();
    expect(wire).toEqual(packet);
  }
  expect(() => decodeRecord({decimal_paths:[], x:2})).toThrow(/Unindexed/);
  expect(() => decodeRecord({decimal_paths:['/x'], x:'1e2'})).toThrow(/Invalid indexed/);
  expect(() => encodeRecord({x:1.125})).toThrow(/REQ-06/);
});
