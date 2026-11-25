/// <reference types="vitest" />
import fs from 'node:fs';
import os from 'node:os';
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import { webHeadPlugin } from './build/webHeadPlugin.mjs';
import { shipPlugin } from './build/shipPlugin.mjs';

// P6-056: a test worker holds about 0.4 GB and a whole core. Twelve of them beside a verify's browsers is what starves a Mac with 18 GB
// and its swap nearly full, so the pool shrinks by the machine's load when the run starts: 12 when idle, never under 4.
const CORES = os.availableParallelism();
const TEST_WORKERS = Math.min(CORES, Math.max(4, CORES - Math.round(os.loadavg()[0] ?? 0)));

// P7-197: two builds. `npm run build` (dist/) is the verify build: the debug API on `?debug=1`, plain asset names, no service
// worker; every harness tool runs it. `npm run build:ship` (vite mode `ship`, dist-ship/) is what players get: no debug API
// (__SHIP__ folds it away), content hashed asset files, a service worker and the _headers cache rules (build/shipPlugin.mjs).
// Both print the download size per region.
export default defineConfig(({ mode }) => {
  const ship = mode === 'ship';
  return {
    base: './',
    // P2B-001: favicon, theme colour, description, Open Graph and Twitter tags, icons, web manifest and share image.
    // The site URL for absolute share links: VITE_SITE_URL, then CF_PAGES_URL, then https://nezumi.pages.dev (src/web/pageHead.ts).
    plugins: [webHeadPlugin(), shipPlugin({ ship })],
    define: {
      __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 19)),
      // P7-194: the version string in the title's corner comes from package.json.
      __APP_VERSION__: JSON.stringify(String((JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '0.0.0')),
      __SHIP__: JSON.stringify(ship),
    },
    build: {
      outDir: ship ? 'dist-ship' : 'dist',
      chunkSizeWarningLimit: 2000,
      rolldownOptions: {
        // P7-372: the dialogue loader's glob (src/narrative/dialogueData.ts) also covers the files a mission script imports
        // itself (M01, M02 and 28 more): those stay in the boot chunk with their script, which is what we want, so the
        // 30 "dynamic import will not move module" notes about them are dropped. Any other such note still prints.
        onLog(level, log, handler) {
          if (log.code === 'INEFFECTIVE_DYNAMIC_IMPORT' && /src\/data\/dialogue\/[A-Za-z0-9_]+\.json/.test(log.message)) return;
          handler(level, log);
        },
      },
    },
    server: { port: 5173 },
    // .worktrees/ holds the regression sweep checkout (harness/bin/sweep.mjs); its tests must not run twice.
    // Timeouts (P2-093, P2B-108, P4-051, P6-056): wall time only catches a test that waits for ever. P6-056: five route tests that take 4
    // to 12 s all ended together at about 420 s, past their 300 and 400 s timers: the whole machine stalled beside two verify runs, none of
    // them was slow. So 900 s for a test and a hook, under verify's 1200 s test step; a file may only raise them.
    // Real slowness is caught in CPU time, which a busy machine does not stretch:
    // src/testing/cpuCap.setup.ts caps every test (and its watchdog thread kills a test that spins past the cap, which no
    // wall timer can interrupt), and src/testing/cpuBudget.ts gives tighter budgets (navmesh, region builds).
    test: {
      exclude: [...configDefaults.exclude, '.worktrees/**'],
      testTimeout: 900_000,
      hookTimeout: 900_000,
      maxWorkers: TEST_WORKERS,
      setupFiles: ['src/testing/cpuCap.setup.ts'],
    },
  };
});
