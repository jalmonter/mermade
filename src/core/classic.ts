import { flowchart } from '@mermaid-js/diagram-flowchart';
import { createMermaid } from '@mermaid-js/mermaid-base';

/** Draws the source with Mermaid's own renderer. Loaded on demand, since only the classic view needs it. */

export interface ClassicDrawing {
  svg: string;
  width: number;
  height: number;
}

const mermaid = createMermaid();
// `classic` is Mermaid's traditional look. A theme set in the source still wins.
mermaid.initialize({ startOnLoad: false, theme: 'classic', securityLevel: 'strict' });
const ready = mermaid.registerPlugins([flowchart]);

/** Throws if the source has a syntax error. */
export async function drawClassic(source: string): Promise<ClassicDrawing> {
  await ready;
  const { svg, width, height } = await mermaid.render('mermade-classic', source);
  return { svg, width, height };
}
