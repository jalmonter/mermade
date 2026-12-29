import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findBlocks, isFlowchart, replaceBlock } from './markdown';

const DOC = [
  '# Title',
  '```mermaid',
  'flowchart LR',
  '  a --> b',
  '```',
  '## Steps ##',
  '1. Step',
  '   ~~~~ mermaid',
  '   flowchart TD',
  '',
  '     c --> d',
  '   ~~~~',
  '````markdown',
  '```mermaid',
  'flowchart LR',
  '```',
  '````',
  '```js',
  '# not a heading',
  '```',
  '```mermaid',
  'never closed',
].join('\n');

describe('findBlocks', () => {
  it('finds blocks, including indented ones, but not examples inside other blocks', () => {
    expect(findBlocks(DOC)).toEqual([
      { source: 'flowchart LR\n  a --> b', line: 2, heading: 'Title' },
      { source: 'flowchart TD\n\n  c --> d', line: 8, heading: 'Steps' },
    ]);
  });

  it('reads this project’s own README', () => {
    expect(findBlocks(readFileSync('README.md', 'utf8')).filter((b) => isFlowchart(b.source))).toHaveLength(1);
  });
});

describe('replaceBlock', () => {
  it('changes only the chosen block, and keeps its indentation', () => {
    const result = replaceBlock(DOC, 1, '%% mermade: x\nflowchart TD\n\n  c --> e');
    expect(result).toBe(DOC.replace('   flowchart TD\n\n     c --> d', '   %% mermade: x\n   flowchart TD\n\n     c --> e'));
  });

  it('keeps Windows line endings', () => {
    const doc = 'a\r\n```mermaid\r\nflowchart LR\r\n```\r\nb';
    expect(findBlocks(doc)[0].source).toBe('flowchart LR');
    expect(replaceBlock(doc, 0, 'flowchart TD\n x')).toBe('a\r\n```mermaid\r\nflowchart TD\r\n x\r\n```\r\nb');
  });

  it('returns the same text when nothing changed', () => {
    for (const i of [0, 1]) expect(replaceBlock(DOC, i, findBlocks(DOC)[i].source)).toBe(DOC);
  });

  it('handles an empty block', () => {
    expect(replaceBlock('```mermaid\n```\n', 0, 'flowchart LR')).toBe('```mermaid\nflowchart LR\n```\n');
  });

  it.each(['flowchart LR\n```\nescaped', '```'])('refuses a source that would end the block (%j)', (source) => {
    expect(() => replaceBlock(DOC, 0, source)).toThrow(/code fence/);
  });
});

it.each([
  ['flowchart LR\n a', true],
  ['graph TD', true],
  ['%% mermade: x\n%%{init: {}}%%\n\n  flowchart LR', true],
  ['---\ntitle: x\n---\nflowchart LR', true],
  ['sequenceDiagram\n A->>B: flowchart', false],
  ['', false],
])('isFlowchart(%j) is %s', (source, expected) => expect(isFlowchart(source)).toBe(expected));
