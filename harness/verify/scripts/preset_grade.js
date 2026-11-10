// P7-182 preset_grade: Low, Medium and High show the same colour grade; High only adds detail. Page-side script (the body of
// an async function). Data: harness/verify/preset_grade.json as window.__scriptData (views, limits, settle, visualAt).
// For each preset (switched through the settings, so the region is rebuilt on it) every view is loaded, the rat placed with
// cameraPlace, the region visuals' clock held at `visualAt` and the sim held on one step; the frame is grabbed at 320 px and
// its mean R, G, B, Rec 709 luma and chroma (max - min of RGB) recorded, and shot as pg_<view>_<preset>. Then every pair of
// presets is compared per view against the limits.
// `pgablate=1` (query): on Medium and High also grabs each view with one feature pinned off at a time (AO, SSR, reflection
// cards, glare, volumes, bloom, grade LUT, bake, probes), so the drift of each feature shows in summary.ablate.
// `pgpresets=low,high` runs a subset (investigation only; the scenario runs all three).
const D = window.__nezumi.debug;
const S = window.__sim;
const P = window.__scriptData;
const log = [];
const note = (s) => log.push(s);
const rows = [];
const pairs = [];
const ablate = [];
const problems = [];
const r4 = (n) => Math.round(n * 10000) / 10000;
const summary = () => ({ rows, pairs, ablate, problems, limits: P && P.limits });
const fail = (reason) => ({ ok: false, reason, log, summary: summary() });
if (!P || !Array.isArray(P.views) || !P.limits) return { ok: false, reason: 'no data (scenario step data: harness/verify/preset_grade.json)', log };
const params = new URLSearchParams(location.search);
const PRESETS = (params.get('pgpresets') || 'low,medium,high').split(',').filter(Boolean);
const ABLATE = params.get('pgablate') === '1';
const settle = typeof P.settle === 'number' ? P.settle : 0.8;
const visualAt = typeof P.visualAt === 'number' ? P.visualAt : 40;
const grounded = () => D.state().player && D.state().player.grounded;

/** Mean R, G, B, luma and chroma (0..1) of the next drawn frame, 320 px wide. */
async function grab() {
  const f = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 320 });
  if (!f || !f.rgb || !f.rgb.length) throw new Error('frameGrab returned no pixels');
  let r = 0;
  let g = 0;
  let b = 0;
  let l = 0;
  let c = 0;
  const n = f.rgb.length / 3;
  for (let i = 0; i < f.rgb.length; i += 3) {
    const R = f.rgb[i] / 255;
    const G = f.rgb[i + 1] / 255;
    const B = f.rgb[i + 2] / 255;
    r += R;
    g += G;
    b += B;
    l += 0.2126 * R + 0.7152 * G + 0.0722 * B;
    c += Math.max(R, G, B) - Math.min(R, G, B);
  }
  return { r: r4(r / n), g: r4(g / n), b: r4(b / n), luma: r4(l / n), chroma: r4(c / n) };
}

/** Feature pins for the ablation: [name, off, back on]. */
const PINS = [
  ['ao', () => D.region('ao', { on: false }), () => D.region('ao', { on: null })],
  ['ssr', () => D.region('reflections', { ssr: false }), () => D.region('reflections', { ssr: null })],
  ['cards', () => D.region('reflections', { cards: false }), () => D.region('reflections', { cards: null })],
  ['glare', () => D.region('glare', { on: false }), () => D.region('glare', { on: null })],
  ['volumes', () => D.region('volumes', { on: false }), () => D.region('volumes', { on: null })],
  ['bloom', () => D.region('postToggle', { bloom: false }), () => D.region('postToggle', { bloom: true })],
  ['grade', () => D.region('grade', { on: false }), () => D.region('grade', { on: true })],
  ['bake', () => D.region('bake', { on: false }), () => D.region('bake', { on: true })],
  ['probes', () => D.region('probes', { on: false }), () => D.region('probes', { on: null })],
];

