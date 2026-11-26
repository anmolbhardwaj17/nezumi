// P7-230 hue_all (allOnly gate, quickMapped): the base look rule (src/render/baseLook.ts, STYLE_BIBLE "Base look rule")
// on screen in every region. One hue must not flood the frame: over the base pixels (all but the brightest 12%: walls,
// floor, the rat, the dark between the pools) the mean colour's Oklab chroma (`cast`) stays at or under limit.cast (a cool
// cast, its hue in limit.coolHue, under limit.coolCast), and at most limit.warm of them are clearly warm (chroma over limit.chroma, hue in limit.warmHue). The same measure as
// harness/bin/huecheck.mjs (which reads PNGs; this grabs the drawn frame at 320 px).
// Page-side script (the body of an async function). Data (scenario step `data`): `poses` = harness/look_proof/poses.json,
// `hue` = harness/verify/hue_all.json (the limit, the spawn variants no pose shows, the exempt frames).
// P7-292: also a lit subject cast (`lit`, the M30 neon's pink flood on Haru, Shiro and the grating) and the night neon and
// rooftops cutscenes (`cutscenes` in hue_all.json), every shot measured as cut_<shot id>.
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
const LIM = H.limit;
const exempt = H.exempt || {};
const only = (new URLSearchParams(location.search).get('hueviews') || '').split(',').filter(Boolean);
// P7-292: the scenario runs this script in parts, each step with its own timeout: `window.__huePart` 'poses' (the look proof
// poses), 'spawns' (the region spawns), 'cuts' (the cutscenes); 'frames' is poses and spawns. Unset: all. P7-311: the
// frames step ran near its 720 s timeout under load, so the poses and the spawns are now two steps.
const PART = window.__huePart || 'all';
const doPoses = PART === 'all' || PART === 'frames' || PART === 'poses';
const doSpawns = PART === 'all' || PART === 'frames' || PART === 'spawns';
const doFrames = doPoses || doSpawns;
const doCuts = PART === 'all' || PART === 'cuts';
if ((doPoses && (!P || !Array.isArray(P.views))) || !H || !H.limit || !Array.isArray(H.spawns)) return { ok: false, reason: 'scenario data needs {poses, hue}', log };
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
  // P7-292: the lit subject's cast (huecheck.mjs `lit`): the characters, the lit floor and walls, not the dark or the tubes.
  const lo = Math.max(LIM.litMin, Ls[Math.floor(n * LIM.litFrom)]);
  const hi = Ls[Math.min(n - 1, Math.floor(n * LIM.litTo))];
  let la = 0;
  let lb = 0;
  let nl = 0;
  for (const [L, a, b] of px) {
    if (L < lo || L > hi) continue;
    nl++;
    la += a;
    lb += b;
  }
  const lit = nl ? Math.hypot(la / nl, lb / nl) : 0;
  const litHue = hueDeg(la / Math.max(1, nl), lb / Math.max(1, nl));
  return { cast: r4(Math.hypot(ma, mb)), castHue: Math.round(hueDeg(ma, mb)), warm: r4(warm / Math.max(1, nb)), lit: r4(lit), litHue: Math.round(litHue) };
}

