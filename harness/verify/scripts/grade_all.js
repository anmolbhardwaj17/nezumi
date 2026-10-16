// P2B-034 grade_all (allOnly gate): every grade of src/data/grades.json keeps the P2B-010 rule on screen, so the standard
// cannot rot when a grade or a region look changes later. Page-side script (the body of an async function).
// Data (scenario step `data`, an object): `poses` = harness/look_proof/poses.json, `grades` = src/data/grades.json.
// 1. Every look proof view but the hub (its grade is the den's, and its pose needs the hub flow) is loaded with its variant
//    and each pose placed as in look_proof.js. On one held sim step the frame is grabbed at 320 px (lightcheck's size and
//    measure: Rec 709 luminance, near black under 0.05) with the LUT on and pinned off (region('grade', {on: false}), the
//    pass as before P2B-010). Rule (lookproof.mjs GRADE_LIMITS): near black within 5 points, mean within 0.03.
// 2. Each grade key no pose shows (the time defaults, the alley's other nights and dusk, the art bench) is loaded where it
//    resolves (an override on its own region, a time default on test_street, which has no override) and checked the same
//    way at the region's spawn view.
// Also: the key on screen is the one grades.json resolves for the variant (the same rule as src/render/grade.ts
// resolveGrade), the LUT was built ahead (no late build), no fade is running, and every grade key was measured once.
const D = window.__nezumi.debug;
const S = window.__sim;
const P = window.__scriptData && window.__scriptData.poses;
const G = window.__scriptData && window.__scriptData.grades;
const log = [];
const note = (s) => log.push(s);
const rows = [];
const problems = [];
const LIMITS = { dark: 0.05, mean: 0.03 };
const BLACK = 0.05;
const r3 = (n) => Math.round(n * 1000) / 1000;
const summary = () => ({ rows, problems, keys: keys() });
const fail = (reason) => ({ ok: false, reason, log, summary: summary() });
if (!P || !Array.isArray(P.views) || !G || !G.overrides || !G.times) return { ok: false, reason: 'scenario data needs {poses, grades}', log };

/** Every grade key, as lookproof.mjs gradeKeys: `time:<t>` then each override (keys starting with _ are notes). */
function keys() {
  return [...Object.keys(G.times).map((t) => `time:${t}`), ...Object.keys(G.overrides).filter((k) => !k.startsWith('_'))];
}
/** The key src/render/grade.ts resolveGrade picks (most specific override, else the time default). */
function resolveKey(region, v) {
  const tries = [`${region}/${v.time}/${v.weather}`, `${region}/${v.time}/*`, `${region}/*/${v.weather}`, `${region}/*/*`];
  return tries.find((k) => G.overrides[k]) || `time:${v.time}`;
}
const grounded = () => D.state().player && D.state().player.grounded;

/** Luminance mean and near black fraction of the next drawn frame (320 px wide). */
async function grab() {
  const f = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 320 });
  if (!f || !f.rgb || !f.rgb.length) throw new Error('frameGrab returned no pixels');
  let sum = 0;
  let dark = 0;
  const n = f.rgb.length / 3;
  for (let i = 0; i < f.rgb.length; i += 3) {
    const l = (0.2126 * f.rgb[i] + 0.7152 * f.rgb[i + 1] + 0.0722 * f.rgb[i + 2]) / 255;
    sum += l;
    if (l < BLACK) dark++;
  }
  return { mean: sum / n, dark: dark / n };
}

