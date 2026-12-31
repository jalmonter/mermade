import type { Point } from '../core/workspace';
import type { Opened } from './diagrams';

/** Short text for people and models. `--json` has the same facts as data. */

const nameOf = ({ file, diagram, heading }: Opened) => `${file}, diagram ${diagram}${heading ? ` (${heading})` : ''}`;
const at = ({ x, y }: Point) => `${x},${y}`;
const shift = (offset: number) => (offset === 0 ? '' : offset > 0 ? `+${offset}` : `${offset}`);

export function describeProblems(opened: Opened): string {
  const { problems } = opened;
  if (problems.length === 0) return `${nameOf(opened)}: no problems`;
  return [
    `${nameOf(opened)}: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}`,
    ...problems.map((p) => `  ${p.message}`),
  ].join('\n');
}

export function describe(opened: Opened): string {
  const { direction, size, cards, groups, arrows } = opened;
  const box = (b: Opened['cards'][number] | Opened['groups'][number]) => `${at(b)} ${b.width}x${b.height}`;
  const lines = [`${nameOf(opened)}: ${direction}, ${size.width}x${size.height}`];
  for (const g of groups) lines.push(`  group ${g.id} ${box(g)}${g.inside ? ` in ${g.inside}` : ''}`);
  for (const c of cards) lines.push(`  card ${c.id} ${box(c)}${c.group ? ` in ${c.group}` : ''}`);
  for (const a of arrows) {
    const ends = `${a.from.side}${shift(a.from.offset)}>${a.to.side}${shift(a.to.offset)}`;
    const label = a.label ? `, label at ${at(a.label)} ${a.label.width}x${a.label.height}` : '';
    const crosses = a.crosses ? `, crosses ${a.crosses.join(', ')}` : '';
    lines.push(
      `  arrow ${a.id} ${ends}${a.lane ? ` lane=${a.lane}` : ''} through ${a.points.map(at).join(' ')}${label}${crosses}`,
    );
  }
  return `${lines.join('\n')}\n${describeProblems(opened)}`;
}
