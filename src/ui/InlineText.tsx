import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

/** Text on the canvas that is being changed. */
export interface Editing {
  kind: 'card' | 'edge' | 'group';
  id: string;
  /** Which text of a card: its title and subtitle, its pill, or one of its slots. */
  part: 'text' | 'pill' | number;
}
/** Without `text` nothing changes. With `addNext`, a connected card comes after this one. */
export type FinishEdit = (text?: string, addNext?: boolean) => void;

interface Props {
  label: string;
  value: string;
  /** Shift+Enter starts a new line. */
  multiline?: boolean;
  /** False while it can't be seen, because hidden fields can't have the focus. */
  isShown?: boolean;
  onFinish: FinishEdit;
}

/** A field that looks like the text it replaces, and grows with it. */
export function InlineText({ label, value, multiline = false, isShown = true, onFinish }: Props) {
  const [draft, setDraft] = useState(value);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Closing the field also makes it lose focus. */
  const isDone = useRef(false);
  useEffect(() => {
    if (!isShown) return;
    // Scrolling would shift the canvas inside its frame.
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [isShown]);
  const finish: FinishEdit = (text, addNext) => {
    if (isDone.current) return;
    isDone.current = true;
    onFinish(text === value ? undefined : text, addNext);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const isNewLine = event.key === 'Enter' && event.shiftKey && multiline;
    if (event.key === 'Escape') finish();
    else if (event.key === 'Enter' && !isNewLine) finish(draft);
    else if (event.key === 'Tab') finish(draft, !event.shiftKey);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const cell = 'col-start-1 row-start-1 text-center font-[inherit] break-words whitespace-pre-wrap';
  return (
    <span className="nodrag nopan nowheel pointer-events-auto inline-grid max-w-full cursor-text align-top">
      {/* Gives the field its size. The extra character makes room for an empty last line. */}
      <span aria-hidden className={`${cell} invisible min-w-4`}>
        {`${draft}\u200b`}
      </span>
      <textarea
        ref={field}
        aria-label={label}
        rows={1}
        value={draft}
        onChange={(event) => setDraft(multiline ? event.target.value : event.target.value.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={onKeyDown}
        onBlur={() => finish(draft)}
        // Its own width would stretch the card.
        className={`${cell} h-full w-0 min-w-full resize-none overflow-hidden bg-transparent p-0 text-inherit outline-none`}
      />
    </span>
  );
}
