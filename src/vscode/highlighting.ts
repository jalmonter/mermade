import { highlightFlowchart, type TokenType } from '../core/highlight';
import { findBlocks, isFlowchart } from '../repository/markdown';

/** VS Code's names for our tokens, which every color theme knows. */
export const VSCODE_TYPES: Record<TokenType, string> = {
  comment: 'comment',
  keyword: 'keyword',
  name: 'variable',
  string: 'string',
  arrow: 'operator',
  style: 'class',
  property: 'property',
  value: 'number',
};

export interface LineToken {
  /** Counted from 0, like VS Code does. */
  line: number;
  start: number;
  length: number;
  type: TokenType;
}

/** The parts to color in every flowchart of a Markdown file. VS Code only accepts tokens within one line. */
export function highlightMarkdown(text: string): LineToken[] {
  const lines = text.split(/\r?\n/);
  const found: LineToken[] = [];
  for (const { source, line: firstLine } of findBlocks(text)) {
    if (!isFlowchart(source)) continue;
    const tokens = highlightFlowchart(source);
    let lineStart = 0;
    let next = 0;
    source.split('\n').forEach((sourceLine, i) => {
      const line = firstLine + i;
      const lineEnd = lineStart + sourceLine.length;
      // A block inside a list is indented, and its source isn't.
      const indent = lines[line].length - sourceLine.length;
      while (next < tokens.length && tokens[next].to <= lineStart) next++;
      for (let k = next; k < tokens.length && tokens[k].from < lineEnd; k++) {
        const from = Math.max(tokens[k].from, lineStart);
        const length = Math.min(tokens[k].to, lineEnd) - from;
        if (length > 0) found.push({ line, start: from - lineStart + indent, length, type: tokens[k].type });
      }
      lineStart = lineEnd + 1;
    });
  }
  return found;
}
