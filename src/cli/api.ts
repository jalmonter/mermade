import type { Edit } from '../core/edits';
import type { Inspection } from '../core/inspect';
import type { Direction } from '../core/parse';
import type { PageMode } from '../core/styles';

/** What the program asks the page that draws diagrams. Everything in it has to survive JSON. */
export interface PageApi {
  open: (diagram: { block: string; styles?: string; mode: PageMode }) => Promise<void>;
  inspect: () => Promise<Inspection>;
  /** The Mermaid block, with its layout. */
  block: () => Promise<string>;
  /** All of them are applied, or the first problem is thrown. */
  edit: (edits: Edit[]) => Promise<void>;
  /** Places every card again, or only some of them. */
  tidy: (options: { cards?: string[]; direction?: Direction }) => Promise<void>;
  /** An image as a data URL. `maxSide` makes a large PNG smaller. */
  capture: (format: 'png' | 'svg', options?: { scale?: number; maxSide?: number }) => Promise<string>;
}
