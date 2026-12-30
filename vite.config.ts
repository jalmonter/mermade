import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryLicenses } from './vite.license.ts';

/** Builds the web editor. */
export default defineConfig({
  plugins: [react(), tailwindcss(), libraryLicenses()],
  // GitHub Pages serves it from a folder.
  base: './',
});
