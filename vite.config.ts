import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 19)) },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
  server: { port: 5173 },
});
