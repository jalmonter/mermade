import { deserializeWorkspace, newLayout, serializeWorkspace, type Workspace } from './workspace';

/** The web editor, for links made in places that aren't a web page. */
export const WEB_EDITOR = 'https://jalmonter.github.io/mermade/';
/** Some apps cut off or refuse links longer than this. */
export const LONG_LINK = 8000;
const KEY = '#diagram=';
/** Far more than any diagram. Without a limit, a tiny link could unpack to fill the memory. */
const MAX_SIZE = 5_000_000;

/**
 * Puts the whole diagram in the part of a link after the `#`, which browsers don't send to the server.
 * It is a zipped workspace file, so it has the same checks and migrations.
 */
export async function makeLink(page: string, { mermaid, layout }: Workspace): Promise<string> {
  // Whoever opens it gets a copy with its own ID, zoomed to fit their screen.
  const { viewport: _, ...rest } = layout;
  const json = serializeWorkspace({ mermaid, layout: { ...rest, diagramId: 'link' } });
  const zipped = await read(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  let binary = '';
  for (const byte of zipped) binary += String.fromCharCode(byte);
  const code = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return page.replace(/#.*$/s, '') + KEY + code;
}

/** Reads the `#` part of a link. Returns nothing if there is no diagram in it, and throws if it is damaged. */
export async function readLink(hash: string): Promise<Workspace | undefined> {
  if (!hash.startsWith(KEY)) return undefined;
  let json: string;
  try {
    const binary = atob(hash.slice(KEY.length).replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    json = new TextDecoder('utf-8', { fatal: true }).decode(await read(stream, MAX_SIZE));
    JSON.parse(json);
  } catch {
    throw new Error('It may have been cut off when it was copied.');
  }
  const { mermaid, layout } = deserializeWorkspace(json);
  const { viewport: _, ...rest } = layout;
  return { mermaid, layout: { ...rest, diagramId: newLayout().diagramId } };
}

async function read(stream: ReadableStream<Uint8Array>, limit = Infinity): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    chunks.push(next.value);
    size += next.value.length;
    if (size > limit) {
      void reader.cancel();
      throw new Error('Too large');
    }
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
