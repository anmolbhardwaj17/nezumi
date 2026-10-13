// Shotengai west half stills (P2-019). Page-side script (async function body). Puts the rat at each view with
// `cameraPlace` (the real follow camera at rat height, rat in frame) and takes a shot, then a high overview.
// Config: window.__sgShots = { prefix, only: [names], high }.
// Checks per view: the camera is clear (cameraInfo), some small prop lies within 2 m of the rat; once: every sign was built
// and every text line is a word list entry (the region reports the signs it built; the words test is in vitest).
// Timing (P2-122): waits are sim time or game conditions (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const info0 = D.region('shotengaiInfo') || {};
const cfg = Object.assign({ prefix: `sg_${info0.weather || 'night'}`, only: null, high: true }, window.__sgShots || {});
const P = Math.PI;
// feet on the surface the rat stands on; yaw 0 faces +z (south), the camera sits behind the rat.
const views = [
  { name: 'noren', feet: [6.0, 0, -1.25], yaw: P, pitch: 0.06 },
  { name: 'vending_row', feet: [6.15, 0, 2.2], yaw: 0, pitch: 0.2 },
  { name: 'under_vending', feet: [5.66, 0, 3.05], yaw: 0, pitch: 0.3 },
  { name: 'tobacco_drop', feet: [9.34, 0.012, 2.9], yaw: 0, pitch: 0.2 },
  { name: 'bicycle_rack', feet: [13.6, 0, 1.55], yaw: 0.25, pitch: 0.24 },
  { name: 'umbrella_stand', feet: [2.45, 0, 2.95], yaw: 0.15, pitch: 0.22 },
  { name: 'drain_grate', feet: [9.85, 0, 0.1], yaw: P / 2, pitch: 0.3 },
  { name: 'alley_mouth', feet: [18.2, 0, 2.7], yaw: 0, pitch: 0.18 },
  // Only when asked for (heavy rain): the drips through the broken pane over the puddle by the bicycle rack.
  { name: 'drips', feet: [14.35, 0, -0.35], yaw: 2.35, pitch: 0.05, optional: true },
];
const log = [];
try {
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  for (const v of views) {
    if (cfg.only ? !cfg.only.includes(v.name) : v.optional) continue;
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    await S.waitSim(0.6);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) log.push(`${v.name}: camera not clear`);
    const near = (D.region('shotengaiSmall') || []).filter((p) => Math.hypot(p[1] - v.feet[0], p[2] - v.feet[1], p[3] - v.feet[2]) <= 2).length;
    if (near === 0) log.push(`${v.name}: no small prop within 2 m of the rat`);
    else log.push(`${v.name}: ${near} small props within 2 m`);
    await S.shot(`${cfg.prefix}_${v.name}`);
  }
  if (cfg.high) {
    D.setCamera('overview');
    await S.waitSim(0.5);
    await S.shot(`${cfg.prefix}_high`);
  }
  const signs = D.region('shotengaiSigns') || [];
  const info = D.region('shotengaiInfo') || {};
  if (signs.length < 10) log.push(`only ${signs.length} signs listed`);
  if (info.signs !== signs.length) log.push(`signs built ${info.signs} of ${signs.length}`);
  log.push(`signs: ${signs.map((s) => s.lines.join('')).join(' ')}`);
  const bad = log.filter((l) => l.includes('not clear') || l.includes('no small prop') || l.startsWith('only') || l.startsWith('signs built'));
  return { ok: bad.length === 0, reason: bad.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
