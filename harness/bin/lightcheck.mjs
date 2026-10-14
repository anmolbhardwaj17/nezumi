#!/usr/bin/env node
// Readability check for game screenshots: is the scene bright enough to play, even at night?
// Usage: node harness/bin/lightcheck.mjs            check every shot listed in harness/reports/latest.json
//        node harness/bin/lightcheck.mjs a.png b.png check these files
// Also importable: checkShots(paths) returns [{file, mean, p50, p90, dark, verdict}].
//
// Calibrated on our own shots (2026-10-07): the night rain street, which reads well, has mean luminance 0.12 with
// 48% near-black pixels. The TEST mission shots Anmol flagged as unplayable have mean 0.02 with 87% near-black.
// FAIL: mean < 0.06 or more than 70% of pixels near black (luminance < 0.05). WARN: mean < 0.09 or more than 55% near black.
// A scenario that is dark on purpose (a blackout beat) sets "darkOk": "<reason>" in scenarios.json and is reported, not failed.
// One shot that is dark on purpose (a frame held half way to black) is listed by file name in the scenario's
// "darkOkShots": { "<name>.png": "<reason>" } (P2-176/P2-177): only that frame is exempt, the scenario's other shots are judged.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PATHS, ROOT, readJSON } from './lib.mjs';

export const LIMITS = { failMean: 0.06, failDark: 0.70, warnMean: 0.09, warnDark: 0.55, black: 0.05 };

export async function measure(file) {
  const { data } = await sharp(file).resize(320, 180, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const L = new Float32Array(data.length / 3);
  for (let i = 0, j = 0; i < data.length; i += 3, j++) L[j] = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  const sorted = Float32Array.from(L).sort();
  let sum = 0, dark = 0; for (const x of L) { sum += x; if (x < LIMITS.black) dark++; }
  const mean = sum / L.length, darkFrac = dark / L.length;
  const verdict = mean < LIMITS.failMean || darkFrac > LIMITS.failDark ? 'FAIL' : mean < LIMITS.warnMean || darkFrac > LIMITS.warnDark ? 'WARN' : 'ok';
  return { file: path.relative(ROOT, path.resolve(file)), mean: +mean.toFixed(3), p50: +sorted[sorted.length >> 1].toFixed(3), p90: +sorted[Math.floor(sorted.length * 0.9)].toFixed(3), dark: +darkFrac.toFixed(2), verdict };
}

export async function checkShots(files) {
  const out = [];
  for (const f of files) { try { out.push(await measure(path.resolve(ROOT, f))); } catch (e) { out.push({ file: f, verdict: 'ERROR', error: String(e.message || e) }); } }
  return out;
}

// Every shot in a verify report, tagged with the scenario or mission it came from, honouring "darkOk".
export function shotsFromReport(report) {
  const sc = readJSON(path.join(ROOT, 'harness', 'verify', 'scenarios.json'), { scenarios: [] }).scenarios || [];
  const darkOk = Object.fromEntries(sc.filter((s) => s.darkOk).map((s) => [s.name, s.darkOk]));
  const darkShots = Object.fromEntries(sc.filter((s) => s.darkOkShots).map((s) => [s.name, s.darkOkShots]));
  const list = [];
  for (const [name, r] of Object.entries(report.scenarios || {})) for (const f of r.shots || []) list.push({ f, from: name, darkOk: darkOk[name] || darkShots[name]?.[path.basename(f)] || null });
  for (const [name, r] of Object.entries(report.missions || {})) for (const f of r.shots || []) list.push({ f, from: name, darkOk: null });
  return list;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const files = process.argv.slice(2);
  let rows;
  if (files.length) rows = (await checkShots(files.map((f) => path.resolve(f)))).map((r) => ({ ...r, from: '-', darkOk: null }));
  else {
    const rep = readJSON(PATHS.reportLatest, null);
    if (!rep) { console.log('no report yet: run verify.mjs first'); process.exit(1); }
    const list = shotsFromReport(rep);
    const res = await checkShots(list.map((x) => x.f));
    rows = res.map((r, i) => ({ ...r, from: list[i].from, darkOk: list[i].darkOk }));
  }
  let fails = 0;
  for (const r of rows) {
    const v = r.verdict === 'FAIL' && r.darkOk ? 'dark-ok' : r.verdict;
    if (v === 'FAIL' || v === 'ERROR') fails++;
    if (v !== 'ok') console.log(`${v.padEnd(7)} ${r.file}  (${r.from})  mean ${r.mean} dark ${Math.round((r.dark || 0) * 100)}%${r.darkOk ? '  darkOk: ' + r.darkOk : ''}${r.error ? ' ' + r.error : ''}`);
  }
  console.log(`LIGHTCHECK: ${fails ? 'FAIL' : 'OK'}  ${rows.length} shots, ${fails} too dark, ${rows.filter((r) => r.verdict === 'WARN').length} borderline`);
  process.exit(fails ? 1 : 0);
}
