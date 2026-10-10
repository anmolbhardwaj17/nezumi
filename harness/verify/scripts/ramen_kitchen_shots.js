// Ramen kitchen stills (P2-014). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the
// real follow camera at rat height, rat in frame) and takes a shot. Config: window.__kitchenShots = { prefix, only: [names], high }.
// Timing (P2-122): waits are sim time, render frames or game conditions (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const info0 = D.region('kitchenInfo') || {};
const auto = info0.era === 'past' ? 'rk_past' : info0.time === 'day' ? 'rk_day' : info0.weather === 'rain' ? 'rk_rain' : 'rk_night';
const cfg = Object.assign({ prefix: auto, only: null, high: true }, window.__kitchenShots || {});
const P = Math.PI;
// feet are on the surface the rat stands on; yaw 0 faces +z, the camera sits behind the rat.
const views = [
  { name: 'drain', feet: [-1.2, 0, 0.85], yaw: P, pitch: 0.3 },
  { name: 'under_fridge', feet: [1.5, 0, -0.78], yaw: 2.2, pitch: 0.16 },
  { name: 'counter_edge', feet: [-1.1, 0.9, -1.5], yaw: P, pitch: 0.12 },
  { name: 'spice_shelf', feet: [-1.0, 1.2, -1.93], yaw: 1.95, pitch: 0.15 },
  { name: 'stove_top', feet: [0.25, 0.95, -1.4], yaw: P, pitch: 0.22 },
  { name: 'mop_bucket', feet: [-1.65, 0, 1.4], yaw: -P / 2, pitch: 0.25 },
  { name: 'back_door_gap', feet: [0.1, 0, 1.5], yaw: 0, pitch: 0.2 },
  { name: 'noren_doorway', feet: [-2.2, 0, 0.55], yaw: -P / 2, pitch: 0.2 },
];
const log = [];
try {
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  for (const v of views) {
    if (cfg.only && !cfg.only.includes(v.name)) continue;
    const info = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    await S.waitSim(0.6);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) log.push(`${v.name}: camera not clear`);
    // The small things rule: some small prop (cap, scallion, bowl, jar, clutter) within 2 m of the rat.
    const near = (D.region('kitchenSmall') || []).filter((p) => Math.hypot(p[1] - v.feet[0], p[2] - v.feet[1], p[3] - v.feet[2]) <= 2).length;
    if (near === 0) log.push(`${v.name}: no small prop within 2 m of the rat`);
    else log.push(`${v.name}: ${near} small props within 2 m`);
    await S.shot(`${cfg.prefix}_${v.name}`);
  }
  if (cfg.high) {
    D.setCamera('overview');
    await S.waitSim(0.5);
    await S.shot(`${cfg.prefix}_high`);
  }
  const bad = log.filter((l) => l.includes('not clear') || l.includes('no small prop'));
  return { ok: bad.length === 0, reason: bad.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
