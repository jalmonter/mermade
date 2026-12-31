import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryLicenses, license } from './vite.license.ts';

/**
 * Builds the command line tool in two runs: `--mode page` for the script that draws diagrams in a browser without
 * a window, and `--mode node` for the program that starts it.
 */
export default defineConfig(({ mode }) =>
  mode === 'page'
    ? {
        plugins: [react(), tailwindcss(), libraryLicenses()],
        publicDir: false,
        define: { 'process.env.NODE_ENV': '"production"' },
        build: {
          outDir: 'dist-cli/page',
          lib: { entry: 'src/cli/page.tsx', formats: ['es'], fileName: () => 'page.js' },
          rolldownOptions: { output: { codeSplitting: false } },
        },
      }
    : {
        plugins: [license(), libraryLicenses()],
        publicDir: false,
        // Playwright finds its own files next to it, so it can't be bundled.
        ssr: { noExternal: true, external: ['playwright-core'] },
        build: {
          ssr: 'src/cli/main.ts',
          outDir: 'dist-cli',
          emptyOutDir: false,
          target: 'node20',
          rolldownOptions: {
            external: ['playwright-core'],
            output: { format: 'es', entryFileNames: 'mermade.mjs', codeSplitting: false },
          },
        },
      },
);
