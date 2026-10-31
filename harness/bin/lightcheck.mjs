#!/usr/bin/env node
// Readability check for game screenshots: is the scene bright enough to play, even at night, and not washed out white?
// Usage: node harness/bin/lightcheck.mjs            check every shot listed in harness/reports/latest.json
//        node harness/bin/lightcheck.mjs a.png b.png check these files
// Also importable: checkShots(paths) returns [{file, mean, p05, p50, p90, dark, white, verdict, darkVerdict, brightVerdict, block}]
// (block: null or {x, y, w, h, area}).
//
// Calibrated on our own shots (2026-10-07): the night rain street, which reads well, has mean luminance 0.12 with
// 48% near-black pixels. The TEST mission shots Anmol flagged as unplayable have mean 0.02 with 87% near-black.
// FAIL: mean < 0.06 or more than 70% of pixels near black (luminance < 0.05). WARN: mean < 0.09 or more than 55% near black.
// A scenario that is dark on purpose (a blackout beat) sets "darkOk": "<reason>" in scenarios.json and is reported, not failed.
// One shot that is dark on purpose (a frame held half way to black) is listed by file name in the scenario's
// "darkOkShots": { "<name>.png": "<reason>" } (P2-176/P2-177): only that frame is exempt, the scenario's other shots are judged.
//
// Whiteout (P5-080): a veil over the whole frame (an additive haze film blew the koban vent A view white in P5-017 and
// the mean check passed it). Even the darkest 5% of the frame is light: p05 luma. Calibrated on 24264 shots of
// harness/reports (2026-10-31): the koban film p05 0.77 (mean 0.86); the palest honest views p05 0.42 to 0.50 (the test
// course, the koban file aisle), the koban stairs 0.62; pale interiors reach mean 0.81, so the mean is not used.
// FAIL: p05 > 0.68 or more than 25% of pixels near white (every channel 230+), the koban_views limits. WARN: p05 > 0.6 or
// more than 15% near white. A shot that is pale on purpose (an overcast sky filling the frame) is listed by file name in
// the scenario's "brightOkShots": { "<name>.png": "<reason>" } and is reported 'bright-ok', not failed; a scenario whose
// every shot may be pale (the art bench's texture close ups) sets "brightOk": "<reason>". Neither excuses a black block.
//
// Black block (P4-046): a shot also FAILs when one contiguous pure black area (every channel below 4/255) looks pasted on:
// at least 2.5% of the frame, enclosed on 3 or 4 sides (not a letterbox bar or a band running off both edges), solid
// (90% of its bounding box), every enclosed side a straight line, chunky (short side at least 10% of the frame height
// and a quarter of the long side) and a hard edge on every enclosed side (the scene just outside is brighter than 10/255). P4-023 shipped such a
// block over the rat that the mean (0.163) never caught. Natural darkness (night sky, shadow with noise or a gradient, a
// dark band under a counter) misses at least one rule: calibrated on 8638 shots of harness/reports (P4-046), where only
// the P4-023 frame was a block. darkOk does not exempt a block: it is a render bug, not a dark beat.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PATHS, ROOT, readJSON } from './lib.mjs';

export const LIMITS = { failMean: 0.06, failDark: 0.70, warnMean: 0.09, warnDark: 0.55, black: 0.05, failP05: 0.68, failWhite: 0.25, warnP05: 0.6, warnWhite: 0.15, white: 230 };

/** The dark and bright verdicts of a shot's measures (mean, dark share, p05 luma, near white share). Pure. */
export function levelVerdicts({ mean, dark, p05, white }) {
  const darkVerdict = mean < LIMITS.failMean || dark > LIMITS.failDark ? 'FAIL' : mean < LIMITS.warnMean || dark > LIMITS.warnDark ? 'WARN' : 'ok';
  const brightVerdict = p05 > LIMITS.failP05 || white > LIMITS.failWhite ? 'FAIL' : p05 > LIMITS.warnP05 || white > LIMITS.warnWhite ? 'WARN' : 'ok';
  return { darkVerdict, brightVerdict };
}

// Black block rules (P4-046, see the header). black: a pixel is pure black when every channel is below this (0..255).
// work: the analysis grid is about this many cells wide; a cell is black only when every source pixel in it is, so noise
// breaks a shadow up. minArea: share of the frame. minSides: sides not on the frame border. minFill: share of the
// bounding box. minStraight: share of each enclosed side's boundary within tolerance of one or two straight lines.
// minEdge: median brightness (max channel, 0..255) just outside each enclosed side (the softest side counts). minAspect: short side over long side.
// minSide: short side over the frame height.
export const BLOCK = { black: 4, minArea: 0.025, work: 640, minSides: 3, minFill: 0.9, minStraight: 0.9, minEdge: 10, minAspect: 0.25, minSide: 0.1 };

