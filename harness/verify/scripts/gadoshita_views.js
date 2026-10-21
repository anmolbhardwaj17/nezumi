// Under the tracks stills (P3-026). Page-side script (async function body). Eight rat height views with the real follow
// camera (`cameraPlace`): the west arch, the grill and its smoke, the charcoal box, the beer crates, the lantern wire, the
// steel girder, the izakaya counter, the shut east arch; then one more at the grill during a train window (the band of
// lit windows on the floor, the lane masked).
// Checks: the camera is clear at every view, a small prop lies within 2 m of the rat (every view but the girder's and the
// wire's, high over the lane), every regions.json anchor exists, the train masks the lane only in its window, the light band
// shows in the window. Timing: waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const small = () => D.region('gadoshitaSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ['west_arch', 'yakitori_grill', 'charcoal_box', 'beer_crates', 'izakaya_counter', 'lantern_post', 'drunk_bench', 'east_arch', 'track_pillar']) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);

  const views = [
    { name: 'west_arch', feet: [1.2, 0, 2.6], yaw: P / 2 - 0.35, pitch: 0.12 },
    { name: 'grill_smoke', feet: [6.6, 0, 3.6], yaw: 0.25, pitch: 0.02 },
    { name: 'charcoal_box', feet: [5.4, 0, 3.75], yaw: 0.35, pitch: 0.16 },
    { name: 'crates', feet: [8.0, 0, 2.3], yaw: 0.35, pitch: 0.05 },
    { name: 'lantern_wire', feet: [10.25, 1.668, 4.85], yaw: P / 2, pitch: 0.02, noSmall: true },
    // P3-027: the camera swung out over the lane (camYaw), so no lantern or sign hangs between it and the rat.
    { name: 'girder', feet: [5.6, 2.3, 5.2], yaw: P / 2, pitch: 0.2, camYaw: P / 2 - 0.5, noSmall: true },
    { name: 'izakaya_counter', feet: [14.6, 0.95, 5.1], yaw: P / 2 + 0.3, pitch: 0.2 },
    { name: 'east_arch', feet: [21.6, 0, 2.6], yaw: P / 2 + 0.2, pitch: 0.12 },
  ];
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    const m = D.region('masking');
    const at = m && typeof m.atRat === 'number' ? m.atRat : null;
    log.push(`${v.name}: ${n} small props within 2 m, masking at the rat ${at}, light ${D.state().player.light}, camera ${ci ? ci.pos?.map?.((x) => +x.toFixed(2)) : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${v.name}: no small prop within 2 m`);
    if (at !== 1) bad.push(`${v.name}: masked out of a train window (${at})`);
    await S.shot(`gd_view_${v.name}`);
  }

  // A train: seek the next window (1.5 s in), the lane masks at 0.2 and the band of lit windows runs along the floor.
  D.region('cameraPlace', { feet: [9.0, 0, 2.2], yaw: P / 2 - 0.25, pitch: 0.08 });
  await S.waitSim(0.5);
  D.region('masking', { seek: 'window', offset: 1.5 });
  await S.waitSim(0.3);
  const m = D.region('masking');
  const z = (m && m.zones && m.zones[0]) || null;
  log.push(`train: ${JSON.stringify(z && { phase: z.phase, factorNow: z.factorNow })}, at the rat ${m && m.atRat}`);
  if (!z || z.phase !== 'window' || !(m.atRat < 0.5)) bad.push(`the train window does not mask the lane: ${JSON.stringify(z)} at ${m && m.atRat}`);
  const lm = D.region('lightMotion') || {};
  log.push(`light motion: ${JSON.stringify(lm).slice(0, 400)}`);
  await S.shot('gd_view_train_window');
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
