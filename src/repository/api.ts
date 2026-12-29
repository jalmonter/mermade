/** What the editor page and the program behind it send each other. */

export interface DiagramRef {
  /** Path from the repository's root, with forward slashes. */
  file: string;
  /** Position among all the Mermaid blocks in the file. */
  index: number;
}
export interface DiagramEntry extends DiagramRef {
  line: number;
  heading?: string;
  name?: string;
  hasLayout: boolean;
  /** Another diagram has the same name. */
  isDuplicate: boolean;
}
export interface DiagramList {
  repository: string;
  diagrams: DiagramEntry[];
}
/** What is on disk. */
export interface DiagramFiles {
  source: string;
  layout?: string;
  /** The contents of `.mermade/styles.json`. */
  styles?: string;
}
export interface OpenedDiagram extends DiagramRef, DiagramFiles {
  suggestedName: string;
}
/** The index can change when blocks were added above the diagram. */
export interface SavedDiagram extends DiagramFiles {
  index: number;
}
export interface SaveRequest extends DiagramRef, DiagramFiles {
  layout: string;
  /** What the page last loaded or saved, to notice changes made elsewhere. */
  base: DiagramFiles;
}