/** P7-292: the limit on a lit cast of hue h (baseLook.ts litCastLimit): null for a warm hue (the warm share judges it). */
function litLimit(h) {
  if (h >= LIM.litRedHue[0] && h < LIM.litRedHue[1]) return LIM.litRedCast;
  if (h >= LIM.litWarmHue[0] && h <= LIM.litWarmHue[1]) return null;
  if (h >= LIM.litCoolHue[0] && h <= LIM.litCoolHue[1]) return LIM.coolCast;
  return LIM.litCast;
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
    const litLim = litLimit(m.litHue);
    const litOver = litLim !== null && m.lit > litLim + 1e-9;
    const over = m.cast > (cool ? LIM.coolCast : LIM.cast) + 1e-9 || m.warm > LIM.warm + 1e-9 || litOver;
    const why = exempt[name];
    const row = { name, region, variant, ...m, over, exempt: !!why };
    rows.push(row);
    note(`${over ? (why ? 'EXEMPT' : 'OVER') : 'ok'} ${name}: cast ${m.cast} @${m.castHue} warm ${Math.round(m.warm * 100)}% lit ${m.lit} @${m.litHue}${over && why ? ` (${why})` : ''}`);
    if (over && !why) problems.push(`${name} (${region} ${variant.time} ${variant.weather}): cast ${m.cast} @${m.castHue}, warm ${Math.round(m.warm * 100)}%, lit ${m.lit} @${m.litHue}${litOver ? ' (a single hue flood on the lit subject)' : ''} (limits ${cool ? `${LIM.coolCast} (a cool cast)` : LIM.cast}, ${Math.round(LIM.warm * 100)}%, lit ${litLim ?? 'warm share'})`);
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
  const settle = P && typeof P.settle === 'number' ? P.settle : 0.6;
  for (const v of (doPoses ? P.views : []).filter((x) => !x.hub && want(x.id))) {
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
      // P7-445: same as look_proof.js: `camera` is an anchor name or a free pose `{pos, target}`.
      if (typeof p.camera === 'string' || (p.camera && Array.isArray(p.camera.pos) && Array.isArray(p.camera.target))) {
        D.setCamera(p.camera);
        await S.waitSim(0.3);
      }
      await measure(`${v.id}_${p.id}`, v.region, v.variant);
    }
  }
  for (const s of H.spawns.filter((x) => doSpawns && want(x.name))) {
    const variant = { time: s.time, weather: s.weather };
    await load(s.region, variant);
    await measure(s.name, s.region, variant);
  }
  // P7-292: the night neon and rooftops cutscenes, each played from its first shot to its end (`ui('cutscene', {id})`: its
  // shots load their own regions); every shot is measured once `at` seconds into it (the shot's `at` in hue_all.json, else
  // `cutAt`), on a held step, as `cut_<shot id>`.
  for (const c of (H.cutscenes || []).filter((x) => doCuts && (want(`cut_${x.id}`) || only.some((o) => o.startsWith(`cut_${x.id}_`))))) {
    const cut = () => D.ui('state').cutscene;
    // Its first region loaded first (from the title screen the page shows the menu over the canvas).
    await load(c.region, { time: c.time, weather: c.weather });
    D.ui('cutscene', { id: c.id });
    await S.until(`${c.id} plays`, () => cut().playing && cut().id === c.id, 30, { wallMs: 90000 });
    const took = new Set();
    while (cut().playing && cut().id === c.id) {
      await S.frames(1);
      const cs = cut();
      if (!cs.playing || !cs.shot) continue;
      const name = `cut_${cs.shot}`;
      const at = (c.at && c.at[cs.shot]) ?? H.cutAt ?? 1.5;
      if (took.has(name) || cs.waiting || (cs.shotT ?? 0) < at || (cs.view?.fade ?? 0) > 0.05) continue;
      took.add(name);
      if (!want(name) && !want(`cut_${c.id}`)) continue;
      await measure(name, D.state().region, { time: c.time || '', weather: c.weather || '' });
    }
    const missing = (c.shots || []).filter((id) => !took.has(`cut_${id}`));
    if (missing.length) problems.push(`${c.id}: shots never measured: ${missing.join(', ')}`);
    note(`${c.id}: ${took.size} shots measured`);
    await S.waitSim(0.5);
  }
  const mine = (k) => (k.startsWith('cut_') ? doCuts : H.spawns.some((s) => s.name === k) ? doSpawns : doPoses);
  const unused = Object.keys(exempt).filter((k) => !only.length && mine(k) && !rows.some((r) => r.name === k));
  if (unused.length) problems.push(`exempt names no frame measured: ${unused.join(', ')}`);
  note(`${rows.length} frames, ${rows.filter((r) => r.over && !r.exempt).length} over the limit, ${rows.filter((r) => r.over && r.exempt).length} exempt`);
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log, summary: { rows } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
