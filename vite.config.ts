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
  // Timeouts (P2-093, P2B-108): wall time only catches hangs. Under a load of 45 to 85 (a verify browser, flakecheck --load,
  // a second test run) region builds and rat variant probes run 4 to 8 times their idle wall time (12 s at load 40), so
  // 120 s per test and 180 s per hook. Real slowness is caught in CPU time, which a busy machine does not stretch:
  // src/testing/cpuCap.setup.ts caps every test, and src/testing/cpuBudget.ts gives tighter budgets (navmesh, region builds).
  test: {
    exclude: [...configDefaults.exclude, '.worktrees/**'],
    testTimeout: 120_000,
    hookTimeout: 180_000,
    setupFiles: ['src/testing/cpuCap.setup.ts'],
  },
});
