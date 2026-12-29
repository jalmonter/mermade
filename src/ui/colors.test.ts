import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { TOKEN_TYPES } from '../core/highlight';

const css = readFileSync('src/index.css', 'utf8');
const read = (start: string) => {
  const block = css.slice(css.indexOf(start)).split('}')[0];
  return Object.fromEntries([...block.matchAll(/--color-([\w-]+): (#[\da-f]{6})/g)].map((m) => [m[1], m[2]]));
};
const dark = read('@theme');
const light = read(":root[data-mode='light']");

const luminance = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return sum + weight * (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);

it('light and dark define the same colors', () => {
  expect(Object.keys(light)).toEqual(Object.keys(dark));
});

it.each([
  ['light', light],
  ['dark', dark],
])('%s text is readable', (_, colors) => {
  const pairs = [
    ...['surface', 'raised', 'field', 'hover', 'pressed'].map((background) => ['ink', background]),
    ...['surface', 'raised', 'field'].flatMap((background) => [
      ['muted', background],
      ['link', background],
    ]),
    ...TOKEN_TYPES.map((type) => [`code-${type}`, 'surface']),
    ['ink', 'selection'],
    ['accent-ink', 'accent'],
    ['accent-ink', 'accent-hover'],
    ['warning-ink', 'warning'],
    ['warning-ink', 'warning-hover'],
    ['danger-ink', 'danger'],
    // Problems are also shown inside panels.
    ['danger-ink', 'raised'],
    ['warning-ink', 'raised'],
    ['warning-ink', 'surface'],
  ];
  const unreadable = pairs.filter(([text, background]) => {
    const [low, high] = [colors[text], colors[background]].map(luminance).sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05) < 4.5;
  });
  expect(unreadable).toEqual([]);
});
