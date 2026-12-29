import { useCallback, useState, useSyncExternalStore } from 'react';

const KEY = 'mermade:panel';
/** The code panel's share of the page, in percent. */
export const PANEL_MIN = 15;
export const PANEL_MAX = 80;

/** One size for each arrangement: beside the diagram, or above it when the page is narrow. */
type Side = 'beside' | 'above';
const USUAL: Record<Side, number> = { beside: 38, above: 40 };
interface Saved extends Record<Side, number> {
  isHidden: boolean;
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    const size = (side: Side) => (typeof raw[side] === 'number' ? clamp(raw[side]) : USUAL[side]);
    return { beside: size('beside'), above: size('above'), isHidden: raw.isHidden === true };
  } catch {
    return { ...USUAL, isHidden: false };
  }
}

const clamp = (size: number) => Math.min(PANEL_MAX, Math.max(PANEL_MIN, size));

// The same width as Tailwind's `md`.
const wide = window.matchMedia('(min-width: 48rem)');
const watch = (listener: () => void) => {
  wide.addEventListener('change', listener);
  return () => wide.removeEventListener('change', listener);
};

/** The size of the code panel, and whether it is shown. Remembered for every diagram. */
export function usePanel() {
  const [saved, setSaved] = useState(load);
  const side: Side = useSyncExternalStore(watch, () => wide.matches) ? 'beside' : 'above';
  const change = useCallback((patch: (old: Saved) => Partial<Saved>) => {
    setSaved((old) => {
      const next = { ...old, ...patch(old) };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // It still applies until the page closes.
      }
      return next;
    });
  }, []);
  return {
    isHidden: saved.isHidden,
    size: saved[side],
    isBeside: side === 'beside',
    toggle: () => change((old) => ({ isHidden: !old.isHidden })),
    /** Without a size, goes back to the usual one. */
    resize: (size?: number) => change(() => ({ [side]: size === undefined ? USUAL[side] : clamp(size) })),
  };
}
export type Panel = ReturnType<typeof usePanel>;
