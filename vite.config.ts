/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import { webHeadPlugin } from './build/webHeadPlugin.mjs';

export default defineConfig({
  base: './',
  // P2B-001: favicon, theme colour, description, Open Graph and Twitter tags, icons, web manifest and share image.
  // The site URL for absolute share links: VITE_SITE_URL, then CF_PAGES_URL, then https://nezumi.pages.dev (src/web/pageHead.ts).
  plugins: [webHeadPlugin()],
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 19)) },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
  server: { port: 5173 },
  // .worktrees/ holds the regression sweep checkout (harness/bin/sweep.mjs); its tests must not run twice.
  // Timeouts that tolerate a loaded machine (P2-093): measured alone (2026-10-10, 1052 tests, 17 s wall), the slowest single
  // test takes 7.6 s (gaitIk gallop probe) and the slowest hooks about 2 s; a verify browser or a second run beside it slows
  // them 2 to 3 times. 30 s per test and 60 s per hook keep a real hang visible without failing a busy run.
  test: { exclude: [...configDefaults.exclude, '.worktrees/**'], testTimeout: 30_000, hookTimeout: 60_000 },
});
