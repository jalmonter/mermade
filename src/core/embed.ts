/**
 * A layout as Mermaid comments at the end of a diagram, with one line for each card and arrow:
 *
 *     %% mermade layout 1 grid=8
 *     %% dark canvas=#101418
 *     %% style teal base=pillCard fill=#008080
 *     %% @card 216,152 208x80 icon=star
 *     %% @card->other#0 right>left+16 lane=24 label=0,-18
 *     %% mermade end
 *
 * Only text goes in and out of this file. `workspace.ts` checks what it means.
 */

/** The layout version that each version of these lines holds, so that older ones can be upgraded like any other layout. */
const HOLDS: Record<number, number> = { 1: 3, 2: 4 };
/** Only what needs a newer version is saved with it, so that everyone else can still open the diagram. */
const versionFor = (edges: unknown) => (entries(edges).some(([, { lane }]) => lane !== undefined) ? 2 : 1);

type Raw = Record<string, unknown>;

const START = /^[ \t]*%%[ \t]*mermade layout \d/;
const END = /^[ \t]*%%[ \t]*mermade end[ \t]*\r?$/;
const ENTRY = /^[ \t]*%%[ \t]*(?:@|(?:light|dark|style [\w-]+) [\w-]+=)/;

/**
 * Separates a diagram from its layout. Never fails, because the layout isn't read yet. Comments and Mermaid
 * that ended up between the layout's lines stay in the diagram, and nothing outside its first and last line counts.
 */
export function splitBlock(text: string): { source: string; layout?: string } {
  const kept: string[] = [];
  const layout: string[] = [];
  let isInside = false;
  for (const line of text.split('\n')) {
    const isMarker = START.test(line) || END.test(line);
    if (isMarker) isInside = START.test(line);
    if (isMarker || (isInside && ENTRY.test(line))) layout.push(line);
    else if (!isInside || line.trim()) kept.push(line);
  }
  if (layout.length === 0) return { source: text };
  return { source: kept.join('\n').trimEnd(), layout: layout.join('\n') };
}

export function joinBlock(source: string, layout: string): string {
  return `${source.trimEnd()}\n\n${layout}`;
}

const IDENTIFIER = /^[a-z_][\w-]*$/i;
const PLAIN_NODE = /^[\p{L}\p{N}_.-]+$/u;
const PLAIN_EDGE = /^[\p{L}\p{N}_.-]+->[\p{L}\p{N}_.-]+#\d+$/u;
const STRING = '"(?:[^"\\\\]|\\\\.)*"';
const NUMBER = '-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?';
const SIDE = `(top|right|bottom|left)?([+-]\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)?`;

const TOKENS = new RegExp(`(?:${STRING}|[^\\s"])+`, 'g');
const ID = new RegExp(`^@(?:(${STRING})|([^"\\s]+?))(@)?$`);
const FIELD = new RegExp(`^(?:(${STRING})|([\\w-]+))=(.+)$`);
const POINT = new RegExp(`^(${NUMBER}),(${NUMBER})$`);
const SIZE = new RegExp(`^(${NUMBER})?x(${NUMBER})?$`);
const LANE = new RegExp(`^lane=${NUMBER}$`);
const ENDS = new RegExp(`^${SIDE}>${SIDE}$`);
const SLOT = new RegExp(`^([a-z]+)(?::(${NUMBER}))?$`);

/** Takes the layout as plain data, without its version. */
export function encodeLayout({ grid, theme, colors, styles, nodes, edges }: Raw): string {
  const lines = [`mermade layout ${versionFor(edges)}${fields({ grid, theme })}`];
  for (const [mode, set] of entries(colors)) lines.push(`${mode}${fields(set)}`);
  for (const [name, style] of entries(styles)) lines.push(`style ${name}${fields(style)}`);
  for (const [id, { position, size, props }] of entries(nodes)) {
    const at = position ? ` ${point(position as Raw)}` : '';
    const { width, height } = (size ?? {}) as Raw;
    const area = width === undefined && height === undefined ? '' : ` ${short(width)}x${short(height)}`;
    const rest = at + area + fields(props);
    if (rest) lines.push(`@${PLAIN_NODE.test(id) ? id : quote(id)}${rest}`);
  }
  for (const [id, { type, sourceHandle, targetHandle, sourceOffset, targetOffset, lane, labelOffset }] of entries(edges)) {
    const from = `${sourceHandle ?? ''}${signed(sourceOffset)}`;
    const to = `${targetHandle ?? ''}${signed(targetOffset)}`;
    const label = labelOffset ? ` label=${point(labelOffset as Raw)}` : '';
    const path = lane === undefined ? '' : ` lane=${short(lane)}`;
    const rest = (from || to ? ` ${from}>${to}` : '') + path + label + fields({ type });
    // Only arrows with a name of their own need the second @, as in Mermaid.
    if (rest) lines.push(`@${PLAIN_EDGE.test(id) ? id : `${PLAIN_NODE.test(id) ? id : quote(id)}@`}${rest}`);
  }
  lines.push('mermade end');
  return lines.map((line) => `  %% ${line}`).join('\n');
}

