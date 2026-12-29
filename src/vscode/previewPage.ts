import { mount } from '../extension/viewer';
import type { PreviewDiagram } from './messages';

/** Runs in VS Code's Markdown preview, and draws the diagrams that `preview.ts` left a place for. */

const drawn = new Map<HTMLElement, { data: string; unmount: () => void }>();

function draw() {
  for (const [host, { unmount }] of drawn) {
    if (host.isConnected) continue;
    unmount();
    drawn.delete(host);
  }
  for (const place of document.querySelectorAll<HTMLElement>('.mermade-diagram[data-mermade]')) {
    const data = place.dataset.mermade!;
    const before = drawn.get(place);
    if (before?.data === data) continue;
    // The preview changes the element in place, but an element can only be drawn into once.
    const host = before ? (place.cloneNode(false) as HTMLElement) : place;
    if (before) {
      host.style.minHeight = `${place.offsetHeight}px`;
      place.replaceWith(host);
      before.unmount();
      drawn.delete(place);
      setTimeout(() => host.removeAttribute('style'), 500);
    }
    show(host, data);
  }
}

function show(host: HTMLElement, data: string) {
  const { source, ...files } = JSON.parse(data) as PreviewDiagram;
  const showSource = (error: unknown) => {
    console.error('Mermade:', error);
    const code = document.createElement('pre');
    code.textContent = source;
    (host.shadowRoot ?? host).replaceChildren(code);
  };
  let unmount = () => {};
  try {
    unmount = mount(host, { source, ...files, onCrash: showSource });
  } catch (error) {
    showSource(error);
  }
  drawn.set(host, { data, unmount });
}

// Otherwise a double-click on a card would leave the preview for the text.
document.addEventListener(
  'dblclick',
  (event) => {
    if (event.target instanceof Element && event.target.closest('.mermade-diagram')) event.stopPropagation();
  },
  true,
);
window.addEventListener('vscode.markdown.updateContent', draw);
draw();
