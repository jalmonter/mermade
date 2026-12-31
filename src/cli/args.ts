import { parseArgs } from 'node:util';
import { readEdit, type CardEdit } from '../core/edits';
import { isDirection, type Direction } from '../core/parse';
import { HANDLES } from '../core/workspace';
import type { Place } from './diagrams';
import type { PageMode } from '../core/styles';

/** What was asked for on the command line. */
export type Command =
  | { name: 'help' | 'mcp' | 'guide' | 'version' }
  | { name: 'check' | 'inspect'; files: string[]; diagram?: number; json: boolean }
  | { name: 'render'; place: Place; output: string; mode: PageMode; scale?: number }
  | { name: 'tidy'; place: Place; cards?: string[]; direction?: Direction }
  | { name: 'place'; place: Place; edit: CardEdit };

export const HELP = `Check, draw and arrange the Mermaid flowcharts in Markdown files.

  mermade check <file>...           List what is hard to read. Fails if there is anything.
  mermade inspect <file>...         Describe where cards, arrows and labels are.
  mermade render <file> -o <image>  Draw a diagram as a .png or .svg file.
  mermade tidy <file> [card]...     Arrange all cards again, or only some of them.
  mermade place <file> <card>       Move or resize a card.
  mermade guide                     Explain the layout lines in a Mermaid block.
  mermade mcp                       Let an AI model do all of this, over MCP.

Options
  --diagram <number>       Which flowchart in the file, counted from 1.
  --json                   For check and inspect: print JSON.
  -o, --output <file>      For render: where the image goes.
  --page <light|dark>      For render: the kind of page it is for.
  --scale <number>         For render: pixels per unit in a .png file. The default is 2.
  --direction <LR|RL|TB|BT>  For tidy: also change the diagram's direction.
  --right-of, --left-of, --above, --below <card or group>, --gap <number>
  --x, --y, --width, --height <number>
                           For place: where the card goes, and its size.
`;

/** A mistake in what was typed. */
export class UsageError extends Error {}

const text = { type: 'string' } as const;
const BESIDE = { 'right-of': 'right', 'left-of': 'left', above: 'top', below: 'bottom' } as const satisfies Record<
  string,
  (typeof HANDLES)[number]
>;
const OPTIONS = {
  diagram: text,
  json: { type: 'boolean' },
  output: { type: 'string', short: 'o' },
  page: text,
  scale: text,
  direction: text,
  'right-of': text,
  'left-of': text,
  above: text,
  below: text,
  gap: text,
  x: text,
  y: text,
  width: text,
  height: text,
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
} as const;
type Name = keyof typeof OPTIONS;
const ALLOWED: Record<string, Name[]> = {
  check: ['diagram', 'json'],
  inspect: ['diagram', 'json'],
  render: ['diagram', 'output', 'page', 'scale'],
  tidy: ['diagram', 'direction'],
  place: ['diagram', 'right-of', 'left-of', 'above', 'below', 'gap', 'x', 'y', 'width', 'height'],
  guide: [],
  mcp: [],
};

export function readArgs(args: string[]): Command {
  const { values, positionals } = parse(args);
  const [name, ...rest] = positionals;
  if (values.version) return { name: 'version' };
  if (values.help || name === undefined || name === 'help') return { name: 'help' };
  if (!Object.hasOwn(ALLOWED, name)) throw new UsageError(`There is no command "${name}".`);
  const wrong = (Object.keys(values) as Name[]).find((key) => !ALLOWED[name].includes(key));
  if (wrong) throw new UsageError(`"${name}" has no option --${wrong}.`);
  const number = (key: Name): number | undefined => {
    const value = values[key];
    if (value === undefined) return undefined;
    if (value === '' || !Number.isFinite(Number(value))) throw new UsageError(`--${key} must be a number.`);
    return Number(value);
  };
  if (name === 'guide' || name === 'mcp') return { name };

  const [file, ...more] = rest;
  if (file === undefined) throw new UsageError(`"${name}" needs a Markdown file.`);
  const diagram = number('diagram');
  if (diagram !== undefined && !(Number.isInteger(diagram) && diagram > 0)) {
    throw new UsageError('--diagram must be a whole number from 1.');
  }
  const place = { file, diagram };
  if (name === 'check' || name === 'inspect') return { name, files: rest, diagram, json: values.json ?? false };
  if (name === 'tidy') {
    const { direction } = values;
    if (direction !== undefined && !isDirection(direction)) throw new UsageError('--direction must be LR, RL, TB or BT.');
    if (direction !== undefined && more.length > 0)
      throw new UsageError('--direction changes the whole diagram, not some cards.');
    return { name, place, cards: more.length > 0 ? more : undefined, direction };
  }
  if (name === 'render') {
    const { output, page = 'light' } = values;
    if (more.length > 0) throw new UsageError('"render" takes one file.');
    if (!output || !/\.(?:png|svg)$/i.test(output)) throw new UsageError('"render" needs -o with a .png or .svg file.');
    if (page !== 'light' && page !== 'dark') throw new UsageError('--page must be light or dark.');
    const scale = number('scale');
    if (scale !== undefined && !(scale > 0 && scale <= 8)) throw new UsageError('--scale must be more than 0, and at most 8.');
    return { name, place, output, mode: page, scale };
  }
  if (more.length !== 1) throw new UsageError('"place" needs one file and one card.');
  const beside = (Object.keys(BESIDE) as (keyof typeof BESIDE)[]).filter((key) => values[key] !== undefined);
  if (beside.length > 1) throw new UsageError(`Use only one of ${beside.map((key) => `--${key}`).join(', ')}.`);
  const edit: Record<string, unknown> = { card: more[0] };
  for (const key of ['x', 'y', 'width', 'height', 'gap'] as const) if (values[key] !== undefined) edit[key] = number(key);
  if (beside.length > 0) Object.assign(edit, { side: BESIDE[beside[0]], of: values[beside[0]] });
  if (Object.keys(edit).length === 1) throw new UsageError('Say where the card goes, such as --right-of other --gap 64.');
  try {
    return { name: 'place', place, edit: readEdit(edit) as CardEdit };
  } catch (error) {
    throw new UsageError(`"place": ${(error as Error).message}.`, { cause: error });
  }
}

function parse(args: string[]) {
  // Otherwise a negative number looks like another option.
  const joined = args.reduce<string[]>((out, arg) => {
    const before = out.at(-1);
    if (/^-\d/.test(arg) && before?.startsWith('--') && !before.includes('=')) out[out.length - 1] = `${before}=${arg}`;
    else out.push(arg);
    return out;
  }, []);
  try {
    return parseArgs({ args: joined, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error), { cause: error });
  }
}
