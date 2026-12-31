import type { PageMode } from '../core/styles';
import { isSameTheme, THEME_NAMES, themeOf, type ThemeName } from '../core/themes';
import { useCanvasColor } from './usePageMode';

interface Props {
  theme?: ThemeName;
  /** The kind of page to show the previews for. */
  mode: PageMode;
  onChange: (theme: ThemeName) => void;
}

export function ThemePicker({ theme, mode, onChange }: Props) {
  const canvasColor = useCanvasColor(mode);
  return (
    <div role="group" aria-label="Theme" className="grid w-60 grid-cols-3 gap-2">
      {THEME_NAMES.map((name) => {
        const { label, colors, looks, darkLooks } = themeOf(name);
        const { canvas, arrow } = colors[mode];
        return (
          <button
            key={name}
            type="button"
            aria-pressed={isSameTheme(name, theme)}
            onClick={() => onChange(name)}
            className="cursor-pointer rounded-md border border-line p-1 text-xs text-ink hover:border-line-strong aria-pressed:border-link aria-pressed:ring-1 aria-pressed:ring-link"
          >
            <span
              aria-hidden
              className="mb-1 flex h-9 items-center justify-center rounded-sm"
              style={{ background: canvasColor(canvas) }}
            >
              {(['mainCard', 'accentCard'] as const).map((style, i) => {
                const { fill, border, radius } = (mode === 'dark' ? darkLooks : looks)[style];
                return (
                  <span key={style} className="flex items-center">
                    {i > 0 && <span className="h-px w-2" style={{ background: arrow }} />}
                    <span
                      className="h-4 w-5 border"
                      style={{ background: fill, borderColor: border, borderRadius: radius / 3 }}
                    />
                  </span>
                );
              })}
            </span>
            {label}
          </button>
        );
      })}
    </div>
  );
}
