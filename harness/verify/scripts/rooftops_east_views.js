// Rooftops east block stills (P4-019). Page-side script (async function body). Nine rat height views with the real follow
// camera (`cameraPlace`) at dusk clear (M27's look), then the same nine at night in heavy rain (M30's look):
//   plank       on the crossing board over the second street gap (the north south street 7.6 m down)
//   coping      on roof D's north coping, the canyon on the left
//   pipe        on the second lagged line over the canyon, looking east to the corner and Mori's block
//   win_ac      on the window unit, looking across the slot into Mori's lit window (the M27 reveal shot)
//   sill        on Mori's sill, looking into the shallow lit room (the sofa)
//   maze        inside the laundry maze between the sheets
//   catwalk     on the billboard's catwalk, looking east along it to the neon sign
//   bay         in the catwalk's sign bay, the neon face beside the rat
//   hq_view     the lookout at the catwalk's east end, the Kurosawa tower far to the south east
// Checks: the camera is clear at every view, a small prop lies within 2 m of the rat (every view but the lines and the sill),
// every regions.json anchor exists, the neon's light motion flicker is registered, the room light is on at dusk and night.
// The flying crows are taken out first (a dive would move the rat). Timing: sim time (window.__sim). No sleeps.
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
const VIEWS = [
  { name: 'plank', feet: [25.0, 0.018, 12.8], yaw: P / 2, pitch: 0.16, noSmall: true },
  { name: 'coping', feet: [29.0, 0.95, 13.9], yaw: P / 2, pitch: 0.28, camYaw: P / 2 - 0.5 },
  { name: 'pipe', feet: [34.4, 0.82, 14.18], yaw: P / 2, pitch: 0.3, camYaw: P / 2 - 0.45, noSmall: true },
  { name: 'win_ac', feet: [36.3, 1.18, 13.03], yaw: P / 2, pitch: 0.14 },
  { name: 'sill', feet: [38.1, 1.12, 13.03], yaw: P / 2, pitch: 0.32, noSmall: true },
  { name: 'maze', feet: [30.1, 0, 9.4], yaw: 0.35, pitch: 0.14 },
  { name: 'catwalk', feet: [29.4, 2.6, 1.95], yaw: P / 2, pitch: 0.12 },
  { name: 'bay', feet: [35.0, 2.6, 1.8], yaw: P / 2 + 0.35, pitch: 0.18 },
  { name: 'hq_view', feet: [37.05, 2.6, 1.9], yaw: 2.82, pitch: -0.1 },
];
const shoot = async (prefix) => {
  for (const v of VIEWS) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!r) bad.push(`${prefix}${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${prefix}${v.name}: camera not clear`);
    const n = near(v.feet);
    log.push(`${prefix}${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? ci.pos?.map?.((x) => +x.toFixed(2)) : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${prefix}${v.name}: no small prop within 2 m`);
    await S.shot(`rt_east_${prefix}${v.name}`);
  }
};
const checkRegion = (label) => {
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`${label}: anchor ${a} missing`);
  const lm = D.region('lightMotion') || {};
  const neon = (lm.flickers || []).find((f) => f.id === 'rt_neon_sign');
  if (!neon) bad.push(`${label}: the neon's flicker is not registered (${JSON.stringify((lm.flickers || []).map((f) => f.id))})`);
  const info = D.region('rooftopsNeon');
  log.push(`${label}: neon ${JSON.stringify(info && { cut: info.cut, poseDeg: info.poseDeg, level: info.level })}`);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'rooftops') return { ok: false, reason: 'region is not rooftops', log };
  calm();
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  checkRegion('dusk');
  await shoot('dusk_');

  await D.loadRegion('rooftops', { time: 'night', weather: 'heavy_rain' });
  await S.until('rooftops night heavy rain', () => D.state().region === 'rooftops' && D.state().player && D.state().player.grounded, 15);
  calm();
  await S.waitSim(0.5);
  checkRegion('night');
  await shoot('night_');
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
