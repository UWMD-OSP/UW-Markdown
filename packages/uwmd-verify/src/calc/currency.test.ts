import { expect, test } from 'vitest';
import { minorUnits } from './exact.js';

test('ISO 4217 minor units are not inferred from the currency glyph', () => {
  const sample = {CAD: 2, CHF: 2, JPY: 0, KRW: 0, KWD: 3, BHD: 3, CLP: 0, ISK: 0, CLF: 4, XCG: 2};
  for (const [code, places] of Object.entries(sample)) expect(minorUnits(code)).toBe(places);
  for (const code of ['XAU', 'XYZ', 'usd']) expect(() => minorUnits(code)).toThrow(/REQ-05/);
});