/** Share of a side's boundary positions (one per row or column) within tolerance of the best one or two piece
 *  least squares line (two pieces allow a perspective corner). The first and last 4% (the corners) are left out. */
function sideFit(v) {
  const n = v.length;
  const trim = Math.max(1, Math.round(n * 0.04));
  const a = v.slice(trim, n - trim);
  const m = a.length;
  if (m < 6) return 0;
  const P = [new Float64Array(m + 1), new Float64Array(m + 1), new Float64Array(m + 1), new Float64Array(m + 1), new Float64Array(m + 1)];
  for (let i = 0; i < m; i++) { P[0][i + 1] = P[0][i] + i; P[1][i + 1] = P[1][i] + i * i; P[2][i + 1] = P[2][i] + a[i]; P[3][i + 1] = P[3][i] + i * a[i]; P[4][i + 1] = P[4][i] + a[i] * a[i]; }
  const fit = (s, e) => { const k = e - s; const sx = P[0][e] - P[0][s], sxx = P[1][e] - P[1][s], sy = P[2][e] - P[2][s], sxy = P[3][e] - P[3][s], syy = P[4][e] - P[4][s]; const d = k * sxx - sx * sx; const b = d ? (k * sxy - sx * sy) / d : 0; const c = (sy - b * sx) / k; const sse = syy - 2 * b * sxy - 2 * c * sy + b * b * sxx + 2 * b * c * sx + k * c * c; return { b, c, sse }; };
  const minSeg = Math.max(4, Math.round(m * 0.15));
  let best = { k: m, f1: fit(0, m), f2: null, sse: fit(0, m).sse };
  for (let k = minSeg; k <= m - minSeg; k++) { const f1 = fit(0, k), f2 = fit(k, m); if (f1.sse + f2.sse < best.sse) best = { k, f1, f2, sse: f1.sse + f2.sse }; }
  const tol = Math.max(1.5, m * 0.02);
  let ok = 0;
  for (let i = 0; i < m; i++) { const f = i < best.k ? best.f1 : best.f2; if (Math.abs(a[i] - (f.b * i + f.c)) <= tol) ok++; }
  return ok / m;
}

/** Every pure black area of at least BLOCK.minArea in a raw RGB(A) buffer, largest first, with its measures and
 *  `block: true` when it passes every rule. Pure: unit tested on synthetic frames (lightcheck.test.mjs). */
