// Back alley stills (P2-022). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the
// real follow camera at rat height, rat in frame) and takes a shot, then a high overview.
// Config: window.__baShots = { prefix, only: [names], high }.
// Checks per view: the camera is clear (cameraInfo), some small prop lies within 2 m of the rat; once: every sign was built
// and every text line is a word list entry (the region reports the signs it built; the words test is in vitest).
// Timing (P2-122): waits are sim time or game conditions (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const info0 = D.region('backAlleyInfo') || {};
const cfg = Object.assign({ prefix: `ba_${info0.weather || 'night'}`, only: null, high: true }, window.__baShots || {});
const P = Math.PI;
// feet on the surface the rat stands on; yaw 0 faces +z (south, the apartments), the camera sits behind the rat.
const views = [
  { name: 'arcade_back', feet: [1.05, 0.2, 0.4], yaw: P / 2 + 0.12, pitch: 0.2 },
  { name: 'ac_units', feet: [0.95, 0.2, -0.45], yaw: 2.4, pitch: 0.12 },
  { name: 'laundry_line', feet: 'laundry_line', yaw: 0.95, camYaw: -0.3, pitch: 0.3 },
  { name: 'stairs', feet: [10.12, 0.54, 1.12], yaw: P / 2 + 0.25, pitch: 0.2 },
  { name: 'junction_box', feet: [8.45, 0, -0.35], yaw: P + 0.25, pitch: -0.12 },
  { name: 'cat_crate', feet: [6.62, 0.726, 1.3], yaw: P / 2, camYaw: 0.6, pitch: 0.18 },
  { name: 'denki_vent', feet: [7.42, 0.64, 1.36], yaw: 0.1, pitch: 0.22 },
  { name: 'kitchen_back_door', feet: [5.0, 0.18, -1.2], yaw: P - 0.15, pitch: 0.2 },
];
const log = [];
try {
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  for (const v of views) {
    if (cfg.only && !cfg.only.includes(v.name)) continue;
    let feet = v.feet;
    if (typeof feet === 'string') {
      const a = D.region('anchorPos', { name: feet });
      feet = [a[0], a[1], a[2]];
    }
    D.region('cameraPlace', { feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    await S.waitSim(0.6);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) log.push(`${v.name}: camera not clear`);
    const near = (D.region('backAlleySmall') || []).filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
    if (near === 0) log.push(`${v.name}: no small prop within 2 m of the rat`);
    else log.push(`${v.name}: ${near} small props within 2 m, mode ${D.state().player.mode}`);
    await S.shot(`${cfg.prefix}_${v.name}`);
  }
  if (cfg.high) {
    D.setCamera('overview');
    await S.waitSim(0.5);
    await S.shot(`${cfg.prefix}_high`);
  }
  const signs = D.region('backAlleySigns') || [];
  const info = D.region('backAlleyInfo') || {};
  if (signs.length < 6) log.push(`only ${signs.length} signs listed`);
  if (info.signs !== signs.length) log.push(`signs built ${info.signs} of ${signs.length}`);
  log.push(`signs: ${signs.map((s) => s.lines.join('')).join(' ')}`);
  log.push(`lights: ${(info.lights || []).join(', ')}`);
  const bad = log.filter((l) => l.includes('not clear') || l.includes('no small prop') || l.startsWith('only') || l.startsWith('signs built'));
  return { ok: bad.length === 0, reason: bad.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
