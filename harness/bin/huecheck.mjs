#!/usr/bin/env node
// Hue flood check (P7-229): does one hue flood the frame, or does the base stay calm with colour only near the lights?
// Usage: node harness/bin/huecheck.mjs a.png b.png ...     measure these shots
//        node harness/bin/huecheck.mjs --glob <prefix>     every harness/reports/shots/<prefix>*.png
//        add --gate to exit 1 when any shot is over the limit
// Also importable: hueShot(path) returns {file, cast, castHue, warm, flood, floodHue, verdict}.
//
// The rule it measures is written in src/render/baseLook.ts (BASE_HUE_LIMIT) and decisions.md 2026-11-13: the base of a
// frame (every pixel but its brightest 12%: walls, floor, the rat, the dark) is near neutral; warm colour lives on the
// light sources and their pools. Measures (Oklab on a 320 px downscale):
// - cast: the chroma of the base pixels' mean colour (how strongly the whole base leans one way), castHue its hue in degrees
//   (Oklab: 30 to 90 red to orange to yellow, 180 to 260 teal to blue).
// - warm: share of the base pixels that are clearly warm (chroma over 0.04 and hue 20 to 100 degrees).
// - flood: the share of all chroma (in the base) that sits in the single largest 30 degree hue bin.
// - lit (P7-292): the chroma of the lit pixels' mean colour (lightness between the 40% and 98% shares and at least 0.25:
//   the characters, the lit floor; not the dark, not the tubes), litHue its hue. Over litCast (0.05) for a magenta, pink, red,
//   green or cyan hue (a blue one: coolCast; red to red orange, hue 10 to 40: litRedCast 0.07, P7-311; orange to yellow is
//   the warm share's job) it is a single hue flood (the M30 neon, the M49 neon).
// FAIL is never set here: the gate is scenario hue_all (P7-230, the same measure on screen, harness/verify/hue_all.json).
// WARN when the base cast is over BASE_HUE_LIMIT.cast (a cool cast, hue 110 to 300: over coolCast), or warm over
// BASE_HUE_LIMIT.warm, or the lit cast over its limit. --gate exits 1 on any WARN. A view framed on a lamp's own pool (the den shrine's
// candles, a desk lamp, inside a wooden locker) may WARN by design: judge it by eye (is the warm on and round the light?).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ROOT } from './lib.mjs';

// Mirrors BASE_HUE_LIMIT in src/render/baseLook.ts (kept equal by src/render/baseLook.test.ts).
export const HUE_LIMIT = { cast: 0.04, warm: 0.4, baseShare: 0.88, chroma: 0.04, coolCast: 0.07, warmHue: [20, 100], coolHue: [110, 300], litCast: 0.05, litFrom: 0.4, litTo: 0.98, litMin: 0.25, litWarmHue: [40, 100], litCoolHue: [225, 300], litRedCast: 0.07, litRedHue: [10, 40] };

/** P7-292: the limit on a lit cast of hue h (baseLook.ts litCastLimit): null for a warm hue (the warm share judges it). */
export function litLimit(h) {
  // P7-311: red to red orange (a red neon or lantern flood) has its own limit; only orange to yellow is the warm share's.
  if (h >= HUE_LIMIT.litRedHue[0] && h < HUE_LIMIT.litRedHue[1]) return HUE_LIMIT.litRedCast;
  if (h >= HUE_LIMIT.litWarmHue[0] && h <= HUE_LIMIT.litWarmHue[1]) return null;
  if (h >= HUE_LIMIT.litCoolHue[0] && h <= HUE_LIMIT.litCoolHue[1]) return HUE_LIMIT.coolCast;
  return HUE_LIMIT.litCast;
}

