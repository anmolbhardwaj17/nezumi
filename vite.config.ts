/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';

export default defineConfig({
  base: './',
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 19)) },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
  server: { port: 5173 },
  // .worktrees/ holds the regression sweep checkout (harness/bin/sweep.mjs); its tests must not run twice.
  test: { exclude: [...configDefaults.exclude, '.worktrees/**'] },
});
