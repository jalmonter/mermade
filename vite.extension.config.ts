import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryLicenses, license } from './vite.license.ts';

/**
 * Builds the browser extension, one file per run: `--mode content` for the script that runs on every page,
 * which can't use imports, then `--mode viewer` for the module it loads when a page has a named diagram.
 */
export default defineConfig(({ mode }) => {
  const isContent = mode === 'content';
  return {
    plugins: [react(), tailwindcss(), isContent ? license() : libraryLicenses()],
    // Holds the manifest, which is copied as it is.
    publicDir: isContent ? 'src/extension/static' : false,
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: 'dist-extension',
      emptyOutDir: isContent,
      lib: {
        entry: isContent ? 'src/extension/content.ts' : 'src/extension/viewer.tsx',
        formats: [isContent ? 'iife' : 'es'],
        name: 'mermade',
        fileName: () => `${mode}.js`,
      },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  };
});
