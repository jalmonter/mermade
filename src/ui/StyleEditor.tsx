import { useState } from 'react';
import { styleSharing, type SharedStyles } from '../core/repo';
import type { Layout } from '../core/workspace';
import type { WorkspaceStore } from '../core/store';
import {
  baseOf,
  BORDER_STYLES,
  isStyle,
  lookFields,
  MAX_BORDER,
  MAX_RADIUS,
  hasOwnCardColors,
  pageLook,
  type CardLook,
  type PageMode,
  type StyleName,
} from '../core/styles';
import { ColorField, NumberField, SelectField, TextField } from './fields';
import { SharingFields } from './SharingFields';

export const STYLE_NAMES: Record<StyleName, string> = {
  plainCard: 'Plain card',
  mainCard: 'Main card',
  pillCard: 'Pill card',
  accentCard: 'Accent card',
  slotCard: 'Slot card',
};
const FIELD_NAMES: Record<keyof CardLook, string> = {
  fill: 'Background color',
  border: 'Border color',
  borderStyle: 'Border style',
  borderWidth: 'Border width',
  radius: 'Corner radius',
  titleColor: 'Title color',
  textColor: 'Text color',
  pillFill: 'Pill background',
  pillBorder: 'Pill border',
  pillText: 'Pill text',
  slotFill: 'Slot background',
  slotBorder: 'Slot border',
  slotHighlight: 'Slot highlight',
};
const BORDER_NAMES = { solid: 'Solid', dashed: 'Dashed', none: 'None' };
const BUTTON =
  'cursor-pointer rounded-md border border-line px-2 py-1.5 text-xs text-ink hover:bg-hover disabled:cursor-default disabled:opacity-40';

interface Props {
  mode: PageMode;
  store: WorkspaceStore;
  layout: Layout;
  shared?: SharedStyles;
  name: string;
  nodeId: string;
  canCreate: boolean;
}

export function StyleEditor({ mode, store, layout, shared, name, nodeId, canCreate }: Props) {
  const [problem, setProblem] = useState<string>();
  const { styles } = layout;
  const look = pageLook(name, layout, mode);
  const isCustom = !isStyle(name);
  const sharing = shared ? styleSharing(name, layout, shared) : 'none';
  const patch = (key: keyof CardLook, value: string | number | undefined) => store.patchStyle(name, { [key]: value }, key);

  return (
    <fieldset className="col-span-2 grid grid-cols-2 items-start gap-3 border-t border-line pt-3">
      <legend className="sr-only">Look</legend>
      <p className="col-span-2 text-xs text-muted">
        These change every card in this diagram that uses “{isCustom ? name : STYLE_NAMES[name]}”.
        {mode === 'dark' &&
          !hasOwnCardColors(name, styles) &&
          ' Once you choose a color, the style uses its light colors for the rest, on dark pages too.'}
      </p>
      {lookFields(baseOf(name, styles)).map((key) => {
        if (key === 'borderStyle') {
          return (
            <SelectField
              key={key}
              label={FIELD_NAMES[key]}
              value={look[key]}
              options={BORDER_STYLES.map((s) => [s, BORDER_NAMES[s]] as const)}
              onChange={(value) => patch(key, value)}
            />
          );
        }
        if (key === 'borderWidth' || key === 'radius') {
          return (
            <NumberField
              key={key}
              label={FIELD_NAMES[key]}
              min={0}
              max={key === 'radius' ? MAX_RADIUS : MAX_BORDER}
              step={key === 'radius' ? 1 : 0.5}
              value={look[key]}
              onCommit={(value) => patch(key, value)}
            />
          );
        }
        return <ColorField key={key} label={FIELD_NAMES[key]} value={look[key]} onChange={(value) => patch(key, value)} />;
      })}
      {shared && !sharing && (
        <p className="col-span-2 text-xs text-muted">
          This diagram has its own theme. To share this look, share the theme first, in the Theme menu.
        </p>
      )}
      {shared && sharing && (
        <SharingFields
          sharing={sharing}
          isDefault={!isCustom && !styles?.has(name)}
          onShare={() => store.shareStyle(name)}
          onUnshare={() => store.unshareStyle(name)}
          onMatch={() => store.matchSharedStyle(name)}
        />
      )}
      <div className="col-span-2 flex items-end gap-2">
        <TextField
          label="Save as a new style"
          placeholder="Name, then Enter"
          value=""
          disabled={!canCreate}
          onCommit={(text) => setProblem(text.trim() ? store.createStyle(nodeId, text.trim()) : undefined)}
        />
        <button
          type="button"
          className={BUTTON}
          disabled={!isCustom && !styles?.has(name)}
          onClick={() => store.removeStyle(name)}
        >
          {!isCustom ? 'Restore default look' : sharing === 'none' ? 'Delete this style' : 'Delete for all diagrams'}
        </button>
      </div>
      <div role="alert" className="col-span-2 text-xs text-danger-ink empty:hidden">
        {problem}
      </div>
    </fieldset>
  );
}
