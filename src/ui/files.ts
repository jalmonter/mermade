import { toBlob, toSvg } from 'html-to-image';

const IMAGE_MARGIN = 32;

type Download = (name: string, content: Blob) => void;
let customDownload: Download | undefined;

/** For places where a page can't download files itself. */
export function handleDownloads(handler: Download): void {
  customDownload = handler;
}

export function download(name: string, content: Blob | string, type = 'text/plain'): void {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  if (customDownload) return customDownload(name, blob);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers read the URL only after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Captures the whole diagram at full size, however the canvas is scrolled or zoomed. */
export async function captureDiagram(format: 'png' | 'svg'): Promise<Blob> {
  const viewport = document.querySelector<HTMLElement>('.react-flow__viewport');
  const parts = [...(viewport?.querySelectorAll('.react-flow__node, .react-flow__edge-path, [data-edge-label]') ?? [])];
  if (!viewport || parts.length === 0) throw new Error('There is no diagram to export yet.');

  const { a: zoom, e: panX, f: panY } = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
  const pane = viewport.parentElement!.getBoundingClientRect();
  const boxes = parts.map((part) => part.getBoundingClientRect());
  const toX = (x: number) => (x - pane.left - panX) / zoom;
  const toY = (y: number) => (y - pane.top - panY) / zoom;
  const left = toX(Math.min(...boxes.map((b) => b.left))) - IMAGE_MARGIN;
  const top = toY(Math.min(...boxes.map((b) => b.top))) - IMAGE_MARGIN;
  const width = Math.ceil(toX(Math.max(...boxes.map((b) => b.right))) + IMAGE_MARGIN - left);
  const height = Math.ceil(toY(Math.max(...boxes.map((b) => b.bottom))) + IMAGE_MARGIN - top);

  const options = {
    width,
    height,
    backgroundColor: getComputedStyle(viewport).getPropertyValue('--canvas').trim(),
    style: { width: `${width}px`, height: `${height}px`, transform: `translate(${-left}px, ${-top}px)` },
    exclude: ['.react-flow__handle', '.react-flow__edge-interaction', '.react-flow__nodesselection'],
    // Only system fonts are used, so there is nothing to embed.
    skipFonts: true,
    pixelRatio: 2,
  };
  if (format === 'svg') return (await fetch(await toSvg(viewport, options))).blob();
  const blob = await toBlob(viewport, options);
  if (!blob) throw new Error("The browser couldn't create the image.");
  return blob;
}

/** Copies something that is still being made. Browsers only allow it right after a click, so it can't wait for that. */
export const copy = (type: 'text/plain' | 'image/png', content: Promise<Blob>): Promise<void> =>
  navigator.clipboard.write([new ClipboardItem({ [type]: content })]);
