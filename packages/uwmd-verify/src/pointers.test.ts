import { expect, it } from 'vitest';
import { resolvePointer } from './pointers.js';

const root = {
  sections: { rent: { only: { content: { 'a/b~': 0 } } } },
  extensions: { x: { blocks: [{ block: { prose: 'text' } }] } },
  superseded: { rent: [{ annotation: { variant: 'old' } }] },
  '': { '~1': null, '01': true, '-': false, '%20': 1, ['__proto__']: 2 },
};
it('follows the actual Envelope shape and decodes literal keys exactly once', () => {
  expect(resolvePointer(root, '')).toBe(root);
  expect(resolvePointer(root, '/sections/rent/only/content/a~1b~0')).toBe(0);
  expect(resolvePointer(root, '/extensions/x/blocks/0/block/prose')).toBe('text');
  expect(resolvePointer(root, '/superseded/rent/0/annotation/variant')).toBe('old');
  expect(resolvePointer(root, '//~01')).toBeNull();
  expect(resolvePointer(root, '//01')).toBe(true);
  expect(resolvePointer(root, '//-')).toBe(false);
  expect(resolvePointer(root, '//%20')).toBe(1);
  expect(resolvePointer(root, '//__proto__')).toBe(2);
});
it('rejects invalid escapes, missing peers, scalar traversal and invalid indexes', () => {
  for (const path of ['#/', 'sections', '/sections/rent/content', '/constructor', '//01/x', '//~01/x',
    ...['', '-', '01', '+0', '0\n', '٠', '1', 'length', '9'.repeat(5000)].map(i => `/superseded/rent/${i}`)]) {
    expect(() => resolvePointer(root, path)).toThrow();
  }
  for (const key of ['~', '~2']) expect(() => resolvePointer({ [key]: 1 }, `/${key}`)).toThrow();
  expect(() => resolvePointer(new Array(1), '/0')).toThrow();
});
