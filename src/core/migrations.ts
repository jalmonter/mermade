/**
 * Upgrades saved files, so the rest of the code only knows the current format.
 *
 * To change the format: raise `VERSION`, add a step from the previous version to `STEPS`, and add
 * a saved file of the old version to the tests. Never change a step that has been released.
 * Layouts inside Mermaid blocks go through the same steps, see `HOLDS` in `embed.ts`.
 */

/** Shared by workspaces, layouts, and `.mermade/styles.json`. */
export const VERSION = 4;

type Raw = Record<string, unknown>;
export type FileKind = 'workspace' | 'layout';

/** `STEPS[n]` turns version `n` into `n + 1`. Files aren't validated yet, so steps leave alone what they don't recognize. */
const STEPS: Record<number, Partial<Record<FileKind, (raw: Raw) => Raw>>> = {
  // Colors were the same on every page. Now there is a set for light pages and one for dark pages. Also new: `theme`.
  1: {
    layout: (raw) => {
      if (!isObject(raw.colors)) return raw;
      const { light, dark, ...both } = raw.colors;
      const merge = (own: unknown) => (own === undefined || isObject(own) ? { ...both, ...own } : own);
      return { ...raw, colors: { light: merge(light), dark: merge(dark) } };
    },
  },
  // 2: pill text and slot names moved into the Mermaid labels. That needs both files, so `moveTextToLabels` does it.
  // 3: arrows can have a `lane`. Older files just don't have any.
};

/** Returns the file in the current version. Throws an Error with a readable message if that isn't possible. */
export function migrate(kind: FileKind, raw: Raw): Raw {
  const { version } = raw;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error(`${kind}.version must be a whole number from 1 to ${VERSION}`);
  }
  if (version > VERSION) throw new Error(`This ${kind} was saved by a newer version of Mermade`);
  let current = raw;
  for (let from = version; from < VERSION; from++) current = STEPS[from]?.[kind]?.(current) ?? current;
  return { ...current, version: VERSION };
}

function isObject(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
