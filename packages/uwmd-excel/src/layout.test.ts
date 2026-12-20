import { expect, it } from 'vitest';
import { buildDerivedMetrics } from './layout.js';
import { MULTIFAMILY_LAYOUT as layout } from './multifamily.js';

function formula(unit: string, currency?: string, round_to?: number) {
  const decl = { ...layout.pack.calculations![0]!, unit, formula: '1', round_to };
  return buildDerivedMetrics({ ...layout, pack: { ...layout.pack, calculations: [decl] } }, currency)[0]!.formula;
}

it('requires currency only for default monetary precision', () => {
  expect(formula('$')).toBe('=NA()+N("REQ-02: currency_code")');
  expect(formula('$', 'JPY')).toBe('=ROUND(1,0)');
  expect(formula('$', 'KWD')).toBe('=ROUND(1,3)');
  expect(formula('$', undefined, 2)).toBe('=ROUND(1,2)');
  expect(formula('%', undefined, 6)).toBe('=ROUND(1,6)');
});

it('preserves explicit monetary precision including zero', () => {
  expect(formula('$', 'KWD', 0)).toBe('=ROUND(1,0)');
  expect(formula('$', 'JPY', 4)).toBe('=ROUND(1,4)');
});

it('keeps unrelated formulas live when a pack needs missing currency', () => {
  const metrics = buildDerivedMetrics(layout);
  expect(metrics.find(m => m.format === 'currency')?.formula).toContain('REQ-02');
  expect(metrics.find(m => m.id === 'ltv')?.formula).toContain('ROUND(');
});
it.each(['XAU', 'XYZ', ''])('isolates unsupported currency %s to default monetary rows', currency => {
  const metrics = buildDerivedMetrics(layout, currency);
  expect(metrics.find(m => m.format === 'currency')?.formula).toBe('=NA()+N("REQ-05: currency_code")');
  expect(metrics.find(m => m.id === 'ltv')?.formula).toContain('ROUND(');
  expect(formula('$', currency, 0)).toBe('=ROUND(1,0)');
});
