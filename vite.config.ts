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
  // Timeouts (P2-093, P2B-108, P4-051): wall time only catches a test that waits for ever. Under a load of 60 to 180 (a
  // sweep, a gate, a second full test run) the heaviest test ran 58 s and its file 147 s, so 300 s per test and 420 s per
  // hook; a file may only raise them. Real slowness is caught in CPU time, which a busy machine does not stretch:
  // src/testing/cpuCap.setup.ts caps every test (and its watchdog thread kills a test that spins past the cap, which no
  // wall timer can interrupt), and src/testing/cpuBudget.ts gives tighter budgets (navmesh, region builds).
  test: {
    exclude: [...configDefaults.exclude, '.worktrees/**'],
    testTimeout: 300_000,
    hookTimeout: 420_000,
    setupFiles: ['src/testing/cpuCap.setup.ts'],
  },
});
