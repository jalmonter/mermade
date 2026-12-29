export interface Picture {
  url: string;
  svg: string;
  width: number;
  height: number;
}

const MAX_PNG_SIDE = 8192;

/** Draws the source as a self-contained image on white. */
export async function classicPicture(source: string): Promise<Picture> {
  const { drawClassic } = await import('../core/classic');
  const { svg, width, height } = await drawClassic(source);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  // Mermaid sizes the drawing to its container. An image file needs a size of its own.
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  root.style.maxWidth = '';
  root.style.backgroundColor = '#ffffff';
  const text = new XMLSerializer().serializeToString(doc);
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, svg: text, width, height };
}

export async function classicFile(source: string, format: 'png' | 'svg'): Promise<Blob> {
  const { url, svg, width, height } = await classicPicture(source);
  if (format === 'svg') return new Blob([svg], { type: 'image/svg+xml' });
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = Math.min(2, MAX_PNG_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (!blob) throw new Error("The browser couldn't create the image.");
  return blob;
}
