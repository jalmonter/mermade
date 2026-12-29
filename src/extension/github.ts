/** Everything that depends on how GitHub's pages are built. */

export const DIAGRAMS = 'section[data-type="mermaid"]';

/** The Mermaid source GitHub keeps next to the frame it draws a diagram in. */
export const diagramSource = (section: Element) => section.querySelector<HTMLElement>('[data-plain]')?.dataset.plain;

/** `owner/repo` on pages that show Markdown files: the repository's home page, folders, and files. */
export function repository(path: string): string | undefined {
  return /^\/([\w.-]+\/[\w.-]+)(?:\/?$|\/(?:blob|tree)\/)/.exec(path)?.[1];
}

/** The commit a page shows, from the data GitHub embeds in it. */
export function findCommit(doc: Document): string | undefined {
  for (const script of doc.querySelectorAll('script[data-target="react-app.embeddedData"]')) {
    const commit = /"currentOid":"([0-9a-f]{40,64})"/.exec(script.textContent)?.[1];
    if (commit) return commit;
  }
  return undefined;
}

const firstPath = location.pathname;

/** Pages opened by clicking around on GitHub keep the first page's data, so those are requested again. */
export async function currentCommit(): Promise<string> {
  const path = location.pathname;
  let commit = path === firstPath ? findCommit(document) : undefined;
  if (!commit) {
    const response = await fetch(path, { headers: { Accept: 'text/html' } });
    if (response.ok) commit = findCommit(new DOMParser().parseFromString(await response.text(), 'text/html'));
  }
  if (!commit) throw new Error("couldn't tell which commit this page shows");
  return commit;
}

/** Reads a file through github.com, which also works for private repositories the reader is signed in to. */
export async function readFile(repo: string, commit: string, path: string): Promise<string | undefined> {
  const response = await fetch(`/${repo}/raw/${commit}/${path}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${path}: GitHub answered with error ${response.status}`);
  return response.text();
}