export function findBlackBlocks(data, width, height, channels = 3, opt = {}) {
  const o = { ...BLOCK, ...opt };
  const c = Math.max(1, Math.round(width / o.work));
  const gw = Math.floor(width / c), gh = Math.floor(height / c);
  const cmax = new Uint8Array(gw * gh), cmean = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let mx = 0, s = 0;
    for (let yy = 0; yy < c; yy++) { let p = ((gy * c + yy) * width + gx * c) * channels; for (let xx = 0; xx < c; xx++, p += channels) { const v = Math.max(data[p], data[p + 1], data[p + 2]); if (v > mx) mx = v; s += v; } }
    cmax[gy * gw + gx] = mx; cmean[gy * gw + gx] = s / (c * c);
  }
  const lab = new Int32Array(gw * gh).fill(-1);
  const stack = new Int32Array(gw * gh);
  const out = [];
  const minCells = o.minArea * gw * gh;
  for (let start = 0; start < gw * gh; start++) {
    if (lab[start] !== -1 || cmax[start] >= o.black) continue;
    const id = start; let sp = 0; stack[sp++] = start; lab[start] = id;
    const cells = [];
    let x0 = gw, x1 = -1, y0 = gh, y1 = -1;
    while (sp) { const i = stack[--sp]; cells.push(i); const x = i % gw, y = (i / gw) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && lab[i - 1] === -1 && cmax[i - 1] < o.black) { lab[i - 1] = id; stack[sp++] = i - 1; }
      if (x < gw - 1 && lab[i + 1] === -1 && cmax[i + 1] < o.black) { lab[i + 1] = id; stack[sp++] = i + 1; }
      if (y > 0 && lab[i - gw] === -1 && cmax[i - gw] < o.black) { lab[i - gw] = id; stack[sp++] = i - gw; }
      if (y < gh - 1 && lab[i + gw] === -1 && cmax[i + gw] < o.black) { lab[i + gw] = id; stack[sp++] = i + gw; } }
    if (cells.length < minCells) continue;
    const bh = y1 - y0 + 1, bw = x1 - x0 + 1;
    const L = new Int32Array(bh).fill(gw), R = new Int32Array(bh).fill(-1), T = new Int32Array(bw).fill(gh), B = new Int32Array(bw).fill(-1);
    for (const i of cells) { const x = i % gw, y = (i / gw) | 0; const r = y - y0, q = x - x0; if (x < L[r]) L[r] = x; if (x > R[r]) R[r] = x; if (y < T[q]) T[q] = y; if (y > B[q]) B[q] = y; }
    const sides = [
      { name: 'left', v: L, border: 0, dx: -1, dy: 0 }, { name: 'right', v: R, border: gw - 1, dx: 1, dy: 0 },
      { name: 'top', v: T, border: 0, dx: 0, dy: -1 }, { name: 'bottom', v: B, border: gh - 1, dx: 0, dy: 1 },
    ];
    const inner = sides.filter((s) => s.v.filter((x) => x === s.border).length < s.v.length * 0.5);
    // straight: the worst enclosed side; edge: the softest enclosed side (median brightness 2 to 4 cells outside it)
    let straight = 1, edge = inner.length ? 255 : 0;
    const d0 = Math.max(2, Math.round(gw * 0.005)), d1 = d0 * 2;
    for (const s of inner) {
      straight = Math.min(straight, sideFit(Array.from(s.v)));
      const ring = [];
      for (let k = 0; k < s.v.length; k++) for (let d = d0; d <= d1; d++) {
        const x = s.dx ? s.v[k] + s.dx * d : x0 + k, y = s.dy ? s.v[k] + s.dy * d : y0 + k;
        if (x >= 0 && x < gw && y >= 0 && y < gh) ring.push(cmean[y * gw + x]);
      }
      ring.sort((p, q) => p - q);
      edge = Math.min(edge, ring.length ? ring[ring.length >> 1] : 0);
    }
    const area = cells.length / (gw * gh);
    const fill = cells.length / (bw * bh), aspect = Math.min(bw, bh) / Math.max(bw, bh);
    const block = inner.length >= o.minSides && fill >= o.minFill && straight >= o.minStraight && edge >= o.minEdge && aspect >= o.minAspect && Math.min(bw, bh) >= o.minSide * gh;
    out.push({ x: x0 * c, y: y0 * c, w: bw * c, h: bh * c, area: +area.toFixed(4), fill: +fill.toFixed(3), sides: inner.length, straight: +straight.toFixed(3), edge: +edge.toFixed(1), aspect: +aspect.toFixed(2), block });
  }
  return out.sort((p, q) => q.area - p.area);
}

/** The largest pasted-looking black block of a shot (findBlackBlocks), or null. */
export async function blackBlock(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = findBlackBlocks(data, info.width, info.height, info.channels).find((x) => x.block);
  return b ? { x: b.x, y: b.y, w: b.w, h: b.h, area: b.area } : null;
}

/** Final verdict of a measured shot: a darkness FAIL in a darkOk scenario or shot is 'dark-ok', a whiteout FAIL in a
 *  brightOkShots shot is 'bright-ok'; a black block never is. */
export function judge(r, darkOk, brightOk = null) {
  if (r.verdict !== 'FAIL' || r.block) return r.verdict;
  const d = r.darkVerdict ?? r.verdict, b = r.brightVerdict ?? 'ok';
  if ((d === 'FAIL' && !darkOk) || (b === 'FAIL' && !brightOk)) return 'FAIL';
  return d === 'FAIL' ? 'dark-ok' : 'bright-ok';
}

/** What a shot's FAIL or WARN is about: 'block', 'bright' (washed out) or 'dark'. */
export function kind(r) {
  return r.block ? 'block' : r.brightVerdict && r.brightVerdict !== 'ok' && (r.darkVerdict ?? 'ok') === 'ok' ? 'bright' : 'dark';
}

/** One line for a FAIL or WARN: what is wrong with the shot. */
export function why(r) {
  const b = r.block;
  const dark = `mean ${r.mean} dark ${Math.round((r.dark || 0) * 100)}%`;
  if (b) return `black block ${b.w}x${b.h} px at ${b.x},${b.y} (${Math.round(b.area * 100)}% of the frame), ${dark}`;
  if (kind(r) === 'bright') return `${r.brightVerdict === 'FAIL' ? 'whiteout' : 'washed out'}: p05 ${r.p05} (mean ${r.mean}), ${Math.round((r.white || 0) * 100)}% near white (limits p05 ${LIMITS.failP05}, ${LIMITS.failWhite * 100}%)`;
  return dark;
}

