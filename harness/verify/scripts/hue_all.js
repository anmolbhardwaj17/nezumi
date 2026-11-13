// P7-230 hue_all (allOnly gate, quickMapped): the base look rule (src/render/baseLook.ts, STYLE_BIBLE "Base look rule")
// on screen in every region. One hue must not flood the frame: over the base pixels (all but the brightest 12%: walls,
// floor, the rat, the dark between the pools) the mean colour's Oklab chroma (`cast`) stays at or under limit.cast (a cool
// cast, its hue in limit.coolHue, under limit.coolCast), and at most limit.warm of them are clearly warm (chroma over limit.chroma, hue in limit.warmHue). The same measure as
// harness/bin/huecheck.mjs (which reads PNGs; this grabs the drawn frame at 320 px).
// Page-side script (the body of an async function). Data (scenario step `data`): `poses` = harness/look_proof/poses.json,
// `hue` = harness/verify/hue_all.json (the limit, the spawn variants no pose shows, the exempt frames).
// 1. Every look proof view but the hub (the den hub's look is den night clear, which den_east shows), each pose placed as in
//    look_proof.js. 2. Each `spawns` variant at its region's spawn view. On one held step the frame is grabbed and shot
//    (hue_<view>_<pose>, hue_<spawn>), so verify's light check judges every frame too. Fails on any frame over the limit
//    unless `exempt` names it (logged as exempt with its numbers).
const D = window.__nezumi.debug;
const S = window.__sim;
const data = window.__scriptData || {};
const P = data.poses;
const H = data.hue;
const log = [];
const note = (s) => log.push(s);
const rows = [];
const problems = [];
const fail = (reason) => ({ ok: false, reason, log, summary: { rows, problems } });
if (!P || !Array.isArray(P.views) || !H || !H.limit || !Array.isArray(H.spawns)) return { ok: false, reason: 'scenario data needs {poses, hue}', log };
const LIM = H.limit;
const exempt = H.exempt || {};
const only = (new URLSearchParams(location.search).get('hueviews') || '').split(',').filter(Boolean);
const want = (name) => !only.length || only.some((o) => name === o || name.startsWith(`${o}_`));
const grounded = () => D.state().player && D.state().player.grounded;
const r4 = (n) => Math.round(n * 10000) / 10000;

const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
function oklab(r8, g8, b8) {
  const r = lin(r8 / 255);
  const g = lin(g8 / 255);
  const b = lin(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const hueDeg = (a, b) => ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;

/** huecheck.mjs hueShot on a frame grab's rgb. */
function hueOf(rgb) {
  const n = rgb.length / 3;
  const px = new Array(n);
  for (let i = 0; i < n; i++) px[i] = oklab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  const Ls = px.map((p) => p[0]).sort((x, y) => x - y);
  const cut = Ls[Math.min(n - 1, Math.floor(n * LIM.baseShare))];
  let sa = 0;
  let sb = 0;
  let nb = 0;
  let warm = 0;
  for (const [L, a, b] of px) {
    if (L > cut) continue;
    nb++;
    sa += a;
    sb += b;
    const c = Math.hypot(a, b);
    const h = hueDeg(a, b);
    if (c > LIM.chroma && h >= LIM.warmHue[0] && h <= LIM.warmHue[1]) warm++;
  }
  const ma = sa / Math.max(1, nb);
  const mb = sb / Math.max(1, nb);
  return { cast: r4(Math.hypot(ma, mb)), castHue: Math.round(hueDeg(ma, mb)), warm: r4(warm / Math.max(1, nb)) };
}

/** Grab and shoot the frame on screen now on one held step (the visual clock held with it). */
async function measure(name, region, variant) {
  D.hud(false);
  await S.frames(2);
  const held = await S.holdNow();
  D.region('visualClock', { at: D.clock().t });
  try {
    await S.frames(1);
    const f = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 320 });
    if (!f || !f.rgb || !f.rgb.length) throw new Error('frameGrab returned no pixels');
    const m = hueOf(f.rgb);
    await window.__shot(`hue_${name}`);
    const cool = m.castHue >= LIM.coolHue[0] && m.castHue <= LIM.coolHue[1];
    const over = m.cast > (cool ? LIM.coolCast : LIM.cast) + 1e-9 || m.warm > LIM.warm + 1e-9;
    const why = exempt[name];
    const row = { name, region, variant, ...m, over, exempt: !!why };
    rows.push(row);
    note(`${over ? (why ? 'EXEMPT' : 'OVER') : 'ok'} ${name}: cast ${m.cast} @${m.castHue} warm ${Math.round(m.warm * 100)}%${over && why ? ` (${why})` : ''}`);
    if (over && !why) problems.push(`${name} (${region} ${variant.time} ${variant.weather}): cast ${m.cast} @${m.castHue}, warm ${Math.round(m.warm * 100)}% (limits ${cool ? `${LIM.coolCast} (a cool cast)` : LIM.cast}, ${Math.round(LIM.warm * 100)}%)`);
  } finally {
    D.region('visualClock', { at: null });
    if (held) D.region('simHold', { release: true });
  }
}

async function load(region, variant) {
  await D.loadRegion(region, variant);
  await S.until(`region ${region}`, () => D.state().region === region && (!D.state().player || grounded()), 15);
  await S.waitSim(1.0);
}

try {
  const settle = typeof P.settle === 'number' ? P.settle : 0.6;
  for (const v of P.views.filter((x) => !x.hub && want(x.id))) {
    await load(v.region, v.variant);
    for (const [cmd, args] of v.stage || []) D.region(cmd, args);
    for (const p of v.poses) {
      if (p.talk) continue;
      for (const [cmd, args] of p.stage || []) D.region(cmd, args);
      const args = { feet: p.feet, yaw: p.yaw, pitch: p.pitch };
      if (typeof p.camYaw === 'number') args.camYaw = p.camYaw;
      if (typeof p.arm === 'number') args.arm = p.arm;
      if (!D.region('cameraPlace', args)) return fail(`${v.id}_${p.id}: cameraPlace failed`);
      await S.waitSim(settle);
      if (typeof p.camera === 'string') {
        D.setCamera(p.camera);
        await S.waitSim(0.3);
      }
      await measure(`${v.id}_${p.id}`, v.region, v.variant);
    }
  }
  for (const s of H.spawns.filter((x) => want(x.name))) {
    const variant = { time: s.time, weather: s.weather };
    await load(s.region, variant);
    await measure(s.name, s.region, variant);
  }
  const unused = Object.keys(exempt).filter((k) => !only.length && !rows.some((r) => r.name === k));
  if (unused.length) problems.push(`exempt names no frame measured: ${unused.join(', ')}`);
  note(`${rows.length} frames, ${rows.filter((r) => r.over && !r.exempt).length} over the limit, ${rows.filter((r) => r.over && r.exempt).length} exempt`);
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log, summary: { rows } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
