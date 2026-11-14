// P7-249: every frame of a load is the old scene, a full cover (the loading card, the title, the black, a held frame) or the
// finished new scene. Anmol saw "a lot of cubes" (the P0 test scene, untextured, then textured) before the NEZUMI card. Pure,
// unit tested (loadframes.test.mjs); screencast.mjs runs it when a script passes the page's frame truth log
// (`__recStop(name, {everyMs, truth})`).
//
// Two checks per tick (one screencast frame every `everyMs`):
//   runtime  the page's own record of the frame on screen at that time (src/ui/loading/frameTruth.ts): what the canvas held
//            (nothing, the placeholder, a region scene and whether its load had finished) and how much the full screen
//            covers hid it. A scene that was not ready, shown through less than a full cover, is `halfBuilt`.
//   pixel    a tick that is not fully covered and whose canvas should hold something still (the page ink before the first
//            region, or a frame the runtime calls not ready) must look like a mix of a cover tick and that still content: for
//            at least (1 - offMax) of the luma pixels in the middle of the frame the value lies between the two references
//            (tolerance `tol` levels). Proxy cubes drawn where the page ink should be show up as pixels outside the band. A
//            ready live scene under a fade is not pixel judged (`live`): its camera moves and cuts under the fade (the intro's
//            live shots under the skip, the catch cam), so no earlier tick is its reference; the runtime log judges every
//            drawn frame there.

/** A cover at this or more hides the canvas; under `COVER_NONE` the scene shows in full. Same as frameTruth.ts COVER_FULL. */
export const COVER_FULL = 0.97;
export const COVER_NONE = 0.03;
/** Pixel test: tolerance in luma levels, and the largest share of pixels allowed outside the band. */
export const PIX_TOL = 16;
/** A ready scene tick serves as a reference for a not ready frame only this close in time (a live scene moves). */
export const REF_MS = 120;
// 5%: a live scene that moves under a fade (the catch cam turning while the caught flow's black comes up) leaves up to about
// 2% of pixels outside the band; the P0 cubes under the title fade measured 25 to 35%.
export const PIX_OFF_MAX = 0.05;

/**
 * The pixel test looks at the middle of the frame only (screencast.mjs luma is 160 x 90): the HUD (the objective panel top
 * left, the subtitle box and the light gem along the bottom) is DOM over the canvas and goes off as a load starts, which
 * is not the scene. The P0 cubes sat in the middle (x 0.25 to 0.9, y 0.25 to 0.7 of the frame).
 */
export const LUMA_W = 160;
export const PIX_AREA = { x0: 0.15, x1: 0.85, y0: 0.25, y1: 0.8 };
const masks = new Map();
function areaMask(n, w = LUMA_W, a = PIX_AREA) {
  const key = `${n}x${w}`;
  if (masks.has(key)) return masks.get(key);
  const h = Math.round(n / w);
  let m = null;
  if (h * w === n && h > 0) {
    m = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = x >= a.x0 * w && x < a.x1 * w && y >= a.y0 * h && y < a.y1 * h ? 1 : 0;
  }
  masks.set(key, m);
  return m;
}

/** frameTruth.ts `frameVerdict`, the same rule on the node side. */
export function verdictOf(f) {
  if (!f) return 'unknown';
  if (f.cover >= COVER_FULL) return 'covered';
  if (f.content === 'blank') return 'blank';
  if (f.content === 'scene' && f.finished) return 'scene';
  return 'halfBuilt';
}

/** The truth frame on screen at wall ms `w`: the last one at or before it; null before the first (the page before it started). */
export function truthAt(truth, w) {
  if (!truth || truth.length === 0 || w < truth[0].w) return null;
  let lo = 0, hi = truth.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (truth[mid].w <= w) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return truth[Math.max(0, best)];
}

/** Share (0..1) of pixels of `x` outside the per pixel band between `a` and `b`, widened by `tol` levels. */
export function bandOff(x, a, b, tol = PIX_TOL, mask = null) {
  if (!x || !a || !b || x.length !== a.length || x.length !== b.length || x.length === 0) return 1;
  let off = 0;
  let n = 0;
  for (let i = 0; i < x.length; i++) {
    if (mask && !mask[i]) continue;
    n++;
    const lo = Math.min(a[i], b[i]) - tol;
    const hi = Math.max(a[i], b[i]) + tol;
    if (x[i] < lo || x[i] > hi) off++;
  }
  return n ? off / n : 1;
}

/**
 * Judges resampled ticks. `ticks`: [{ms, at (wall ms), luma}]; `truth`: the page's frames [{w, content, scene, finished,
 * cover}] sorted by w. Every truth frame inside the recording is judged too (a half built frame between two ticks still
 * fails). Returns each tick with its verdict, its label for the strip (`old`, `card`, `fade`, `new`, `BAD`) and the pixel
 * test, plus the problems.
 */
