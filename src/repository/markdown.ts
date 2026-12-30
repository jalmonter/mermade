/** Finds and replaces Mermaid blocks in Markdown, without touching anything else in the file. */

export interface Block {
  source: string;
  /** Line number of the opening fence, counted from 1. */
  line: number;
  /** The closest heading above the block. */
  heading?: string;
}
interface Located extends Block {
  /** Content lines, from `start` up to but not including `end`. */
  start: number;
  end: number;
  indent: string;
}

/** Lines with their own line endings, so files with mixed endings stay as they are. */
const splitLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const withoutEnding = (line: string) => line.replace(/\r?\n$/, '');

function locate(lines: string[]): Located[] {
  const found: Located[] = [];
  let heading: string | undefined;
  let open: { fence: string; indent: string; isMermaid: boolean; start: number } | undefined;
  lines.forEach((raw, i) => {
    const line = withoutEnding(raw);
    const match = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      const closes = match && match[2][0] === open.fence[0] && match[2].length >= open.fence.length && !match[3].trim();
      if (!closes) return;
      if (open.isMermaid) {
        const { indent, start } = open;
        const strip = (text: string) => text.slice(Math.min(indent.length, /^[ \t]*/.exec(text)![0].length));
        const source = lines.slice(start, i).map((l) => strip(withoutEnding(l)));
        found.push({ source: source.join('\n'), line: start, heading, start, end: i, indent });
      }
      open = undefined;
    } else if (match && !(match[2][0] === '`' && match[3].includes('`'))) {
      const isMermaid = /^mermaid\b/i.test(match[3].trim());
      open = { fence: match[2], indent: match[1], isMermaid, start: i + 1 };
    } else {
      heading = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*$/.exec(line)?.[1] ?? heading;
    }
  });
  return found;
}

export function findBlocks(text: string): Block[] {
  return locate(splitLines(text)).map(({ source, line, heading }) => ({ source, line, heading }));
}

/** The block with exactly this text. It may have moved, unless several are the same and none is where it was. */
export function findSame<T extends { source: string; index: number }>(blocks: T[], source: string, index: number): T | undefined {
  const same = blocks.filter((block) => block.source === source);
  return same.find((block) => block.index === index) ?? (same.length === 1 ? same[0] : undefined);
}

/** Flowcharts, with their position among all the Mermaid blocks in the file. */
export const findFlowcharts = (text: string) =>
  findBlocks(text)
    .map((block, index) => ({ ...block, index }))
    .filter((block) => isFlowchart(block.source));

/** Throws if the new source would end its block early, or change any other block. */
export function replaceBlock(text: string, index: number, source: string): string {
  const lines = splitLines(text);
  const blocks = locate(lines);
  const block = blocks[index];
  if (!block) throw new Error('This diagram is no longer in the file.');
  if (source === block.source) return text;
  const ending = lines[block.start - 1].endsWith('\r\n') ? '\r\n' : '\n';
  const content = source.split('\n').map((line) => (line ? block.indent + line : line) + ending);
  const result = [...lines.slice(0, block.start), ...content, ...lines.slice(block.end)].join('');

  const expected = blocks.map((b, i) => (i === index ? source : b.source));
  const actual = findBlocks(result).map((b) => b.source);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error('This source contains a code fence, which would break the Markdown file.');
  }
  return result;
}

export function isFlowchart(source: string): boolean {
  const body = source.replace(/^\s*---\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '').replace(/^[ \t]*%%.*$/gm, '');
  return /^\s*(?:flowchart|graph)\b/.test(body);
}