async function setPreset(q) {
  if (D.ui('state').applied.quality === q) return;
  D.ui('setting', { path: 'graphics.quality', value: q });
  await S.until(`quality ${q} applied`, () => D.ui('state').applied.quality === q, 2).catch(() => null);
  if (D.ui('state').applied.quality !== q) throw new Error(`quality ${q} not applied (got ${D.ui('state').applied.quality})`);
  note(`quality ${q}`);
}

// `pginplace=1` (investigation): each view is loaded once and the preset switched in place (the settings menu mid play).
const INPLACE = params.get('pginplace') === '1';

try {
  if (window.devicePixelRatio !== 2) note(`devicePixelRatio ${window.devicePixelRatio} (the scenario runs at 2, as on a Retina Mac)`);
  D.region('visualClock', { at: visualAt });
  const order = INPLACE ? P.views.flatMap((v) => PRESETS.map((q) => [q, v])) : PRESETS.flatMap((q) => P.views.map((v) => [q, v]));
  let loaded = null;
  for (const [q, v] of order) {
    {
      await setPreset(q);
      if (!INPLACE || loaded !== v.id) {
        await D.loadRegion(v.region, v.variant);
        loaded = v.id;
      }
      await S.until(`region ${v.region} on ${q}`, () => D.state().region === v.region && grounded(), 15);
      await S.waitSim(1.0);
      if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch })) return fail(`${v.id}: cameraPlace failed`);
      await S.waitSim(settle);
      D.hud(false);
      await S.frames(2);
      const held = await S.holdNow();
      try {
        await S.frames(3);
        const gr = D.region('grade') || {};
        const m = await grab();
        const bk = D.region('bake') || {};
        const row = { view: v.id, preset: q, ...m, grade: gr.built && gr.on ? gr.key : null, blend: gr.blend ?? null, bake: bk.state ?? null };
        rows.push(row);
        note(`${v.id} ${q}: rgb ${m.r} ${m.g} ${m.b} luma ${m.luma} chroma ${m.chroma} grade ${row.grade}`);
        if (typeof window.__shot === 'function') await window.__shot(`pg_${v.id}_${q}`);
        if (ABLATE && q !== 'low') {
          for (const [name, off, on] of PINS) {
            off();
            await S.frames(3);
            const a = await grab();
            on();
            await S.frames(3);
            ablate.push({ view: v.id, preset: q, pin: name, dLuma: r4(a.luma - m.luma), dChroma: r4(a.chroma - m.chroma), dR: r4(a.r - m.r), dG: r4(a.g - m.g), dB: r4(a.b - m.b) });
          }
        }
      } finally {
        if (held) D.region('simHold', { release: true });
      }
    }
  }
  D.region('visualClock', { at: null });
  // Every pair of presets per view.
  const L = P.limits;
  for (const v of P.views) {
    const by = Object.fromEntries(rows.filter((r) => r.view === v.id).map((r) => [r.preset, r]));
    for (let i = 0; i < PRESETS.length; i++) {
      for (let j = i + 1; j < PRESETS.length; j++) {
        const a = by[PRESETS[i]];
        const b = by[PRESETS[j]];
        if (!a || !b) continue;
        const rgb = r4(Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)));
        const luma = r4(Math.abs(a.luma - b.luma));
        const chroma = r4(Math.abs(a.chroma - b.chroma));
        const ok = rgb <= L.rgb + 1e-9 && luma <= L.luma + 1e-9 && chroma <= L.chroma + 1e-9;
        pairs.push({ view: v.id, a: a.preset, b: b.preset, rgb, luma, chroma, ok });
        if (!ok) problems.push(`${v.id} ${a.preset} vs ${b.preset}: rgb ${rgb} (limit ${L.rgb}), luma ${luma} (${L.luma}), chroma ${chroma} (${L.chroma})`);
      }
    }
  }
  const want = P.views.length * PRESETS.length;
  if (rows.length !== want) return fail(`${rows.length} of ${want} frames measured`);
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log, summary: summary() };
} catch (e) {
  D.region('visualClock', { at: null });
  return fail(String(e && e.message ? e.message : e));
}