/** Returns plain data that hasn't been checked. Throws an Error with a readable message if a line can't be read. */
export function decodeLayout(text: string): Raw {
  const all = text.split('\n');
  // Guessing where a layout starts or ends could take someone's own comments, or lose the place of cards.
  if (!START.test(all[0])) throw new Error('its first line, which starts with "%% mermade layout", is missing');
  if (all.filter((line) => START.test(line)).length > 1) throw new Error('there are two of them in this diagram');
  if (!END.test(all.at(-1)!)) throw new Error('its last line, "%% mermade end", is missing');
  const [header, ...lines] = all.slice(0, -1).map((line) => line.replace(/^[ \t]*%%[ \t]*/, '').trimEnd());
  const [, version, settings] = /^mermade layout (\d+)(.*)$/.exec(header)!;
  if (!HOLDS[Number(version)]) throw new Error('it was saved by a newer version of Mermade');
  const colors: [string, Raw][] = [];
  const styles: [string, Raw][] = [];
  const nodes: [string, Raw][] = [];
  const edges: [string, Raw][] = [];
  for (const line of lines) {
    const [first = '', ...rest] = tokens(line);
    const id = ID.exec(first);
    if (id) {
      const [, quoted, plain, isNamedEdge] = id;
      const name = quoted ? String(parse(quoted, line)) : plain;
      if (isNamedEdge || plain?.includes('->')) edges.push([name, edge(rest, line)]);
      else nodes.push([name, node(rest, line)]);
    } else if (first === 'style') styles.push([rest[0], readFields(rest.slice(1), line)]);
    else if (first === 'light' || first === 'dark') colors.push([first, readFields(rest, line)]);
    else throw unreadable(line);
  }
  for (const list of [nodes, edges, styles, colors]) {
    const twice = list.find(([name], i) => list.findIndex(([other]) => other === name) !== i);
    if (twice) throw new Error(`"${twice[0]}" is in it twice`);
  }
  return {
    ...readFields(tokens(settings), header),
    version: HOLDS[Number(version)],
    ...(colors.length > 0 && { colors: Object.fromEntries(colors) }),
    ...(styles.length > 0 && { styles: Object.fromEntries(styles) }),
    nodes: Object.fromEntries(nodes),
    edges: Object.fromEntries(edges),
  };
}

function node(rest: string[], line: string): Raw {
  const out: Raw = {};
  const props: string[] = [];
  for (const token of rest) {
    const [at, size] = [POINT.exec(token), SIZE.exec(token)];
    if (at) out.position = { x: Number(at[1]), y: Number(at[2]) };
    else if (size && token !== 'x') {
      out.size = { ...(size[1] && { width: Number(size[1]) }), ...(size[2] && { height: Number(size[2]) }) };
    } else props.push(token);
  }
  return props.length > 0 ? { ...out, props: readFields(props, line) } : out;
}

function edge(rest: string[], line: string): Raw {
  const out: Raw = {};
  for (const token of rest) {
    const ends = ENDS.exec(token);
    const label = token.startsWith('label=') && POINT.exec(token.slice(6));
    if (ends) {
      const [, sourceHandle, sourceOffset, targetHandle, targetOffset] = ends;
      if (sourceHandle) out.sourceHandle = sourceHandle;
      if (targetHandle) out.targetHandle = targetHandle;
      if (sourceOffset) out.sourceOffset = Number(sourceOffset);
      if (targetOffset) out.targetOffset = Number(targetOffset);
    } else if (label) out.labelOffset = { x: Number(label[1]), y: Number(label[2]) };
    else if (LANE.test(token)) out.lane = Number(token.slice(5));
    else if (token.startsWith('type=')) Object.assign(out, readFields([token], line));
    else throw unreadable(line);
  }
  return out;
}

const tokens = (text: string) => text.match(TOKENS) ?? [];
const unreadable = (line: string) => new Error(`the line "${line}" can't be read`);

function parse(json: string, line: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw unreadable(line);
  }
}

function readFields(list: string[], line: string): Raw {
  return Object.fromEntries(
    list.map((token) => {
      const [, quoted, plain, value] = FIELD.exec(token) ?? [];
      if (value === undefined) throw unreadable(line);
      const key = quoted ? String(parse(quoted, line)) : plain;
      const slots = key === 'slots' && value.split(',').map((slot) => SLOT.exec(slot));
      if (slots && slots.every((slot) => slot !== null)) {
        return [key, slots.map(([, state, weight]) => ({ state, weight: Number(weight ?? 1) }))];
      }
      const isText = /^#[\da-f]+$/i.test(value) || (IDENTIFIER.test(value) && !isWord(value));
      return [key, isText ? value : parse(value, line)];
    }),
  );
}

function fields(value: unknown): string {
  return entries(value)
    .filter(([, v]) => v !== undefined)
    .map(([key, v]) => ` ${IDENTIFIER.test(key) ? key : quote(key)}=${(key === 'slots' && slotList(v)) || field(v)}`)
    .join('');
}

const isWord = (text: string) => ['true', 'false', 'null'].includes(text);
const field = (value: unknown) =>
  typeof value === 'string' && !isWord(value) && (IDENTIFIER.test(value) || /^#[\da-f]+$/i.test(value)) ? value : quote(value);

/** `solid,dashed:2.2`, or undefined for anything that wouldn't come back the same. */
function slotList(value: unknown): string | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const parts = value.map((slot: unknown) => {
    const { state, weight, ...rest } = (slot ?? {}) as Raw;
    const isUsual =
      typeof state === 'string' && /^[a-z]+$/.test(state) && Number.isFinite(weight) && Object.keys(rest).length === 0;
    return isUsual ? state + (weight === 1 ? '' : `:${weight}`) : undefined;
  });
  return parts.includes(undefined) ? undefined : parts.join(',');
}

/** JSON that Mermaid can't take for a directive, which starts with `%%{`. */
const quote = (value: unknown) => JSON.stringify(value).replace(/%/g, '\\u0025');
const entries = (value: unknown) => Object.entries((value ?? {}) as Record<string, Raw>);

/** Two decimals are far more than anyone can see. */
const short = (value: unknown) => (value === undefined ? '' : String(Math.round(Number(value) * 100) / 100));
const signed = (value: unknown) => (value === undefined ? '' : short(value).replace(/^(?!-)/, '+'));
const point = ({ x, y }: Raw) => `${short(x)},${short(y)}`;
