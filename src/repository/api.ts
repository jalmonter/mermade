/** What the editor page and the program behind it send each other. */

export interface DiagramRef {
  /** Path from the repository's root, with forward slashes. */
  file: string;
  /** Position among all the Mermaid blocks in the file. */
  index: number;
}
/** What is on disk. */
export interface DiagramFiles {
  /** All the text of the Mermaid block, with its layout. */
  block: string;
  /** The contents of `.mermade/styles.json`. */
  styles?: string;
}
export interface OpenedDiagram extends DiagramRef, DiagramFiles {
  /** The closest heading above the diagram. */
  heading?: string;
}
/** The index can change when blocks were added above the diagram. */
export interface SavedDiagram extends DiagramFiles {
  index: number;
}
export interface SaveRequest extends DiagramRef, DiagramFiles {
  /** What the page last loaded or saved, to notice changes made elsewhere. */
  base: DiagramFiles;
}
