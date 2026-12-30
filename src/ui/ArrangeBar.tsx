import type { Alignment } from '../core/arrange';
import { IconButton, type Glyph } from './controls';

const ALIGNMENTS: [Alignment, Glyph, string][] = [
  ['left', 'alignLeft', 'Align left'],
  ['center', 'alignCenter', 'Align centers in a column'],
  ['right', 'alignRight', 'Align right'],
  ['top', 'alignTop', 'Align top'],
  ['middle', 'alignMiddle', 'Align centers in a row'],
  ['bottom', 'alignBottom', 'Align bottom'],
];
const BAR =
  'flex max-w-[max(13rem,calc(100cqw-20rem))] flex-wrap items-center justify-center gap-y-1 rounded-lg border border-line bg-raised p-1 text-xs text-ink shadow-lg';
const TEXT_BUTTON = 'h-7 cursor-pointer rounded-md px-2.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-link';

interface Props {
  count: number;
  /** Missing for the cards of a group, which are already together. */
  onGroup?: () => void;
  onAlign: (to: Alignment) => void;
  onDistribute: (axis: 'x' | 'y') => void;
  onTidy: () => void;
}

/** What can be done with several cards at once. */
export function ArrangeBar({ count, onGroup, onAlign, onDistribute, onTidy }: Props) {
  return (
    <div role="toolbar" aria-label="Arrange cards" className={BAR}>
      {onGroup && (
        <button type="button" onClick={onGroup} className={`${TEXT_BUTTON} hover:bg-hover`}>
          Group {count} cards
        </button>
      )}
      {ALIGNMENTS.map(([to, icon, label]) => (
        <IconButton key={to} icon={icon} label={label} onClick={() => onAlign(to)} />
      ))}
      {count > 2 && (
        <>
          <IconButton icon="spaceAcross" label="Space evenly across" onClick={() => onDistribute('x')} />
          <IconButton icon="spaceDown" label="Space evenly down" onClick={() => onDistribute('y')} />
        </>
      )}
      <IconButton icon="tidy" label="Tidy up these cards" onClick={onTidy} />
    </div>
  );
}

/** Shown with an arrangement that hasn't been kept yet. */
export function KeepBar({ onKeep, onCancel }: { onKeep: () => void; onCancel: () => void }) {
  return (
    <div role="status" className={`${BAR} gap-x-1`}>
      <span className="px-2">Keep this arrangement?</span>
      <button type="button" title="Keep (Enter)" onClick={onKeep} className={`${TEXT_BUTTON} bg-pressed font-medium`}>
        Keep
      </button>
      <button type="button" title="Cancel (Escape)" onClick={onCancel} className={`${TEXT_BUTTON} hover:bg-hover`}>
        Cancel
      </button>
    </div>
  );
}
