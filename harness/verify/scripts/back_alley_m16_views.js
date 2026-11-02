// P3-029: the back alley at dusk for M16 "White Vans". Page-side script (async function body), lockstep, dusk clear.
// 1. The Kujo van at the street end: its headlight pass (a light motion sweep card plus a stealth only spot the gem reads)
//    is started with region('lightMotion', {trigger}) (staging, as the light motion scenarios do). The rat waits on the
//    floor in the beam's path (cameraPlace, then nothing but reads): `state().player.light` (the 10 Hz gem) and
//    region('lightAt') are logged before the pass (dark), at the pass's brightest (lit) and after it (dark again).
//    P5-086: the van also passes on its own schedule (VAN_BEAM.every, 14 to 22 s apart, 6 s long, by the region's visual
//    clock) and the TV over the alley flickers, so a free read before or after could land in a scheduled pass (the gem
//    there reads 0.66). The dark readings are taken on held visual clock phases with the van at rest (S.gemRanges over
//    150 phases, 9 s: the TV's slowest cycle), judged at the brightest of them; the 10 Hz gem is read held on that phase.
// 2. Shots at rat height (cameraPlace: the real follow camera, the rat in frame): ba_m16_van (the van's headlights in the
//    mouth, mid pass), ba_m16_nest_1 to _4 (each pup nest: under the stairs, behind the trash bags, in the beer crate, by
//    the gas meters), ba_m16_bait (a laid bait box by the meter box).
// FAILS when the van, a nest, a bait box or the sweep is missing, the gem is not Lit (0.45 or more) in the beam at the pass's
// peak or not Hidden (under 0.25) before and after it, or a camera is not clear.
const D = window.__nezumi.debug;
const S = window.__sim;
const P = Math.PI;
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, summary: extra });
const SWEEP = 'kujo_van_headlights';
const r3 = (n) => Math.round(n * 1000) / 1000;
const sweep = () => (D.region('lightMotion').sweeps || []).find((s) => s.id === SWEEP);
/** The van at rest (no scheduled or triggered pass shining) on the current visual clock. */
const vanAtRest = () => {
  const s = sweep();
  const v = D.region('pestVan');
  return !(s && s.active) && !(v && v.level > 1e-3);
};
/**
 * The gem at `station` between passes: the brightest of 150 held visual clock phases from 0.5 s ahead (0.061 s apart)
 * on which the van is at rest, then the rat's 10 Hz gem read with the clock held on that phase.
 */
