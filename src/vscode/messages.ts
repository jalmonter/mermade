import type { DiagramRef, SaveRequest } from '../repository/api';

/** What the editor page asks of the extension. Requests with an ID get a reply. */
export type Request =
  | { type: 'open'; id: number }
  | { type: 'save'; id: number; request: SaveRequest }
  | { type: 'confirm'; id: number; question: string }
  | { type: 'showSource' }
  | { type: 'draft'; draft?: SaveRequest }
  | { type: 'download'; name: string; base64: string };
export type Reply = { id: number; value: unknown } | { id: number; error: string };

/** Put in the page by the extension. */
export type PageData = DiagramRef;

/** A diagram in the Markdown preview, with the contents of its files. */
export interface PreviewDiagram {
  /** Its number in the file. */
  name: string;
  /** All the text of the Mermaid block, with its layout if it has one. */
  block: string;
  styles?: string;
}

/** What VS Code passes to a command chosen from the menu of a diagram in the preview. */
export interface PreviewContext {
  webviewSection: 'mermade';
  mermadeFile: string;
  mermadeBlock: string;
  /** Position among the flowcharts in the file. */
  mermadeNumber: number;
}