export async function measure(file) {
  const { data } = await sharp(file).resize(320, 180, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const L = new Float32Array(data.length / 3);
  for (let i = 0, j = 0; i < data.length; i += 3, j++) L[j] = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  const sorted = Float32Array.from(L).sort();
  let sum = 0, dark = 0, white = 0; for (const x of L) { sum += x; if (x < LIMITS.black) dark++; }
  for (let i = 0; i < data.length; i += 3) if (data[i] >= LIMITS.white && data[i + 1] >= LIMITS.white && data[i + 2] >= LIMITS.white) white++;
  const mean = sum / L.length, darkFrac = dark / L.length, whiteFrac = white / L.length;
  const p05 = sorted[Math.floor(0.05 * (sorted.length - 1))];
  const block = await blackBlock(file);
  const { darkVerdict, brightVerdict } = levelVerdicts({ mean, dark: darkFrac, p05, white: whiteFrac });
  const verdict = darkVerdict === 'FAIL' || brightVerdict === 'FAIL' || block ? 'FAIL' : darkVerdict === 'WARN' || brightVerdict === 'WARN' ? 'WARN' : 'ok';
  return { file: path.relative(ROOT, path.resolve(file)), mean: +mean.toFixed(3), p05: +p05.toFixed(3), p50: +sorted[sorted.length >> 1].toFixed(3), p90: +sorted[Math.floor(sorted.length * 0.9)].toFixed(3), dark: +darkFrac.toFixed(2), white: +whiteFrac.toFixed(3), verdict, darkVerdict, brightVerdict, block };
}

export async function checkShots(files) {
  const out = [];
  for (const f of files) { try { out.push(await measure(path.resolve(ROOT, f))); } catch (e) { out.push({ file: f, verdict: 'ERROR', error: String(e.message || e) }); } }
  return out;
}

// Every shot in a verify report, tagged with the scenario or mission it came from, honouring "darkOk", "darkOkShots",
// "brightOk" and "brightOkShots". A repeat run's scenario key is "<name>#<k>": the allow lists are read for <name>.
export function shotsFromReport(report) {
  const sc = readJSON(path.join(ROOT, 'harness', 'verify', 'scenarios.json'), { scenarios: [] }).scenarios || [];
  const darkOk = Object.fromEntries(sc.filter((s) => s.darkOk).map((s) => [s.name, s.darkOk]));
  const darkShots = Object.fromEntries(sc.filter((s) => s.darkOkShots).map((s) => [s.name, s.darkOkShots]));
  const brightOk = Object.fromEntries(sc.filter((s) => s.brightOk).map((s) => [s.name, s.brightOk]));
  const brightShots = Object.fromEntries(sc.filter((s) => s.brightOkShots).map((s) => [s.name, s.brightOkShots]));
  const list = [];
  for (const [key, r] of Object.entries(report.scenarios || {})) {
    const name = key.split('#')[0];
    for (const f of r.shots || []) list.push({ f, from: key, darkOk: darkOk[name] || darkShots[name]?.[path.basename(f)] || null, brightOk: brightOk[name] || brightShots[name]?.[path.basename(f)] || null });
  }
  for (const [name, r] of Object.entries(report.missions || {})) for (const f of r.shots || []) list.push({ f, from: name, darkOk: null, brightOk: null });
  return list;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const files = process.argv.slice(2);
  let rows;
  if (files.length) rows = (await checkShots(files.map((f) => path.resolve(f)))).map((r) => ({ ...r, from: '-', darkOk: null, brightOk: null }));
  else {
    const rep = readJSON(PATHS.reportLatest, null);
    if (!rep) { console.log('no report yet: run verify.mjs first'); process.exit(1); }
    const list = shotsFromReport(rep);
    const res = await checkShots(list.map((x) => x.f));
    rows = res.map((r, i) => ({ ...r, from: list[i].from, darkOk: list[i].darkOk, brightOk: list[i].brightOk }));
  }
  let fails = 0;
  for (const r of rows) {
    const v = judge(r, r.darkOk, r.brightOk);
    if (v === 'FAIL' || v === 'ERROR') fails++;
    if (v !== 'ok') console.log(`${v.padEnd(9)} ${r.file}  (${r.from})  ${r.error ? r.error : why(r)}${r.darkOk ? '  darkOk: ' + r.darkOk : ''}${r.brightOk ? '  brightOk: ' + r.brightOk : ''}`);
  }
  const blocks = rows.filter((r) => r.block).length;
  const whites = rows.filter((r) => r.brightVerdict === 'FAIL' && judge(r, r.darkOk, r.brightOk) === 'FAIL').length;
  console.log(`LIGHTCHECK: ${fails ? 'FAIL' : 'OK'}  ${rows.length} shots, ${fails} too dark, whiteout or black block (${blocks} black block, ${whites} whiteout), ${rows.filter((r) => r.verdict === 'WARN').length} borderline`);
  process.exit(fails ? 1 : 0);
}
