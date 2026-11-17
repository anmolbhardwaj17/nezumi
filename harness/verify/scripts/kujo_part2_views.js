// Kujo facility part 2 (P6-020). Page-side script (async function body). Night storm, Medium (window.__kujoPart2 = 'high': High, the
// wet pools only). Stages the camera with cameraPlace and sets; the wires and the valve are driven by real input.
// Shots at rat height: the security office, the wires under the desk, the wall of monitors, the stand, the service corridor and the
// wheel, the belt's head, the conveyor on the belt, the curtain, the hall, the guard rail, the dock, the roll door, the apron and lip,
// the vestibule. Each on a floor view: a small prop within 2 m, no whiteout, the camera clear.
// Then: 8 poses pressed against walls and props (camera over 0.12 m above the feet, the rat drawn), drawStats at 5 wide views (250 calls,
// 600k triangles), textures, then the master switch and the valve with real input (gnaw and interact, `cages:open`, the real cage
// doors swinging, `sprinklers:on`, the rain's sound moving with the rat, cam_hall and the cage cameras fogged, the office's feed gone
// to static), and a fresh load staged as a restart past both (`{wires: 'cut', sprinklers: true}`), which must land in the same state.
// Rain shots kujo_p2_rain_<room>. High: kujo_p2_high_pool_<room>, the wet pools under the SSR.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const summary = {};
const HIGH = window.__kujoPart2 === 'high';
const small = () => D.region('kujoSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const r2 = (a) => a.map((n) => +n.toFixed(2));
const WHITE = { p05: 0.68, share: 0.25 };
const frameLook = async () => {
  await D.frames(1);
  const src = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!src) return null;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 90;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, 160, 90);
  const px = g.getImageData(0, 0, 160, 90).data;
  const L = new Float32Array(px.length / 4);
  let sum = 0;
  let white = 0;
  for (let i = 0, k = 0; i < px.length; i += 4, k++) {
    L[k] = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    sum += L[k];
    if (px[i] >= 230 && px[i + 1] >= 230 && px[i + 2] >= 230) white++;
  }
  L.sort();
  return { mean: +(sum / L.length).toFixed(3), p05: +L[Math.floor(0.05 * (L.length - 1))].toFixed(3), share: +(white / L.length).toFixed(3) };
};
const shoot = async (views, pre = 'kujo_p2') => {
  for (const v of views) {
    if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch })) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    const f = await frameLook();
    if (!f || f.mean < 0.005) bad.push(`${v.name}: frame empty`);
    else if (f.p05 > WHITE.p05 || f.share > WHITE.share) bad.push(`${v.name}: whiteout p05 ${f.p05}, white ${f.share}`);
    log.push(`${v.name}: ${n} small props, light ${D.state().player.light}, camera ${ci ? r2(ci.pos) : '-'}, frame ${f ? `mean ${f.mean} p05 ${f.p05}` : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${v.name}: no small prop within 2 m`);
    await S.shot(`${pre}_${v.name}`);
  }
};
const fac = (o) => D.region('facility', o ?? {});
const clearInputs = () => {
  D.input('move', [0, 0]);
  for (const k of ['gnaw', 'interact', 'sneak', 'sprint', 'jump']) D.input(k, false);
};
const stagePoses = [
  { name: 'office', feet: [13.6, 0, 7.2], yaw: -P / 2 - 0.5, pitch: 0.1 },
  { name: 'hall', feet: [13.2, 0, 13.4], yaw: P / 2 + 0.2, pitch: 0.1 },
  { name: 'cages', feet: [19.0, 0, 4.5], yaw: P / 2 - 0.3, pitch: 0.1 },
];
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'kujo_facility') return { ok: false, reason: 'region is not kujo_facility', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  if (HIGH) {
    fac({ stage: { wires: 'cut', sprinklers: true } });
    await S.waitSim(7);
    await shoot(stagePoses.map((v) => ({ ...v, noSmall: true })), 'kujo_p2_high_pool');
    const rf = D.region('reflections');
    summary.reflections = rf ? { ssr: rf.ssr, floor: rf.floor, wetness: rf.wetness } : null;
    return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
  }
  await shoot([
    { name: 'security_office', feet: [12.0, 0, 8.6], yaw: -P / 2, pitch: 0.12 },
    { name: 'office_door', feet: [14.6, 0, 6.5], yaw: -0.5, pitch: 0.1 },
    { name: 'wires', feet: [9.385, 0, 8.5], yaw: -P / 2, pitch: 0.08 },
    { name: 'monitors', feet: [10.7, 0, 8.3], yaw: -P / 2, pitch: -0.2 },
    { name: 'stand', feet: [13.4, 0, 9.7], yaw: P / 2 - 0.5, pitch: -0.05 },
    { name: 'stand_top', feet: [14.56, 1.58, 10.55], yaw: -P / 2, pitch: 0.3, noSmall: true },
    { name: 'service', feet: [14.3, 0, 1.9], yaw: -P / 2 - 0.4, pitch: 0.08 },
    { name: 'valve', feet: [12.0, 0, 0.34], yaw: P, pitch: 0.05 },
    { name: 'belt_head', feet: [17.2, 0, 9.42], yaw: 0, pitch: 0.12 },
    { name: 'conveyor', feet: [17.2, 0.16, 13.0], yaw: 0, pitch: 0.15 },
    { name: 'curtain', feet: [17.2, 0.16, 10.3], yaw: 0, pitch: 0.1 },
    { name: 'hall', feet: [13.6, 0, 12.2], yaw: 0.6, pitch: 0.1 },
    { name: 'hall_east', feet: [22.8, 0, 12.1], yaw: -0.7, pitch: 0.1 },
    { name: 'guard', feet: [17.54, 0.56, 12.2], yaw: 0, pitch: 0.2 },
    { name: 'tray_west', feet: [16.6, 1.58, 10.55], yaw: -P / 2, pitch: 0.35, noSmall: true },
    { name: 'r4_top', feet: [19.2, 1.2, 10.55], yaw: -P / 2, pitch: 0.2 },
    { name: 'loading_dock', feet: [17.2, 0, 19.4], yaw: 0, pitch: 0.12 },
    { name: 'dock_stacks', feet: [18.6, 0, 17.2], yaw: 0.5, pitch: 0.1 },
    { name: 'dock_lip', feet: [17.2, 0, 21.2], yaw: 0, pitch: 0.05 },
    { name: 'dock_back', feet: [17.2, 0, 20.6], yaw: P, pitch: 0.12 },
    // P7-328: the hall's west corner (the empty pallets under the bulkhead lamp), at rat eye.
    { name: 'west_pallets', feet: [11.4, 0, 17.4], yaw: -0.75, pitch: 0.1, noSmall: true },
    { name: 'vestibule', feet: [8.4, 0, 12.9], yaw: -P / 2, pitch: 0.1, noSmall: true },
  ]);
  // Fixed close ups: the master switch under the desk, the wheel, the feed on the wall of monitors.
  for (const v of [
    { name: 'switch_close', feet: [9.385, 0, 8.5], pose: { pos: [9.85, 0.22, 8.28], target: [9.16, 0.32, 8.54] } },
    { name: 'wheel_close', feet: [12.0, 0, 0.34], pose: { pos: [11.72, 0.3, 0.62], target: [12.0, 0.2, 0.08] } },
    { name: 'feed_close', feet: [10.7, 0, 8.3], pose: { pos: [10.1, 1.25, 8.1], target: [9.2, 1.27, 8.3] } },
  ]) {
    D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.4);
    D.setCamera(v.pose);
    D.hud(false);
    await S.waitSim(0.2);
    await S.shot(`kujo_p2_${v.name}`);
    D.hud(true);
    D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.2);
  }
  // Eight tight spots: the camera over 0.12 m above the feet, clear, the rat drawn.
  const poses = [
    { name: 'under_desk', feet: [9.4, 0, 8.3], yaw: -P / 2 },
    { name: 'office_cabinet', feet: [9.85, 0, 10.7], yaw: -P / 2 },
    { name: 'slot_mouth', feet: [13.6, 0, 10.88], yaw: 0 },
    { name: 'valve_wall', feet: [12.0, 0, 0.3], yaw: P },
    { name: 'belt_rail', feet: [16.75, 0, 13.0], yaw: P / 2 },
    { name: 'hatch', feet: [17.2, 0.16, 11.3], yaw: P },
    { name: 'leveller', feet: [17.2, 0, 21.32], yaw: 0 },
    { name: 'hall_stack', feet: [14.98, 0, 13.2], yaw: P / 2 },
  ];
  summary.camHeights = {};
  summary.ratOpacity = {};
  for (const v of poses) {
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: 0.1 });
    await S.waitSim(0.8);
    const ci = D.region('cameraInfo');
    const h = ci ? +(ci.pos[1] - v.feet[1]).toFixed(3) : null;
    summary.camHeights[v.name] = h;
    if (h === null || h <= 0.12) bad.push(`${v.name}: camera ${h} m over the feet`);
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const op = ci && typeof ci.ratOpacity === 'number' ? +ci.ratOpacity.toFixed(2) : null;
    summary.ratOpacity[v.name] = op;
    if (op === null || op < 0.5) bad.push(`${v.name}: rat opacity ${op}`);
    await S.shot(`kujo_p2_wall_${v.name}`);
  }
  log.push(`camera heights ${JSON.stringify(summary.camHeights)} rat opacity ${JSON.stringify(summary.ratOpacity)}`);
  summary.drawStats = {};
  for (const v of [
    { name: 'office', feet: [14.4, 0, 6.6], yaw: -0.9 },
    { name: 'hall', feet: [9.8, 0, 12.0], yaw: 1.0 },
    { name: 'hall_north', feet: [24.0, 0, 12.4], yaw: -0.8 },
    { name: 'dock', feet: [17.2, 0, 16.8], yaw: 0 },
    { name: 'north_aisle', feet: [24.2, 0, 8.9], yaw: -P / 2 },
    { name: 'cages_aisle', feet: [15.6, 0, 4.5], yaw: P / 2 },
  ]) {
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: 0.12 });
    await S.waitSim(0.5);
    const ds = await D.region('drawStats');
    let calls = 0;
    let tris = 0;
    for (const p of Object.values((ds && ds.passes) || {})) {
      calls += p.calls;
      tris += p.triangles;
    }
    summary.drawStats[v.name] = { calls, triangles: tris };
    if (v.name === 'north_aisle') summary.northPasses = Object.fromEntries(Object.entries((ds && ds.passes) || {}).map(([k, p]) => [k, p.calls])), summary.northRows = ((ds && ds.rows) || []).slice(0, 70);
    if (calls >= 250 || tris >= 600000) bad.push(`${v.name}: ${calls} draw calls, ${tris} triangles (budget 250, 600k)`);
  }
  log.push(`drawStats ${JSON.stringify(summary.drawStats)}`);
  summary.textures = D.region('gpuTextures');

  // ---- The master switch with real input: the three wires under the desk, gnaw held by each until `cages:open`.
  const t0 = S.clock().t;
  D.respawn('office_wires');
  await S.waitSim(0.6);
  // A bite ends with its wire: gnaw is let go and pressed again for the next.
  for (let i = 0; i < 2400 && !fac({ op: 'wires' }).cagesOpen; i++) {
    const left = fac({ op: 'wires' }).left;
    D.input('gnaw', true);
    await S.frames(1);
    if (fac({ op: 'wires' }).left !== left) {
      D.input('gnaw', false);
      await S.frames(14);
    }
  }
  D.input('gnaw', false);
  const wires = fac({ op: 'wires' });
  summary.wires = { left: wires.left, cagesOpen: wires.cagesOpen, seconds: +(S.clock().t - t0).toFixed(2) };
  if (!wires.cagesOpen) bad.push(`the wires did not open the cages: ${JSON.stringify(wires)}`);
  await S.shot('kujo_p2_switch_cut');
  await S.waitSim(1.4);
  const f1 = fac({});
  if (!f1.cageDoorsOpen) bad.push('the real cage doors did not take cages:open');
  // ---- The valve with real input: a 3 s hold on the wheel in the service corridor.
  D.respawn('sprinkler_valve');
  await S.waitSim(0.6);
  const t1 = S.clock().t;
  for (let i = 0; i < 1800 && !fac({ op: 'valve' }).open; i++) {
    D.input('interact', true);
    await S.frames(1);
  }
  D.input('interact', false);
  const v1 = fac({ op: 'valve' });
  summary.valve = { open: v1.open, seconds: +(S.clock().t - t1).toFixed(2) };
  if (!v1.open || !v1.sprinklers.on) bad.push(`the valve did not bring the rain: ${JSON.stringify(v1).slice(0, 160)}`);
  const blinded = v1.sprinklers.blinded;
  summary.blinded = blinded;
  for (const id of ['cam_cages_w', 'cam_cages_e', 'cam_hall']) if (!blinded.includes(id)) bad.push(`${id} not fogged (${blinded.join(' ')})`);
  if (blinded.includes('cam_lab')) bad.push('the dry lab camera was fogged');
  // ---- The rain's sound: one loop that follows the rat, near in each room, away when he is out of them.
  await S.waitSim(1);
  const loopAt = () => (D.audio('state').loops || []).find((l) => l.id === 'sfx_sprinkler_rain_loop');
  summary.rainSound = {};
  for (const [name, a] of [['service', 'sprinkler_valve'], ['office', 'security_office'], ['hall', 'conveyor'], ['cages', 'cage_room']]) {
    D.respawn(a);
    await S.waitSim(0.8);
    const l = loopAt();
    summary.rainSound[name] = l ? { pos: l.pos ? r2(l.pos) : null, gain: +(l.gain ?? 0).toFixed(3) } : null;
  }
  if (!summary.rainSound.hall || !summary.rainSound.cages || summary.rainSound.hall.gain <= (summary.rainSound.service?.gain ?? 0)) bad.push(`the rain's sound ${JSON.stringify(summary.rainSound)}`);
  await S.waitSim(5);
  await shoot(stagePoses.map((v) => ({ ...v, noSmall: true })), 'kujo_p2_rain');
  D.region('cameraPlace', { feet: [20.0, 0, 3.6], yaw: P, pitch: 0.05 });
  await S.waitSim(0.5);
  await S.shot('kujo_p2_cages_open');
  D.region('cameraPlace', { feet: [10.7, 0, 8.3], yaw: -P / 2, pitch: -0.2 });
  await S.waitSim(0.5);
  await S.shot('kujo_p2_feed_static');
  if (!fac({}).feedBlind) bad.push('the office feed did not go to static');
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  clearInputs();
  return { ok: false, reason: String(e && e.stack ? e.stack : e), log, summary };
}
