import { useEffect, useId, useRef, useState } from 'react';
import { isColor } from '../core/styles';

const INPUT =
  'w-full rounded-md border border-line bg-field px-2 py-1 text-sm text-ink hover:border-line-strong focus-visible:border-link focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50';
// Browsers give lists a different height than text fields.
const ONE_LINE = `${INPUT} h-7.5`;

function Labeled({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="mb-1 block text-xs text-muted">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

interface TextProps {
  label: string;
  value: string;
  multiline?: boolean;
  placeholder?: string;
  disabled?: boolean;
  /** Starts with the text selected, ready to be typed over. */
  isSelected?: boolean;
  onCommit: (value: string) => void;
}

/** Commits when the field loses focus or on Enter, so each edit is a single undo step. */
export function TextField({ label, value, multiline, placeholder, disabled, isSelected, onCommit }: TextProps) {
  const [draft, setDraft] = useState(value);
  const pending = useRef<string>(undefined);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  });
  useEffect(() => {
    pending.current = undefined;
    setDraft(value);
  }, [value]);

  const commit = () => {
    const text = pending.current;
    pending.current = undefined;
    if (text === undefined || text === value) return;
    commitRef.current(text);
    // If the edit was refused, `value` stays as it was. Show that rather than the draft.
    setDraft(value);
  };
  // Clicking the canvas can remove the field without a blur event. Don't lose the text.
  useEffect(
    () => () => {
      if (pending.current !== undefined) commitRef.current(pending.current);
      pending.current = undefined;
    },
    [],
  );

  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isSelected) input.current?.select();
  }, [isSelected]);

  const props = {
    value: draft,
    placeholder,
    disabled,
    className: INPUT,
    onChange: (e: { target: { value: string } }) => {
      pending.current = e.target.value;
      setDraft(e.target.value);
    },
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !(multiline && e.shiftKey) && !e.nativeEvent.isComposing) {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        pending.current = undefined;
        setDraft(value);
      }
    },
  };
  return (
    <Labeled label={label}>
      {(id) =>
        multiline ? (
          <textarea id={id} rows={2} {...props} />
        ) : (
          <input ref={input} id={id} type="text" {...props} className={ONE_LINE} />
        )
      }
    </Labeled>
  );
}

interface NumberProps {
  label: string;
  value: number | undefined;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  onCommit: (value: number | undefined) => void;
}

/** An empty field means "use the default". Out-of-range numbers are ignored. */
export function NumberField({ label, value, placeholder, min = -2000, max = 2000, step = 1, onCommit }: NumberProps) {
  const [draft, setDraft] = useState(value?.toString() ?? '');
  useEffect(() => setDraft(value?.toString() ?? ''), [value]);
  return (
    <Labeled label={label}>
      {(id) => (
        <input
          id={id}
          type="number"
          className={ONE_LINE}
          value={draft}
          placeholder={placeholder}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            setDraft(e.target.value);
            if (e.target.value === '') {
              if (!e.target.validity.badInput) onCommit(undefined);
              return;
            }
            const next = Number(e.target.value);
            if (Number.isFinite(next) && next >= min && next <= max) onCommit(next);
          }}
          onBlur={() => setDraft(value?.toString() ?? '')}
        />
      )}
    </Labeled>
  );
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  disabled?: boolean;
  onChange: (value: T) => void;
}

export function SelectField<T extends string>({ label, value, options, disabled, onChange }: SelectProps<T>) {
  return (
    <Labeled label={label}>
      {(id) => (
        <select id={id} className={ONE_LINE} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
          {options.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
    </Labeled>
  );
}

interface ColorProps {
  label: string;
  value: string;
  /** A word that can be used instead of a hex code. */
  keyword?: string;
  onChange: (value: string) => void;
}

/** A color picker with the hex code next to it. */
export function ColorField({ label, value, keyword, onChange }: ColorProps) {
  // The picker only understands six digits.
  const short = /^#(.)(.)(.)$/.exec(value);
  const picker = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : value.slice(0, 7);
  return (
    <div className="flex min-w-0 items-end gap-2">
      <TextField
        label={label}
        value={value}
        onCommit={(text) => {
          const hex = text.trim().replace(/^#?/, '#').toLowerCase();
          if (isColor(hex)) onChange(hex);
          else if (keyword && hex === `#${keyword}`) onChange(keyword);
        }}
      />
      <input
        type="color"
        aria-label={`${label} picker`}
        className="h-7.5 w-9 shrink-0 cursor-pointer rounded-md border border-line bg-field p-0.5"
        value={value === keyword ? '#808080' : picker}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
