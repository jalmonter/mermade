import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryLicenses } from './vite.license.ts';

/**
 * Builds `npx mermade` in two runs: `--mode ui` for the editor page, then `--mode server` for the command.
 * Everything is bundled, so the published package has no dependencies to install.
 */
export default defineConfig(({ mode }) =>
  mode === 'ui'
    ? {
        plugins: [react(), tailwindcss(), libraryLicenses()],
        define: { 'process.env.NODE_ENV': '"production"' },
        build: { outDir: 'dist-cli/ui', rolldownOptions: { input: 'cli.html' } },
      }
    : {
        ssr: { noExternal: true },
        build: {
          ssr: 'src/cli/main.ts',
          outDir: 'dist-cli',
          emptyOutDir: false,
          target: 'node20',
          rolldownOptions: { output: { entryFileNames: 'cli.js' } },
        },
      },
);
