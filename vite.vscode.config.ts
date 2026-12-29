import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryLicenses, license } from './vite.license.ts';

/**
 * Builds the VS Code extension in three runs: `--mode ui` for the editor page, `--mode preview` for the script
 * in VS Code's Markdown preview, and `--mode host` for the extension.
 */
export default defineConfig(({ mode }) =>
  mode === 'ui'
    ? {
        plugins: [react(), tailwindcss(), libraryLicenses()],
        // The page is served from an address that isn't known in advance.
        base: './',
        define: { 'process.env.NODE_ENV': '"production"' },
        build: { outDir: 'dist-vscode/ui', rolldownOptions: { input: 'vscode.html' } },
      }
    : mode === 'preview'
      ? {
          plugins: [react(), tailwindcss(), libraryLicenses()],
          publicDir: false,
          define: { 'process.env.NODE_ENV': '"production"' },
          build: {
            outDir: 'dist-vscode/preview',
            lib: { entry: 'src/vscode/previewPage.ts', formats: ['es'], fileName: () => 'preview.js' },
            // The preview only runs the one file it is told about.
            rolldownOptions: { output: { codeSplitting: false } },
          },
        }
      : {
          plugins: [license()],
          // Holds the extension's manifest and README, which are copied as they are.
          publicDir: 'src/vscode/static',
          ssr: { noExternal: true, external: ['vscode'] },
          build: {
            ssr: 'src/vscode/main.ts',
            outDir: 'dist-vscode',
            emptyOutDir: false,
            copyPublicDir: true,
            target: 'node20',
            rolldownOptions: { external: ['vscode'], output: { format: 'cjs', entryFileNames: 'main.cjs' } },
          },
        },
);
