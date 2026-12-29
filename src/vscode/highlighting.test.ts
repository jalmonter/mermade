import { expect, it } from 'vitest';
import { highlightMarkdown } from './highlighting';

const show = (text: string) => {
  const lines = text.split(/\r?\n/);
  return highlightMarkdown(text).map((t) => `${t.line} ${t.type} ${lines[t.line].slice(t.start, t.start + t.length)}`);
};

it('finds flowcharts in Markdown, including indented ones, and leaves the rest alone', () => {
  const text = [
    '# a --> b',
    '```mermaid',
    'sequenceDiagram',
    '  A->>B: hi',
    '```',
    '- item',
    '',
    '  ```mermaid',
    '  graph LR',
    '    a["one',
    '',
    '  two"] --> b',
    '  ```',
    '```js',
    'graph',
    '```',
  ];
  const expected = ['8 keyword graph', '8 value LR', '9 name a', '9 string "one', '11 string two"', '11 arrow -->', '11 name b'];
  expect(show(text.join('\n'))).toEqual(expected);
  expect(show(text.join('\r\n'))).toEqual(expected);
});
