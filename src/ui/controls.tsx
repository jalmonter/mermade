import { useEffect, useRef, type ReactNode } from 'react';

const PATHS = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  theme:
    'M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.5-1.1-2.7 0-1 .8-1.6 1.8-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8ZM7.5 11.5h.01M10.5 7.5h.01M15 7.5h.01',
  arrange: 'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5',
  export: 'M12 15V3M7.5 7.5 12 3l4.5 4.5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6',
  code: 'M4 5h16v14H4ZM10 5v14',
  add: 'M12 5v14M5 12h14',
  alignLeft: 'M4 3v18M8 7h12M8 7v3h12V7M8 14h7v3H8Z',
  alignCenter: 'M12 3v4M12 10v4M12 17v4M5 7h14v3H5ZM8 14h8v3H8Z',
  alignRight: 'M20 3v18M4 7h12v3H4ZM9 14h7v3H9Z',
  alignTop: 'M3 4h18M7 8v12h3V8ZM14 8v7h3V8Z',
  alignMiddle: 'M3 12h4M10 12h4M17 12h4M7 5v14h3V5ZM14 8v8h3V8Z',
  alignBottom: 'M3 20h18M7 4v12h3V4ZM14 9v7h3V9Z',
  spaceAcross: 'M4 3v18M20 3v18M9.5 8h5v8h-5Z',
  spaceDown: 'M3 4h18M3 20h18M8 9.5h8v5H8Z',
  tidy: 'M3 9h6v6H3ZM15 3h6v6h-6ZM15 15h6v6h-6ZM9 12h3M15 6h-3v12h3',
  chevron: 'm7 10 5 5 5-5',
};
export type Glyph = keyof typeof PATHS;

export function GlyphIcon({ name, className = 'size-4' }: { name: Glyph; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-link';
const QUIET = `flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-ink hover:bg-hover ${FOCUS}`;

/** A labeled button inside a panel. */
export function Button(props: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`h-7 cursor-pointer rounded-md border border-line px-2.5 text-xs text-ink hover:bg-hover disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${FOCUS}`}
    />
  );
}

interface IconButtonProps {
  icon: Glyph;
  label: string;
  /** Shown in the tooltip after the label. */
  shortcut?: string;
  disabled?: boolean;
  /** For buttons that turn something on and off. */
  pressed?: boolean;
  onClick: () => void;
}

export function IconButton({ icon, label, shortcut, disabled, pressed, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      className={`${QUIET} disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent`}
    >
      <GlyphIcon name={icon} />
    </button>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}

export function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex h-7 rounded-md bg-hover p-0.5">
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`flex-1 cursor-pointer rounded px-2 text-xs whitespace-nowrap text-muted hover:text-ink aria-pressed:bg-pressed aria-pressed:text-ink ${FOCUS}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** Closes after choosing a `MenuItem`, on Escape, and when focus or a click lands elsewhere. */
export function Menu({ icon, label, children }: { icon: Glyph; label: string; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      if (!details.current!.contains(event.target as Node)) details.current!.open = false;
    };
    // Capture, because the canvas stops these events from bubbling.
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('focusin', close, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('focusin', close, true);
    };
  }, []);
  return (
    <details
      ref={details}
      // In a narrow toolbar, menus line up with its edge instead of their button, so they fit.
      className="group relative @max-lg/toolbar:static"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        details.current!.open = false;
        details.current!.querySelector('summary')!.focus();
      }}
    >
      <summary title={label} className={`${QUIET} list-none group-open:bg-hover`}>
        <GlyphIcon name={icon} />
        {/* Only the icon is left when the toolbar is narrow. */}
        <span className="sr-only @4xl/toolbar:not-sr-only">{label}</span>
        <GlyphIcon name="chevron" className="-mx-0.5 size-3 text-muted" />
      </summary>
      <div
        className="absolute right-0 @max-lg/toolbar:right-2 z-20 mt-1.5 max-h-[calc(100vh-4rem)] w-max min-w-52 overflow-y-auto rounded-lg border border-line bg-raised p-1 shadow-xl"
        onClick={(event) => {
          if ((event.target as Element).closest('[data-closes-menu]')) details.current!.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

export function MenuItem(props: { children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      data-closes-menu
      {...props}
      className={`block w-full cursor-pointer rounded px-2 py-1.5 text-left text-xs text-ink hover:bg-hover disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${FOCUS}`}
    />
  );
}

export const MenuHeading = ({ children }: { children: ReactNode }) => (
  <p className="px-2 pt-1.5 pb-1 text-xs text-muted">{children}</p>
);
export const MenuDivider = () => <hr className="my-1 border-line-soft" />;
