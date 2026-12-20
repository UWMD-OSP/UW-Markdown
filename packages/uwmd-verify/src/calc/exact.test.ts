import { expect, test } from 'vitest';
import { ExactDecimal as Q } from './exact.js';

test('admit the source numeral and reduce before testing the limit', () => {
  expect(Q.parse('1.400e1').canonical).toBe('14.00');
  expect(Q.parse('-0e-2').canonical).toBe('0.00');
  expect(Q.parse('9007199254740993.005').fixed(2)).toBe('9007199254740993.01');
  expect(new Q(10n ** 4096n, 10n).n).toBe(10n ** 4095n);
  expect(() => new Q(10n ** 4096n)).toThrow('NUM-03');
});
