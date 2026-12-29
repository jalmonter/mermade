import { useId, useState } from 'react';
import { ICONS, type IconName } from '../core/styles';
import { GlyphIcon } from './controls';
import { Icon } from './icons';

const nameOf = (icon: IconName) => (icon === 'cpu' ? 'CPU' : icon[0].toUpperCase() + icon.slice(1));

interface Props {
  value: IconName;
  onChange: (icon: IconName) => void;
}

/** A button that opens a grid of icons under it. The grid stays open, so several can be tried on the card. */
export function IconPicker({ value, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="min-w-0">
        <span id={`${id}-label`} className="mb-1 block text-xs text-muted">
          Icon
        </span>
        <button
          type="button"
          id={`${id}-button`}
          aria-labelledby={`${id}-label ${id}-button`}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className="flex h-7.5 w-full cursor-pointer items-center gap-2 rounded-md border border-line bg-field px-2 text-sm text-ink hover:border-line-strong focus-visible:border-link focus-visible:outline-none"
        >
          <Icon name={value} className="size-4" />
          <span className="flex-1 truncate text-left">{nameOf(value)}</span>
          <GlyphIcon name="chevron" className={`size-3.5 text-muted ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {isOpen && (
        <div
          role="radiogroup"
          aria-label="Icons"
          className="col-span-2 grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-1 rounded-md border border-line bg-field p-1.5"
        >
          {ICONS.map((icon) => (
            // Real radio buttons, so the arrow keys work.
            <label
              key={icon}
              title={nameOf(icon)}
              className="relative flex h-8 cursor-pointer items-center justify-center rounded text-muted hover:bg-hover hover:text-ink has-checked:bg-pressed has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-link"
            >
              <input
                type="radio"
                name={id}
                aria-label={nameOf(icon)}
                checked={icon === value}
                onChange={() => onChange(icon)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
              {icon === 'none' ? <span className="text-[10px]">None</span> : <Icon name={icon} />}
            </label>
          ))}
        </div>
      )}
    </>
  );
}
