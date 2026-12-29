import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { libraryLicenses } from './vite.license.ts';

export default defineConfig({ plugins: [react(), tailwindcss(), libraryLicenses()] });
