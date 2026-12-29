import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Adds the project's license to an extension's folder. npm adds it to the command line tool by itself. */
export const license = (): Plugin => ({
  name: 'mermade-license',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'LICENSE', source: readFileSync('LICENSE', 'utf8') });
  },
});

const LIBRARIES_FILE = 'THIRD-PARTY-LICENSES.md';

/** Texts that Vite's list misses. */
const MISSING_TEXTS: Record<string, string> = {
  // Published from React's repository, without its license file.
  'react-compiler-runtime': 'node_modules/react/LICENSE',
  // Only its CSS is included, and Vite looks at JavaScript.
  tailwindcss: 'node_modules/tailwindcss/LICENSE',
};

/** Adds the licenses of the libraries that are bundled into a page. Most of them require it. */
export const libraryLicenses = (): Plugin => ({
  name: 'mermade-library-licenses',
  apply: 'build',
  config: () => ({ build: { license: { fileName: LIBRARIES_FILE } } }),
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const file = bundle[LIBRARIES_FILE];
      if (file?.type !== 'asset') return this.error(`Vite didn't create ${LIBRARIES_FILE}.`);
      const { version } = JSON.parse(readFileSync('node_modules/tailwindcss/package.json', 'utf8')) as { version: string };
      const list = `${String(file.source).trimEnd()}\n\n## tailwindcss - ${version} (MIT)\n`;
      file.source = list.replace(/^## (\S+) - .*\n(?=\n## |$(?![^]))/gm, (heading, name: string) => {
        const path = MISSING_TEXTS[name];
        if (!path) return this.error(`${name} has no license text. Find it and add it to MISSING_TEXTS in vite.license.ts.`);
        return `${heading}\n${readFileSync(path, 'utf8').trim()}\n`;
      });
    },
  },
});
