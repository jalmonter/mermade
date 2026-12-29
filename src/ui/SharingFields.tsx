import type { Sharing } from '../core/repo';

const BUTTON =
  'cursor-pointer rounded-md border border-line px-2 py-1.5 text-xs text-ink hover:bg-hover disabled:cursor-default disabled:opacity-40';

interface Props {
  sharing: Sharing;
  /** Nothing was changed yet, so there is nothing to share. */
  isDefault: boolean;
  onShare: () => void;
  onUnshare: () => void;
  onMatch: () => void;
}

/** Chooses whether a look belongs to this diagram or to every diagram in the repository. Applies on the next save. */
export function SharingFields({ sharing, isDefault, onShare, onUnshare, onMatch }: Props) {
  return (
    <div role="group" aria-label="Sharing" className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-muted">
      {sharing === 'same' && <p className="flex-1">Used by all diagrams in this repository.</p>}
      {sharing === 'different' && <p className="w-full">This diagram differs from the look shared by the repository.</p>}
      {sharing !== 'same' && (
        <button type="button" className={BUTTON} disabled={sharing === 'none' && isDefault} onClick={onShare}>
          {sharing === 'none' ? 'Use for all diagrams' : 'Update for all diagrams'}
        </button>
      )}
      {sharing === 'different' && (
        <button type="button" className={BUTTON} onClick={onMatch}>
          Go back to shared
        </button>
      )}
      {sharing !== 'none' && (
        <button type="button" className={BUTTON} onClick={onUnshare}>
          Stop sharing
        </button>
      )}
    </div>
  );
}