async function darkGem(station) {
  const t = S.clock().t;
  const r = (await S.gemRanges([['station', station]], { phases: S.gemPhases(150, 0.061, t + 0.5), keep: vanAtRest })).station;
  if (!(r.n >= 30)) throw new Error(`only ${r.n} held phases with the van at rest`);
  D.region('visualClock', { at: r.maxAt });
  await S.waitSim(0.3);
  const gem = r3(D.state().player.light);
  const rest = vanAtRest();
  D.region('visualClock', { at: null });
  if (!rest) throw new Error(`the van is not at rest on the held phase ${r.maxAt}`);
  return { gem, at: r.max, min: r.min, phase: r3(r.maxAt), phases: r.n };
}
async function place(feet, yaw, pitch, camYaw) {
  if (!D.region('cameraPlace', { feet, yaw, pitch, ...(camYaw !== undefined ? { camYaw } : {}) })) throw new Error(`cameraPlace failed at ${JSON.stringify(feet)}`);
  await S.waitSim(0.6);
  const ci = D.region('cameraInfo');
  if (!ci || ci.clear === false) note(`camera not clear at ${JSON.stringify(feet)}`);
}
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const info = D.region('backAlleyInfo') || {};
  note(`variant ${info.time} ${info.weather} m16 ${info.m16}`);
  if (info.time !== 'dusk' || !info.m16) return fail(`not the M16 dusk alley: ${JSON.stringify({ time: info.time, m16: info.m16 })}`);
  if (!sweep()) return fail('no kujo_van_headlights sweep');
  const van0 = D.region('pestVan');
  if (!van0) return fail('no pest van');

  // ---- 1. The gem in the beam: the rat on the floor 6 m in from the mouth, north of the middle (where the beam swings).
  const STATION = [19.0, 0, -0.45];
  await place(STATION, -P / 2, 0.15);
  await S.waitSim(0.5);
  const before = await darkGem(STATION);
  note(`before the pass: gem ${before.gem}, lightAt ${before.at} (held phases ${before.phases}, ${before.min} to ${before.at}), van ${JSON.stringify(D.region('pestVan'))}`);
  D.region('lightMotion', { trigger: SWEEP });
  let peak = { gem: 0, at: 0, u: 0, cd: 0 };
  let vanShot = false;
  const t0 = S.clock().t;
  for (;;) {
    await S.waitSim(1 / 30);
    const v = D.region('pestVan');
    const g = D.state().player.light;
    const at = D.region('lightAt', { pos: STATION });
    if (g > peak.gem) peak = { gem: r3(g), at, u: v.u, cd: v.cd, dir: v.dir };
    if (S.clock().t - t0 > 6.4 && v.level < 1e-3) break;
    if (S.clock().t - t0 > 9) break;
  }
  note(`in the pass (brightest gem): ${JSON.stringify(peak)}`);
  await S.waitSim(1.0);
  const after = await darkGem(STATION);
  note(`after the pass: gem ${after.gem}, lightAt ${after.at} (held phases ${after.phases}, ${after.min} to ${after.at})`);

  // ---- 2. Shots. The van mid pass from rat height down the alley (the headlights in the mouth).
  await place([18.6, 0, -0.15], P / 2 + 0.05, 0.08);
  D.region('lightMotion', { trigger: SWEEP });
  await S.until('the van pass half way', () => (sweep() || {}).u >= 0.42, 8);
  const vs = sweep();
  note(`van shot: sweep u ${vs.u} level ${vs.level}, van ${JSON.stringify(D.region('pestVan'))}`);
  if (!(vs.level > 0.5)) return fail(`the van pass is not lit in its shot: level ${vs.level}`);
  D.hud(false);
  await S.shot('ba_m16_van');
  vanShot = true;
  await S.until('the van pass over', () => !(sweep() || {}).active, 8);

  const nests = [1, 2, 3, 4].map((n) => [`pup_nest_${n}`, D.region('anchorPos', { name: `pup_nest_${n}` })]);
  for (const [id, a] of nests) if (!a) return fail(`no ${id} anchor`);
  // Each nest from rat height: the rat on the floor on the way to it (cameraPlace, facing it), the camera low and off to one
  // side of the rat so the nest and the rat are both in frame (`side` +1 puts the camera on the rat's left).
  const views = [
    { name: 'ba_m16_nest_1', nest: 'pup_nest_1', feet: [10.35, 0, 0.82], side: 1 },
    { name: 'ba_m16_nest_2', nest: 'pup_nest_2', feet: [8.45, 0, -0.75], side: -1 },
    { name: 'ba_m16_nest_3', nest: 'pup_nest_3', feet: [13.95, 0, -0.7], side: -1 },
    { name: 'ba_m16_nest_4', nest: 'pup_nest_4', feet: [3.95, 0, -0.8], side: 1 },
    // The laid bait box by the meter box (its spot is bait_meter; the box goes down under the man's left hand).
    { name: 'ba_m16_bait', at: [4.79, 0.03, 1.31], feet: [4.35, 0, 0.82], side: -1 },
  ];
  for (const v of views) {
    const n = v.nest ? D.region('anchorPos', { name: v.nest }) : v.at;
    const dx = n[0] - v.feet[0];
    const dz = n[2] - v.feet[2];
    const d = Math.hypot(dx, dz);
    const u = [dx / d, dz / d];
    const yaw = Math.atan2(u[0], u[1]);
    await place(v.feet, yaw, 0.12);
    // The rat's left is +x at yaw 0 (the model faces +z): left of u is (u.z, -u.x).
    const left = [u[1], -u[0]];
    const mid = [(v.feet[0] + n[0]) / 2, (v.feet[2] + n[2]) / 2];
    const pos = [mid[0] - u[0] * 0.7 + left[0] * 0.42 * v.side, 0.24, mid[1] - u[1] * 0.7 + left[1] * 0.42 * v.side];
    D.setCamera({ pos, target: [mid[0] + u[0] * 0.1, 0.05, mid[1] + u[1] * 0.1] });
    await S.waitSim(0.3);
    D.hud(false);
    await S.shot(v.name);
  }
  const ok = { peakLit: peak.gem >= 0.45, beforeDark: before.gem < 0.25, afterDark: after.gem < 0.25 };
  const summary = { before, peak, after, ok, vanShot, nests: nests.map(([id, a]) => [id, a.map(r3)]) };
  if (!ok.peakLit) return fail(`the gem in the van's beam peaked at ${peak.gem} (Lit needs 0.45)`, summary);
  if (!ok.beforeDark || !ok.afterDark) return fail(`the gem between passes is not dark: before ${before.gem}, after ${after.gem}`, summary);
  const bad = log.filter((l) => l.includes('not clear'));
  if (bad.length) return fail(bad.join('; '), summary);
  return { ok: true, log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.region('visualClock', { at: null });
  D.hud(true);
}