const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
/** sRGB 0..255 to Oklab [L, a, b]. */
export function oklab(r8, g8, b8) {
  const r = lin(r8 / 255), g = lin(g8 / 255), b = lin(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const hueDeg = (a, b) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

/** The measures of one shot (see the header). */
export async function hueShot(file) {
  const { data, info } = await sharp(file).removeAlpha().resize(320, null, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const px = new Array(n);
  for (let i = 0; i < n; i++) px[i] = oklab(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]);
  const Ls = px.map((p) => p[0]).sort((x, y) => x - y);
  const cut = Ls[Math.min(n - 1, Math.floor(n * HUE_LIMIT.baseShare))];
  let sa = 0, sb = 0, nb = 0, warm = 0, chromaSum = 0;
  const bins = new Array(12).fill(0);
  for (const [L, a, b] of px) {
    if (L > cut) continue;
    nb++;
    sa += a;
    sb += b;
    const c = Math.hypot(a, b);
    const h = hueDeg(a, b);
    chromaSum += c;
    bins[Math.floor(h / 30) % 12] += c;
    if (c > HUE_LIMIT.chroma && h >= HUE_LIMIT.warmHue[0] && h <= HUE_LIMIT.warmHue[1]) warm++;
  }
  const ma = sa / Math.max(1, nb), mb = sb / Math.max(1, nb);
  const cast = Math.hypot(ma, mb);
  const top = bins.indexOf(Math.max(...bins));
  const flood = chromaSum > 0 ? bins[top] / chromaSum : 0;
  const warmShare = warm / Math.max(1, nb);
  const castHue = hueDeg(ma, mb);
  const cool = castHue >= HUE_LIMIT.coolHue[0] && castHue <= HUE_LIMIT.coolHue[1];
  // P7-292: the lit subject's cast (the characters, the lit floor and walls; not the dark, not the light sources).
  const lo = Math.max(HUE_LIMIT.litMin, Ls[Math.floor(n * HUE_LIMIT.litFrom)]);
  const hi = Ls[Math.min(n - 1, Math.floor(n * HUE_LIMIT.litTo))];
  let la = 0, lb = 0, nl = 0;
  for (const [L, a, b] of px) {
    if (L < lo || L > hi) continue;
    nl++;
    la += a;
    lb += b;
  }
  const litCast = nl ? Math.hypot(la / nl, lb / nl) : 0;
  const litHue = hueDeg(la / Math.max(1, nl), lb / Math.max(1, nl));
  const litLim = litLimit(litHue);
  const litOver = litLim !== null && litCast > litLim;
  const verdict = cast > (cool ? HUE_LIMIT.coolCast : HUE_LIMIT.cast) || warmShare > HUE_LIMIT.warm || litOver ? 'WARN' : 'ok';
  return { file: path.basename(file), cast: +cast.toFixed(4), castHue: Math.round(castHue), warm: +warmShare.toFixed(3), lit: +litCast.toFixed(4), litHue: Math.round(litHue), flood: +flood.toFixed(3), floodHue: top * 30 + 15, verdict };
}

async function main() {
  const args = process.argv.slice(2);
  let files = [];
  let gate = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--gate') gate = true;
    else if (args[i] === '--glob') {
      const pre = args[++i] ?? '';
      const dir = path.join(ROOT, 'harness/reports/shots');
      files.push(...fs.readdirSync(dir).filter((f) => f.startsWith(pre) && f.endsWith('.png')).sort().map((f) => path.join(dir, f)));
    } else files.push(args[i]);
  }
  if (!files.length) {
    console.log('usage: huecheck.mjs a.png b.png ... | --glob <shot prefix>');
    process.exit(1);
  }
  let warns = 0;
  for (const f of files) {
    const r = await hueShot(f);
    if (r.verdict === 'WARN') warns++;
    console.log(`${r.verdict.padEnd(4)} ${r.file.padEnd(44)} cast ${r.cast.toFixed(3)} @${String(r.castHue).padStart(3)}  warm ${(r.warm * 100).toFixed(0).padStart(3)}%  lit ${r.lit.toFixed(3)} @${String(r.litHue).padStart(3)}  flood ${(r.flood * 100).toFixed(0).padStart(3)}% @${r.floodHue}`);
  }
  console.log(`${files.length} shots, ${warns} over the hue limit`);
  if (gate && warns) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
