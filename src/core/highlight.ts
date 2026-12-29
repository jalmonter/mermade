/**
 * Finds the parts of flowchart and JSON text to color, for our editor and for Markdown in VS Code.
 * It works on text with mistakes in it, which the real parser doesn't, and never decides what a diagram means.
 */
export const TOKEN_TYPES = ['comment', 'keyword', 'name', 'string', 'arrow', 'style', 'property', 'value'] as const;
export type TokenType = (typeof TOKEN_TYPES)[number];
export interface Token {
  from: number;
  to: number;
  type: TokenType;
}

/** Reads text from left to right. Every pattern has to be sticky, so it only matches at the current position. */
class Reader {
  readonly tokens: Token[] = [];
  readonly text: string;
  at = 0;
  constructor(text: string) {
    this.text = text;
  }
  get isDone() {
    return this.at >= this.text.length;
  }
  read(pattern: RegExp): string | undefined {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text)?.[0];
    if (found) this.at += found.length;
    return found;
  }
  take(pattern: RegExp, type: TokenType): boolean {
    const from = this.at;
    if (!this.read(pattern)) return false;
    this.tokens.push({ from, to: this.at, type });
    return true;
  }
}

const SPACE = /[^\S\n]+/y;
const REST_OF_LINE = /[^\n]+/y;
const QUOTED = /"[^"]*(?:"|$)/y;
const WORD = '[\\p{L}\\p{N}_]+';
const NAME = new RegExp(`${WORD}(?:[-.]${WORD})*`, 'uy');
const NAMES = new RegExp(`${WORD}(?:[-.,]${WORD})*`, 'uy');
/** `o` and `x` are arrowheads, except where a statement starts, because a node can have that name. */
const ARROW = /<?(?:--+[-xo>]|==+[=xo>]|-?\.+-[xo>]?|~~~+)/y;
const ARROW_WITH_HEAD = /[xo](?:--+[-xo>]|==+[=xo>]|-?\.+-[xo>]?)/y;
/** An arrow with text in the middle, as in `a -- text --> b`, and what ends the text. */
const OPEN_ARROWS: [RegExp, RegExp][] = [
  [/[<xo]?--(?=[^\n]*?--)/y, /[^\n]*?(?=\s*--+[-xo>])/y],
  [/[<xo]?==(?=[^\n]*?==)/y, /[^\n]*?(?=\s*==+[=xo>])/y],
  [/[<xo]?-\.(?=[^\n]*?\.-)/y, /[^\n]*?(?=\s*\.+-[xo>]?)/y],
];
/** Label brackets, longest first, and the text that can be inside. */
const BRACKETS: [RegExp, RegExp][] = [
  [/\(\(\(/y, /[^\n]*?(?=\)\)\)|\n|$)/y],
  [/\(\(/y, /[^\n]*?(?=\)\)|\n|$)/y],
  [/\(\[/y, /[^\n]*?(?=\]\)|\n|$)/y],
  [/\[\[/y, /[^\n]*?(?=\]\]|\n|$)/y],
  [/\[\(/y, /[^\n]*?(?=\)\]|\n|$)/y],
  [/\[[/\\]/y, /[^\n]*?(?=[/\\]\]|\n|$)/y],
  [/\{\{/y, /[^\n]*?(?=\}\}|\n|$)/y],
  [/[[>]/y, /[^\n]*?(?=\]|\n|$)/y],
  [/\(/y, /[^\n]*?(?=\)|\n|$)/y],
  [/\{/y, /[^\n]*?(?=\}|\n|$)/y],
];
const CLOSING = /[\])}/\\]+/y;

export function highlightFlowchart(text: string): Token[] {
  const reader = new Reader(text);
  frontMatter(reader);
  let isStart = true;
  while (!reader.isDone) {
    if (reader.read(/[\n;]/y)) isStart = true;
    else if (!reader.read(SPACE)) {
      if (!isStart || !statement(reader)) chain(reader, isStart);
      isStart = false;
    }
  }
  return reader.tokens;
}

