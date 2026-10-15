#!/usr/bin/env node
// P2B-006 light bake: AO plus one bounce of the region's practical lights per vertex of its static meshes, written to
// src/data/bake/<region>.<time>.bin (gzip, committed, at most 400 KB) with the layout hash of the build it was traced on.
//   node harness/bin/bakelight.mjs <region> --time night[,dawn] [--no-build]
// The tracer is src/render/bakeTrace.ts (three-mesh-bvh, the P2B-004 spike's): it runs in the game page (Chromium, the
// real build of the region with its textures and lights), behind `region('bake', {op: 'compute'})` on a page opened with
// ?bake=0, so the meshes are traced as built. Weather does not change a bake (always traced clear); the era is present.
// Bake every time of day a region is used at (night, dawn); a time without a file falls back to AO only.
// npm test fails when a file is stale (bakeFiles.test.ts) and names this command.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, parseArgs } from './lib.mjs';
import { npmRun, startServer, launch, openPage, waitReady, debugCall } from './browser.mjs';

const MAX_BYTES = 400 * 1024;
const args = parseArgs(process.argv.slice(2));
const region = args._[0];
const times = String(args.time || 'night').split(',').map((s) => s.trim()).filter(Boolean);
if (!region || args.help) {
  console.log('usage: node harness/bin/bakelight.mjs <region> --time night[,dawn] [--no-build]');
  process.exit(region ? 0 : 1);
}
const OUT = path.join(ROOT, 'src', 'data', 'bake');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (!args['no-build']) {
    const b = npmRun('build');
    if (!b.ok) throw new Error(`build failed: ${b.tail}`);
  }
  const server = await startServer();
  const { browser, gl } = await launch();
  console.log(`bakelight: ${region} at ${times.join(', ')} (${gl.renderer}${gl.software ? ', software GL' : ''})`);
  let failed = false;
  try {
    for (const time of times) {
      const t0 = Date.now();
      const { page, log } = await openPage(browser, `${server.url}index.html?debug=1&verify=1&bake=0&bakehash=1&quality=medium`, { width: 960, height: 540, dpr: 1 });
      const ready = await waitReady(page);
      if (!ready.ok) throw new Error(ready.reason);
      const staged = await page.evaluate(
        async ({ region, time }) => {
          const D = window.__nezumi.debug;
          await D.loadRegion(region, { time, weather: 'clear', era: 'present' });
          const t = performance.now();
          while (D.state().region !== region) {
            if (performance.now() - t > 30000) return `${region} never loaded`;
            await D.frames(1);
          }
          await D.frames(5);
          const v = D.region('bake');
          return v && v.state === 'off' ? null : `the page did not load the region with ?bake=0 (bake state ${v && v.state})`;
        },
        { region, time },
      );
      if (staged) throw new Error(staged);
      const r = await debugCall(page, 'region', ['bake', { op: 'compute' }], 20 * 60 * 1000);
      if (!r.ok) throw new Error(`compute: ${r.error}`);
      const { header, stats, hookHash, data } = r.value;
      if (!hookHash) throw new Error('the page did not record the build\'s layout hash (?bakehash=1)');
      if (hookHash !== header.hash) throw new Error(`the layout hash moved between the build (${hookHash}) and the bake (${header.hash}): something the hash reads changed at runtime`);
      if (log.errors.length) throw new Error(`console errors: ${log.errors.slice(0, 3).map((e) => e.text).join(' | ')}`);
      const raw = Buffer.from(data, 'base64');
      const gz = zlib.gzipSync(raw, { level: 9 });
      const file = path.join(OUT, `${region}.${time}.bin`);
      const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
      console.log(`  ${time}: ${header.meshes.length} meshes, ${header.verts} vertices, ${stats.lights} lights, ${header.rays} rays, tracer ${stats.tracerTriangles} triangles (BVH ${stats.tracerMs} ms), bake ${(stats.bakeMs / 1000).toFixed(1)} s, ${stats.rounds} refine rounds, +${stats.addedTriangles} triangles, mean AO ${stats.meanAo}, bounce max ${header.bounceMax}`);
      console.log(`  ${time}: hash ${header.hash}, ${kb(raw.length)} raw, ${kb(gz.length)} gzip, ${((Date.now() - t0) / 1000).toFixed(1)} s in all`);
      if (gz.length > MAX_BYTES) {
        console.log(`  ${time}: FAIL ${kb(gz.length)} is over the ${kb(MAX_BYTES)} limit (not written)`);
        failed = true;
      } else {
        fs.writeFileSync(file, gz);
        console.log(`  wrote ${path.relative(ROOT, file)}`);
      }
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close();
  }
  if (failed) process.exit(1);
  // dist/ was built before the new file existed: build again so the served game carries it (shoot.mjs, verify --no-build).
  if (!args['no-build']) {
    const b = npmRun('build');
    console.log(b.ok ? 'bakelight: rebuilt dist/ with the new bake' : `bakelight: WARNING the rebuild failed: ${b.tail}`);
  }
}

main().catch((e) => {
  console.error(`bakelight: ${e.message}`);
  process.exit(1);
});
