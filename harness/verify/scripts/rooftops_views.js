// Rooftops stills (P4-018). Page-side script (async function body). Eight rat height views by day (clear) with the real
// follow camera (`cameraPlace`): the ladder top, the water tank, the laundry roof (on the line between the sheets), the
// fallen gutter's high end, the spoon launcher, the cable bridge, Karasu's nest, the antenna; then three in night fog
// (the ladder top, the laundry, the nest) for the placeholder night light.
// Checks: every regions.json anchor exists (the east block's stubs too), the camera is clear at every view, a small prop
// lies within 2 m of the rat (every view but the two on lines), the gust zone and the crows are there. The flying crows are
// taken out first (they would dive at a still rat); Karasu stays on his dish. Timing: waits are sim time (window.__sim);
// shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const small = () => D.region('rooftopsSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['ladder_top', 'water_tank', 'laundry_roof', 'cable_bridge', 'billboard_catwalk', 'neon_sign', 'karasu_nest', 'antenna', 'hq_view', 'mori_window'];
const calm = () => {
  for (const id of ['crow_a', 'crow_b']) D.region('crows', { op: 'remove', id });
};
const shoot = async (prefix, views) => {
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${prefix}${v.name}: camera not clear`);
    const n = near(v.feet);
    log.push(`${prefix}${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? ci.pos?.map?.((x) => +x.toFixed(2)) : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${prefix}${v.name}: no small prop within 2 m`);
    await S.shot(`rt_view_${prefix}${v.name}`);
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'rooftops') return { ok: false, reason: 'region is not rooftops', log };
  calm();
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  const crows = D.region('crows') || {};
  const karasu = (crows.crows || []).find((c) => c.id === 'karasu');
  if (!karasu) bad.push('Karasu is not on his dish');
  const g = D.region('gusts') || {};
  if (!g.zones || g.zones.length < 1) bad.push(`no gust zone (${JSON.stringify(g).slice(0, 120)})`);
  log.push(`gust zones ${JSON.stringify((g.zones || []).map((z) => z.id))}, crows ${JSON.stringify((crows.crows || []).map((c) => c.id))}`);

  const day = [
    { name: 'ladder_top', feet: [2.3, 0, 1.7], yaw: 0.45, pitch: 0.1 },
    { name: 'tank', feet: [13.75, -0.5, 6.15], yaw: 0.45, pitch: 0.22 },
    { name: 'laundry', feet: [4.2, 1.25, 11.0], yaw: P / 2, pitch: 0.06, noSmall: true },
    { name: 'gutter', feet: [13.35, -1.4, 4.4], yaw: -P / 2 - 0.25, pitch: 0.2 },
    { name: 'launcher', feet: [13.8, -1.4, 4.55], yaw: 0.1, pitch: 0.12 },
    { name: 'cable_bridge', feet: [16.6, 0.85, 10.0], yaw: P / 2, pitch: 0.4, camYaw: P / 2 - 0.65, noSmall: true },
    { name: 'nest', feet: [14.25, 0.9, 10.75], yaw: 0.55, pitch: 0.12 },
    { name: 'antenna', feet: [20.8, 0, 10.0], yaw: 0.75, pitch: 0.2 },
  ];
  await shoot('', day);

  // Night fog: the placeholder lamps (the look pass follows).
  await D.loadRegion('rooftops', { time: 'night', weather: 'fog' });
  await S.until('rooftops night fog', () => D.state().region === 'rooftops' && D.state().player && D.state().player.grounded, 15);
  calm();
  await S.waitSim(0.5);
  await shoot('night_', [
    { name: 'ladder_top', feet: [2.3, 0, 1.7], yaw: 0.45, pitch: 0.1 },
    { name: 'laundry', feet: [3.2, 0, 9.4], yaw: 0.2, pitch: 0.12 },
    { name: 'nest', feet: [14.25, 0.9, 10.75], yaw: 0.55, pitch: 0.12 },
  ]);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