/** The A/B on the frame on screen now: grade on, pinned off, back on; one held step, the visual clock held with it. */
async function measure(name, region, variant) {
  const want = resolveKey(region, variant);
  const late0 = D.region('grade').lateBuilds;
  D.hud(false);
  await S.frames(2);
  const held = await S.holdNow();
  D.region('visualClock', { at: D.clock().t });
  try {
    await S.frames(2);
    const info = D.region('grade');
    const on = await grab();
    D.region('grade', { on: false });
    await S.frames(2);
    const off = await grab();
    D.region('grade', { on: true });
    await S.frames(2);
    const row = { name, region, variant, key: info.key, want, blend: info.blend, fading: info.fading, mean: r3(on.mean), baseMean: r3(off.mean), dMean: r3(on.mean - off.mean), dark: r3(on.dark), baseDark: r3(off.dark), dDark: r3(on.dark - off.dark) };
    row.ok = Math.abs(on.mean - off.mean) <= LIMITS.mean + 1e-9 && Math.abs(on.dark - off.dark) <= LIMITS.dark + 1e-9;
    rows.push(row);
    if (!info.built || !info.on) problems.push(`${name}: no grade LUT on (${JSON.stringify({ built: info.built, on: info.on })})`);
    if (info.key !== want) problems.push(`${name}: grade ${info.key} on screen, grades.json resolves ${want}`);
    if (info.fading || info.blend < 0.999) problems.push(`${name}: the grade is still fading (blend ${info.blend})`);
    if (info.lateBuilds !== late0) problems.push(`${name}: a LUT was built late (lateBuilds ${late0} to ${info.lateBuilds})`);
    if (!row.ok) problems.push(`${name} (${want}): mean ${row.baseMean} to ${row.mean} (${row.dMean}), near black ${(row.baseDark * 100).toFixed(1)}% to ${(row.dark * 100).toFixed(1)}% (limits ${LIMITS.mean}, ${LIMITS.dark * 100} points)`);
    note(`${name}: ${info.key} mean ${row.baseMean} > ${row.mean}, near black ${row.baseDark} > ${row.dark}${row.ok ? '' : ' OVER'}`);
  } finally {
    D.region('visualClock', { at: null });
    if (held) D.region('simHold', { release: true });
  }
}

async function load(region, variant) {
  await D.loadRegion(region, variant);
  // The art bench has no rat: there the region alone is enough.
  await S.until(`region ${region}`, () => D.state().region === region && (!D.state().player || grounded()), 15);
  await S.waitSim(1.0);
}

try {
  const first = D.region('grade');
  if (first.quality === 'low' || !first.built) return fail(`grade_all needs a preset with the LUT (quality ${first.quality}, built ${first.built})`);
  const settle = typeof P.settle === 'number' ? P.settle : 0.6;
  // 1. The look proof poses.
  for (const v of P.views.filter((x) => !x.hub)) {
    await load(v.region, v.variant);
    for (const p of v.poses) {
      if (p.talk) continue;
      const args = { feet: p.feet, yaw: p.yaw, pitch: p.pitch };
      if (typeof p.camYaw === 'number') args.camYaw = p.camYaw;
      if (typeof p.arm === 'number') args.arm = p.arm;
      if (!D.region('cameraPlace', args)) return fail(`${v.id}_${p.id}: cameraPlace failed`);
      await S.waitSim(settle);
      await measure(`${v.id}_${p.id}`, v.region, v.variant);
    }
  }
  // 2. Grades no pose showed: where each one resolves, at the region's spawn view.
  const seen = new Set(rows.map((r) => r.key));
  const WEATHERS = ['rain', 'clear', 'heavy_rain'];
  for (const k of keys().filter((x) => !seen.has(x))) {
    let region;
    let variant = null;
    if (k.startsWith('time:')) {
      region = 'test_street';
      const time = k.slice(5);
      variant = WEATHERS.map((weather) => ({ time, weather })).find((x) => resolveKey(region, x) === k) || null;
    } else {
      const [r, t, w] = k.split('/');
      region = r;
      const times = t === '*' ? ['night', 'dusk', 'dawn', 'day'] : [t];
      const ws = w === '*' ? WEATHERS : [w];
      for (const time of times) for (const weather of ws) if (!variant && resolveKey(region, { time, weather }) === k) variant = { time, weather };
    }
    if (!variant) {
      problems.push(`${k}: no variant of ${region} resolves to it (a dead key in grades.json)`);
      continue;
    }
    await load(region, variant);
    await measure(`${k.replace(/[/:*]/g, '_')}_spawn`, region, variant);
  }
  const measured = new Set(rows.map((r) => r.key));
  for (const k of keys()) if (!measured.has(k)) problems.push(`${k}: never measured`);
  note(`${rows.length} frames, ${measured.size} of ${keys().length} grades`);
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log, summary: summary() };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
