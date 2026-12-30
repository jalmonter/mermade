import { useRef, type ReactNode } from 'react';
import { IMPORT_TYPES } from '../core/files';
import { DEFAULT_GRID } from '../core/geometry';
import type { Direction } from '../core/parse';
import type { WorkspaceState, WorkspaceStore } from '../core/store';
import { colorSharing, hasOwnColors } from '../core/repo';
import { resolveColors, type PageMode } from '../core/styles';
import { PAGE } from '../core/themes';
import { Button, Choice, IconButton, Menu, MenuDivider, MenuHeading, MenuItem } from './controls';
import { ColorField } from './fields';
import { SharingFields } from './SharingFields';
import type { Panel } from './usePanel';
import { ThemePicker } from './ThemePicker';

export type ViewMode = 'interactive' | 'classic';
const VIEWS: [ViewMode, string][] = [
  ['interactive', 'Interactive'],
  ['classic', 'Classic'],
];

export type ExportFormat = 'workspace' | 'mermaid' | 'layout' | 'png' | 'svg';
const EXPORTS: [ExportFormat, string][] = [
  ['workspace', 'Workspace (.mermade.json)'],
  ['mermaid', 'Mermaid source (.mmd)'],
  ['layout', 'Layout (.layout.json)'],
  ['png', 'PNG image'],
  ['svg', 'SVG image'],
];
const MODE_NAMES: [PageMode, string][] = [
  ['light', 'Light page'],
  ['dark', 'Dark page'],
];
const COLOR_NAMES = { canvas: 'Canvas', arrow: 'Arrows', label: 'Arrow labels' };
const DIRECTIONS: [Direction, string][] = [
  ['LR', 'Right'],
  ['TB', 'Down'],
  ['RL', 'Left'],
  ['BT', 'Up'],
];
const GRIDS: [number, string][] = [
  [1, 'Off'],
  [8, '8 px'],
  [16, '16 px'],
  [32, '32 px'],
];
const isMac = /Mac|iP(hone|ad)/.test(navigator.platform);
const UNDO_KEY = isMac ? '⌘Z' : 'Ctrl+Z';
const REDO_KEY = isMac ? '⇧⌘Z' : 'Ctrl+Y';

/** What the toolbar shows for a diagram that belongs to a repository. */
export interface RepositoryBar {
  title: ReactNode;
  save: ReactNode;
}

interface Props {
  store: WorkspaceStore;
  state: WorkspaceState;
  repositoryBar?: RepositoryBar;
  panel: Panel;
  view: ViewMode;
  /** The colors being shown and edited. */
  mode: PageMode;
  onModeChange: (mode: PageMode) => void;
  onViewChange: (view: ViewMode) => void;
  /** The direction being shown, which may not be kept yet. */
  direction?: Direction;
  /** Shows a new arrangement of the whole diagram, to be kept or not. */
  onArrange: (direction?: Direction) => void;
  onNew: () => void;
  onOpenExample: () => void;
  onImport: (file: File) => void;
  onExport: (format: ExportFormat) => void;
  onCopy: (what: 'link' | 'image') => void;
  /** Missing unless a diagram from a link is open, and there is another one to go back to. */
  onBack?: () => void;
}