function frontMatter(reader: Reader) {
  const [block] = /^\s*---[^\S\n]*\n[^]*?\n[^\S\n]*---[^\S\n]*(?=\n|$)/.exec(reader.text) ?? [];
  while (block && reader.at < block.length) {
    if (reader.read(/\s+/y) || reader.take(/---|#[^\n]*/y, 'comment')) continue;
    reader.read(/-[^\S\n]+/y);
    if (reader.take(/[\w-]+(?=[^\S\n]*:)/y, 'property')) reader.read(/[^\S\n]*:[^\S\n]*/y);
    if (!reader.take(/[^\n]+/y, 'value')) reader.read(/./y);
  }
}

/** Statements that start with a word of their own. Returns false for nodes and arrows. */
function statement(reader: Reader): boolean {
  if (reader.take(/%%\{[^]*?(?:\}%%|$)|%%[^\n]*/y, 'comment')) return true;
  if (reader.take(/(?:flowchart(?:-elk)?|graph)(?![\w-])/y, 'keyword') || reader.take(/direction(?=[^\S\n]+[A-Z])/y, 'keyword')) {
    reader.read(SPACE);
    reader.take(/(?:TB|TD|BT|LR|RL)\b|[<>^v](?=\s|$)/y, 'value');
  } else if (reader.take(/subgraph(?=\s|$)/y, 'keyword')) {
    reader.read(SPACE);
    // Either a name, perhaps with a title in brackets, or only a title.
    if (!reader.take(/[^\s[\]"';]+(?=[^\S\n]*(?:\[|;|\n|$))/y, 'name') && !reader.take(QUOTED, 'string')) {
      reader.take(/[^\n;]+/y, 'string');
    }
    reader.read(SPACE);
    label(reader);
  } else if (reader.take(/end(?=[^\S\n]*(?:;|\n|$))/y, 'keyword')) {
    return true;
  } else if (reader.take(/classDef(?=\s)/y, 'keyword')) {
    reader.read(SPACE);
    reader.take(NAMES, 'style');
    declarations(reader);
  } else if (reader.take(/class(?=\s)/y, 'keyword')) {
    reader.read(SPACE);
    reader.take(NAMES, 'name');
    reader.read(SPACE);
    reader.take(NAME, 'style');
  } else if (reader.take(/style(?=\s)/y, 'keyword')) {
    reader.read(SPACE);
    reader.take(NAME, 'name');
    declarations(reader);
  } else if (reader.take(/linkStyle(?=\s)/y, 'keyword')) {
    reader.read(SPACE);
    if (!reader.take(/default\b/y, 'keyword')) reader.take(/[\d,\s]*\d/y, 'value');
    reader.read(SPACE);
    if (reader.take(/interpolate(?=\s)/y, 'keyword')) {
      reader.read(SPACE);
      reader.take(/\w+/y, 'value');
    }
    declarations(reader);
  } else if (reader.take(/click(?=\s)/y, 'keyword')) {
    reader.read(SPACE);
    reader.take(NAME, 'name');
    while (reader.read(SPACE) || reader.take(QUOTED, 'string') || reader.take(/(?:href|call)\b/y, 'keyword'));
    reader.take(REST_OF_LINE, 'value');
  } else if (reader.take(/acc(?:Title|Descr)(?=\s*[:{])/y, 'keyword')) {
    reader.read(/\s*:?\s*/y);
    reader.take(/\{[^}]*\}?|[^\n]+/y, 'string');
  } else return false;
  return true;
}

/** `fill:#fff,stroke:red` */
function declarations(reader: Reader) {
  while (reader.read(/[^\S\n]+|,/y) || reader.take(/[\w-]+(?=[^\S\n]*:)/y, 'property')) {
    if (reader.read(/[^\S\n]*:[^\S\n]*/y)) reader.take(/(?:\([^)\n]*\)|[^,;\n(])+/y, 'value');
  }
}

/** One part of `a[text] -->|text| b:::style & c`. */
function chain(reader: Reader, isStart: boolean) {
  if ((!isStart && reader.take(ARROW_WITH_HEAD, 'arrow')) || reader.take(ARROW, 'arrow')) return;
  for (const [open, inside] of OPEN_ARROWS) {
    if (isStart || !reader.take(open, 'arrow')) continue;
    reader.read(SPACE);
    reader.take(inside, 'string');
    reader.read(SPACE);
    reader.take(/-?\.+-[xo>]?|--+[-xo>]|==+[=xo>]/y, 'arrow');
    return;
  }
  if (reader.take(/\|/y, 'arrow')) {
    reader.take(/[^|\n]+/y, 'string');
    reader.take(/\|/y, 'arrow');
  } else if (reader.read(/:::/y)) {
    reader.take(NAME, 'style');
  } else if (reader.take(NAME, 'name')) {
    // `e1@-->` names an arrow, and `a@{ shape: circle }` sets details.
    if (reader.read(/@(?!\{)/y)) return;
    if (reader.read(/@\{/y)) details(reader);
    else label(reader);
  } else if (!reader.take(QUOTED, 'string')) reader.read(/[^]/y);
}

function label(reader: Reader) {
  for (const [open, inside] of BRACKETS) {
    if (!reader.read(open)) continue;
    if (!reader.take(QUOTED, 'string')) reader.take(inside, 'string');
    reader.read(CLOSING);
    return;
  }
}

function details(reader: Reader) {
  while (!reader.isDone && !reader.read(/\}/y)) {
    if (reader.read(/[\s,:]+/y) || reader.take(QUOTED, 'string')) continue;
    if (!reader.take(/[\w-]+(?=\s*:)/y, 'property') && !reader.take(/[^\s,:}"]+/y, 'value')) reader.read(/[^]/y);
  }
}

export function highlightJson(text: string): Token[] {
  const reader = new Reader(text);
  while (!reader.isDone) {
    if (reader.read(/[^"\w-]+/y)) continue;
    if (reader.take(/"(?:[^"\\\n]|\\.)*"(?=\s*:)/y, 'property') || reader.take(/"(?:[^"\\\n]|\\.)*"?/y, 'string')) continue;
    if (!reader.take(/-?\d[\d.eE+-]*|(?:true|false|null)\b/y, 'value')) reader.read(/[\w-]+/y);
  }
  return reader.tokens;
}
