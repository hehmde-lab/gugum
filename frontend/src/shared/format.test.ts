import { expect, it } from 'vitest';
import { formatSize } from './format';

it.each([
  [512, '512 Б'],
  [1536, '1,5 КБ'],
  [1024 ** 2, '1 МБ'],
  [5 * 1024 ** 3, '5 ГБ'],
] as const)('shows a readable Ukrainian size for %i bytes', (bytes, expected) => {
  expect(formatSize(bytes)).toBe(expected);
});
