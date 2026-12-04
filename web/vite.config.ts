import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import pkg from './package.json';

export default defineConfig({
  plugins: [react()],
  // Version shown in the sidebar; editing "version" in package.json restarts the dev server with the new value.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // The browser calls /api/... on the Vite origin; Vite forwards it to Express.
    proxy: { '/api': { target: 'http://localhost:4000', changeOrigin: true } },
  },
});