export function Toolbar({
  store,
  state,
  repositoryBar,
  panel,
  view,
  onViewChange,
  mode,
  onModeChange,
  direction,
  onArrange,
  onNew,
  onOpenExample,
  onImport,
  onExport,
  onCopy,
  onBack,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const colors = resolveColors(mode, state.layout);
  const grid = state.layout.grid ?? DEFAULT_GRID;
  const grids = GRIDS.some(([size]) => size === grid) ? GRIDS : [...GRIDS, [grid, `${grid} px`] as const];
  const hasCards = (state.graph?.nodes.length ?? 0) > 0;
  const exports = (
    <>
      <MenuHeading>Share</MenuHeading>
      <MenuItem onClick={() => onCopy('link')}>Copy link</MenuItem>
      <MenuItem onClick={() => onCopy('image')} disabled={!hasCards}>
        Copy image
      </MenuItem>
      <MenuDivider />
      <MenuHeading>Export</MenuHeading>
      {EXPORTS.map(([format, name]) => (
        <MenuItem key={format} onClick={() => onExport(format)}>
          {name}
        </MenuItem>
      ))}
    </>
  );
  return (
    // Above the canvas, so the menus are too.
    <header className="@container/toolbar relative z-30 border-b border-line-soft bg-surface">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5">
        <div className={`flex min-w-0 flex-1 items-center gap-1 ${repositoryBar ? 'basis-72' : 'basis-24'}`}>
          <IconButton icon="code" label="Code panel" pressed={!panel.isHidden} onClick={panel.toggle} />
          {repositoryBar?.title ?? <h1 className="px-1 text-sm font-semibold">Mermade</h1>}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-1 gap-y-1.5">
          <IconButton icon="undo" label="Undo" shortcut={UNDO_KEY} disabled={!state.canUndo} onClick={store.undo} />
          <IconButton icon="redo" label="Redo" shortcut={REDO_KEY} disabled={!state.canRedo} onClick={store.redo} />
          <Divider />
          {/* These only affect the interactive view. */}
          {view === 'interactive' && (
            <>
              <Menu icon="theme" label="Theme">
                <div className="flex w-66 flex-col gap-3 p-2">
                  <ThemePicker theme={state.layout.theme} mode={mode} onChange={store.setTheme} />
                  <Choice label="Page" options={MODE_NAMES} value={mode} onChange={onModeChange} />
                  {(['canvas', 'arrow', 'label'] as const).map((key) => (
                    <ColorField
                      key={key}
                      label={COLOR_NAMES[key]}
                      value={colors[key]}
                      keyword={key === 'canvas' ? PAGE : undefined}
                      onChange={(value) => store.patchColors(mode, { [key]: value }, key)}
                    />
                  ))}
                  <Button
                    onClick={() => store.patchColors(mode, { canvas: undefined, arrow: undefined, label: undefined }, 'reset')}
                  >
                    Restore theme colors
                  </Button>
                  {state.shared && (
                    <SharingFields
                      sharing={colorSharing(state.layout, state.shared)}
                      isDefault={!hasOwnColors(state.layout)}
                      onShare={store.shareColors}
                      onUnshare={store.unshareColors}
                      onMatch={store.matchSharedColors}
                    />
                  )}
                </div>
              </Menu>
              <Menu icon="arrange" label="Arrange">
                <MenuHeading>Snap to grid</MenuHeading>
                <div className="px-2 pb-1.5">
                  <Choice
                    label="Snap to grid"
                    options={grids.map(([size, name]) => [String(size), name] as const)}
                    value={String(grid)}
                    onChange={(size) => store.setGrid(Number(size))}
                  />
                </div>
                <MenuDivider />
                {state.graph && state.graph.nodes.length > 0 && direction && (
                  <>
                    <MenuHeading>Direction</MenuHeading>
                    <div className="px-2 pb-1.5">
                      <Choice label="Direction" options={DIRECTIONS} value={direction} onChange={onArrange} />
                    </div>
                  </>
                )}
                <MenuItem onClick={() => onArrange()} disabled={!state.graph?.nodes.length}>
                  Tidy up
                </MenuItem>
              </Menu>
            </>
          )}
          {repositoryBar ? (
            <Menu icon="export" label="Export">
              {exports}
            </Menu>
          ) : (
            <Menu icon="file" label="File">
              <MenuItem onClick={onNew}>New diagram</MenuItem>
              <MenuItem onClick={onOpenExample}>Open example</MenuItem>
              <MenuItem onClick={() => fileInput.current!.click()}>Import…</MenuItem>
              {onBack && <MenuItem onClick={onBack}>Back to my diagram</MenuItem>}
              <MenuDivider />
              {exports}
            </Menu>
          )}
          {/* Moves to its own line when the toolbar is very narrow. */}
          <div className="flex items-center gap-1">
            <Divider />
            <Choice label="View" options={VIEWS} value={view} onChange={onViewChange} />
            {repositoryBar && <div className="ml-2">{repositoryBar.save}</div>}
          </div>
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        hidden
        accept={IMPORT_TYPES}
        aria-label="Import a file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clear it, so choosing the same file again still counts as a change.
          event.target.value = '';
          if (file) onImport(file);
        }}
      />
    </header>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-4 w-px bg-line" />;
