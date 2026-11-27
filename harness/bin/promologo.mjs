#!/usr/bin/env node
// P7-449: the NEZUMI logo exactly as the title screen draws it (src/ui/title.ts, createLogo), cut out with a transparent
// background at 2x, for the promo clip's end card. Capture only.
//   node harness/bin/promologo.mjs [out.png]   (default harness/reports/promo/logo.png)
import { H } from './lib.mjs';
import { launch, openPage, startServer } from './browser.mjs';

const out = process.argv[2] || H('reports', 'promo', 'logo.png');
const server = await startServer();
const { browser } = await launch();
try {
  const { page, log } = await openPage(browser, `${server.url}index.html`, { width: 1600, height: 1000, dpr: 2 });
  const el = page.locator('.title-logo-mark').first();
  await el.waitFor({ state: 'visible', timeout: 120000 });
  // The seal's glyphs use the bundled font: wait for fonts, then a moment for any intro animation.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(4000);
  // Only the logo: hide every other thing on the page so the cut out is clean.
  await page.evaluate(() => {
    const keep = document.querySelector('.title-logo-mark');
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    for (const n of document.querySelectorAll('body *')) {
      if (n === keep || keep.contains(n) || n.contains(keep)) continue;
      n.style.visibility = 'hidden';
    }
    for (let n = keep; n; n = n.parentElement) { n.style.background = 'transparent'; n.style.opacity = '1'; n.style.filter = 'none'; n.style.animation = 'none'; n.style.transform = 'none'; }
    // Big, so the end card never upscales it (the SVG stays sharp at any size).
    Object.assign(keep.style, { position: 'fixed', left: '100px', top: '200px', width: '1200px', maxWidth: 'none', margin: '0', padding: '24px' });
  });
  await page.waitForTimeout(500);
  const box = await el.boundingBox();
  await el.screenshot({ path: out, omitBackground: true });
  console.log(`${out} ${JSON.stringify(box)} errors ${log.errors.length}`);
} finally {
  await browser.close();
  await server.close();
}