export function judgeLoadTicks(ticks, truth, { tol = PIX_TOL, offMax = PIX_OFF_MAX } = {}) {
  const list = Array.isArray(truth) ? [...truth].sort((p, q) => p.w - q.w) : [];
  const out = ticks.map((k) => {
    const f = truthAt(list, k.at);
    return { ms: k.ms, at: k.at, luma: k.luma, cover: f ? f.cover : null, content: f ? f.content : null, scene: f ? f.scene : null, verdict: verdictOf(f) };
  });
  // References: ticks fully covered, and ticks showing a ready scene (or the page ink) in full.
  const isCover = (k) => k.verdict === 'covered';
  const isPure = (k) => (k.verdict === 'scene' || k.verdict === 'blank') && k.cover !== null && k.cover < COVER_NONE;
  const near = (i, pred, dir) => {
    for (let j = i + dir; j >= 0 && j < out.length; j += dir) if (pred(out[j])) return out[j];
    return null;
  };
  const firstCover = out.findIndex(isCover);
  const mask = out.length && out[0].luma ? areaMask(out[0].luma.length) : null;
  for (let i = 0; i < out.length; i++) {
    const k = out[i];
    k.pixelOff = null;
    k.pixelOk = true;
    k.pixel = 'none';
    if (k.verdict === 'scene' && !isPure(k)) k.pixel = 'live';
    else if (k.verdict !== 'covered' && k.verdict !== 'unknown' && !isPure(k)) {
      // The page ink under a fade, or something not ready showing: between a cover and the ink (or a ready scene tick at
      // most REF_MS away, for a frame the runtime calls not ready).
      k.pixel = 'judged';
      const ref = (j) => j.verdict === 'blank' || (k.verdict === 'halfBuilt' && Math.abs(j.at - k.at) <= REF_MS);
      const covers = [near(i, isCover, -1), near(i, isCover, 1)].filter(Boolean);
      const scenes = [near(i, (j) => isPure(j) && ref(j), -1), near(i, (j) => isPure(j) && ref(j), 1)].filter(Boolean);
      let best = null;
      for (const c of covers) for (const s of scenes) {
        const off = bandOff(k.luma, c.luma, s.luma, tol, mask);
        if (best === null || off < best) best = off;
      }
      // Only one side known (a recording that starts or ends in the fade): a ready scene or cover alone with its tolerance.
      if (best === null) for (const r of [...covers, ...scenes]) {
        const off = bandOff(k.luma, r.luma, r.luma, tol, mask);
        if (best === null || off < best) best = off;
      }
      if (best !== null) {
        k.pixelOff = +best.toFixed(4);
        k.pixelOk = best <= offMax;
      }
    }
    k.label = k.verdict === 'unknown' ? 'old' : k.verdict === 'halfBuilt' || !k.pixelOk ? 'BAD' : k.verdict === 'covered' ? 'card' : isPure(k) ? (firstCover < 0 || i < firstCover ? 'old' : 'new') : 'fade';
  }
  const t0 = ticks.length ? ticks[0].at : 0;
  const t1 = ticks.length ? ticks[ticks.length - 1].at : 0;
  const inRec = list.filter((f) => f.w >= t0 && f.w <= t1);
  const halfFrames = inRec.filter((f) => verdictOf(f) === 'halfBuilt');
  const problems = [];
  if (halfFrames.length) problems.push(`${halfFrames.length} drawn frame(s) showed a scene that was not ready (${[...new Set(halfFrames.map((f) => f.content))].join(', ')}), first at ${Math.round(halfFrames[0].w - t0)} ms, cover ${halfFrames[0].cover}`);
  const pixBad = out.filter((k) => !k.pixelOk);
  if (pixBad.length) problems.push(`${pixBad.length} tick(s) show something that is neither the cover nor the page ink (pixel test, worst ${Math.max(...pixBad.map((k) => k.pixelOff))} of pixels off at ${pixBad[0].ms} ms)`);
  const counts = {};
  for (const k of out) counts[k.label] = (counts[k.label] ?? 0) + 1;
  for (const k of out) if (k.pixel !== 'none') counts[`pixel_${k.pixel}`] = (counts[`pixel_${k.pixel}`] ?? 0) + 1;
  return { ok: problems.length === 0, problems, counts, truthFrames: inRec.length, halfBuiltFrames: halfFrames.length, ticks: out.map(({ luma, ...rest }) => rest) };
}

/**
 * Up to `n` ticks for a strip: every BAD tick first, then each change of label with the tick before it, then evenly spread
 * ticks; returned in time order (indices into `ticks`).
 */
export function stripPicks(ticks, n = 8) {
  const want = new Set();
  ticks.forEach((k, i) => { if (k.label === 'BAD' && want.size < n) want.add(i); });
  for (let i = 1; i < ticks.length && want.size < n; i++) {
    if (ticks[i].label !== ticks[i - 1].label) {
      want.add(i);
      if (want.size < n) want.add(i - 1);
    }
  }
  for (let s = 0; s < n && want.size < n && ticks.length > 0; s++) want.add(Math.round((s * (ticks.length - 1)) / Math.max(1, n - 1)));
  for (let i = 0; i < ticks.length && want.size < n; i++) want.add(i);
  return [...want].sort((a, b) => a - b).slice(0, n);
}
