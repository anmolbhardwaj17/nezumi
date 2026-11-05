// Kujo facility stills (P6-015, part 1). Page-side script (async function body). Rat height views at night with the real
// follow camera (`cameraPlace`): the vent route on the trunk's top at the roof stack, the trunk over the lab, the fire collar,
// the trunk over the gas chambers, the branch's open end over the bench, the bench, the lab floor and the fume hood, the
// corridor's mouths, the cage room's door, the prisoners in R2a and R3, the crates, R2a's top and the cross aisle, the hose,
// the cable trays, R3's top, tetsu_cage; fixed poses of Tetsu in his cage and a prisoner behind the wire.
// Checks: every regions.json anchor exists, the camera is clear at every view, no view whites out, a small prop lies within
// 2 m of the rat in the floor views, the three cameras are spawned, the coverage snapshot (route A's points seen by none, the
// lab floor and R2b by one or more), 8 poses pressed against walls, the bench, the hood, a rack, Tetsu's table and the
// collar keep the camera over 0.12 m above the feet, and the wide views draw under 250 calls and 600k triangles (drawStats).
// Timing: waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const summary = {};
const small = () => D.region('kujoSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['loading_dock', 'cage_room', 'tetsu_cage', 'gas_chamber', 'conveyor', 'security_office', 'sprinkler_valve', 'vent_route', 'lab_bench'];
const r2 = (a) => a.map((n) => +n.toFixed(2));
// Whiteout guard (the koban views' rule): the frame just rendered, scaled to 160 x 90; a view FAILS when even its darkest 5% is
// light (p05 over 0.68) or more than a quarter of its pixels are near white. The facility is pale on purpose: p05 is logged.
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
const whiteCheck = (name, f) => {
  if (!f) bad.push(`${name}: frame not readable`);
  else if (f.mean < 0.005) bad.push(`${name}: frame read empty (mean ${f.mean})`);
  else if (f.p05 > WHITE.p05 || f.share > WHITE.share) bad.push(`${name}: whiteout, frame p05 ${f.p05} (mean ${f.mean}), ${Math.round(f.share * 100)}% near white`);
};
const shoot = async (views) => {
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    const f = await frameLook();
    whiteCheck(v.name, f);
    log.push(`${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? r2(ci.pos) : '-'}, frame ${f ? `mean ${f.mean} p05 ${f.p05} white ${f.share}` : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${v.name}: no small prop within 2 m`);
    await S.shot(`kujo_view_${v.name}`);
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'kujo_facility') return { ok: false, reason: 'region is not kujo_facility', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  const cams = D.region('cctv') || [];
  summary.cameras = (Array.isArray(cams) ? cams : [cams]).map((c) => ({ id: c.id, state: c.state }));
  if (summary.cameras.length !== 3) bad.push(`expected 3 cameras, got ${summary.cameras.length}`);
  const cover = D.region('kujoCover') || {};
  summary.cover = cover;
  for (const n of ['vent_route', 'a_corridor', 'a_fan_box', 'a_r3', 'a_r3_end', 'tetsu_cage']) if (!cover[n] || cover[n].length !== 0) bad.push(`${n} covered by ${JSON.stringify(cover[n])}`);
  for (const n of ['b_lab_run', 'b_r2b_run']) if (!cover[n] || cover[n].length === 0) bad.push(`${n} covered by no camera`);
  summary.prisoners = D.region('kujoPrisoners', {});
  if (!summary.prisoners || summary.prisoners.prisoners.length !== 4 || !summary.prisoners.tetsu.shown) bad.push(`prisoners ${JSON.stringify(summary.prisoners)}`);
  await shoot([
    { name: 'vent_route', feet: [1.3, 3.3, 4.5], yaw: P / 2, pitch: 0.2, noSmall: true },
    { name: 'trunk_lab', feet: [5.4, 3.3, 4.5], yaw: P / 2 + 0.25, pitch: 0.42, noSmall: true },
    { name: 'collar', feet: [8.6, 3.3, 4.5], yaw: P / 2, pitch: 0.15, noSmall: true },
    { name: 'trunk_corridor', feet: [12.0, 3.3, 4.5], yaw: P / 2 - 0.2, pitch: 0.45, noSmall: true },
    { name: 'branch', feet: [4.6, 3.3, 5.3], yaw: 0, pitch: 0.45, noSmall: true },
    { name: 'shelf', feet: [4.6, 1.95, 5.55], yaw: 0, pitch: 0.3, noSmall: true },
    { name: 'lab_bench', feet: [4.6, 0.92, 6.05], yaw: P / 2, pitch: 0.15 },
    { name: 'lab_floor', feet: [6.2, 0, 7.6], yaw: P + 0.7, pitch: 0.08 },
    { name: 'hood', feet: [2.2, 0, 1.9], yaw: P + 0.35, pitch: 0.06 },
    { name: 'lab_west', feet: [1.4, 0, 3.6], yaw: -P / 2 - 0.4, pitch: 0.08 },
    { name: 'gas_chamber', feet: [9.65, 0, 4.5], yaw: P / 2, pitch: 0.12 },
    { name: 'chamber_mouth', feet: [9.75, 0, 3.51], yaw: P / 2, pitch: 0.1 },
    { name: 'cage_room', feet: [15.6, 0, 4.5], yaw: P / 2, pitch: 0.12 },
    { name: 'prisoners_r2a', feet: [17.9, 0, 3.75], yaw: P - 0.15, pitch: 0.05 },
    { name: 'prisoners_r3', feet: [20.0, 0, 5.15], yaw: 0.2, pitch: 0.08 },
    { name: 'crates', feet: [15.45, 0, 3.4], yaw: P, pitch: 0.12 },
    { name: 'r2a_top', feet: [17.0, 1.2, 2.35], yaw: P / 2, pitch: 0.22 },
    { name: 'cross_aisle', feet: [19.35, 1.2, 2.35], yaw: P / 2, pitch: 0.3 },
    { name: 'hose', feet: [23.9, 1.2, 2.35], yaw: P / 2, pitch: 0.25 },
    { name: 'tray_north', feet: [16.0, 3.3, 5.5], yaw: 0, pitch: 0.3, noSmall: true },
    { name: 'tray_east', feet: [19.0, 3.3, 6.65], yaw: P / 2, pitch: 0.4, noSmall: true },
    { name: 'r3_top', feet: [23.45, 1.2, 6.65], yaw: P / 2, pitch: 0.2 },
    { name: 'tetsu_cage', feet: [23.85, 0, 4.5], yaw: P / 2, pitch: 0.15 },
  ]);
  // Fixed rat height poses: Tetsu in his cage on the table, a prisoner behind the wire, the duct's open inspection door.
  for (const v of [
    { name: 'tetsu_close', feet: [23.2, 0, 4.0], pose: { pos: [23.55, 0.72, 4.15], target: [24.4, 0.66, 4.5] } },
    { name: 'prisoner_close', feet: [17.9, 0, 3.75], pose: { pos: [17.55, 0.28, 3.55], target: [17.4, 0.2, 2.8] } },
    { name: 'stack_door', feet: [2.0, 3.3, 4.5], pose: { pos: [1.75, 3.5, 4.15], target: [0.9, 3.45, 4.5] } },
  ]) {
    D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.4);
    D.setCamera(v.pose);
    D.hud(false);
    await S.waitSim(0.2);
    await S.shot(`kujo_view_${v.name}`);
    D.hud(true);
    D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.2);
  }
  // Eight poses pressed against walls and props (tight spots): the camera keeps over 0.12 m above the feet, clear.
  const poses = [
    { name: 'lab_west_wall', feet: [0.12, 0, 6.0], yaw: -P / 2 },
    { name: 'bench_side', feet: [4.0, 0, 4.33], yaw: 0 },
    { name: 'hood_front', feet: [1.8, 0, 0.92], yaw: P },
    { name: 'corridor_wall', feet: [9.4, 0, 3.08], yaw: P },
    { name: 'rack_front', feet: [18.0, 0, 3.02], yaw: P },
    { name: 'tetsu_table', feet: [23.95, 0, 4.5], yaw: P / 2 },
    { name: 'cage_east_wall', feet: [24.88, 0, 8.0], yaw: P / 2 },
    { name: 'trunk_collar', feet: [8.9, 3.3, 4.5], yaw: P / 2 },
  ];
  summary.camHeights = {};
  for (const v of poses) {
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: 0.1 });
    await S.waitSim(0.8);
    const ci = D.region('cameraInfo');
    const h = ci ? +(ci.pos[1] - v.feet[1]).toFixed(3) : null;
    summary.camHeights[v.name] = h;
    if (h === null || h <= 0.12) bad.push(`${v.name}: camera ${h} m over the feet`);
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    // The rat stays drawn (the near fade never takes it): quoted per pose, each pose shot.
    const op = ci && typeof ci.ratOpacity === 'number' ? +ci.ratOpacity.toFixed(2) : null;
    summary.ratOpacity = { ...(summary.ratOpacity || {}), [v.name]: op };
    if (op === null || op < 0.5) bad.push(`${v.name}: rat opacity ${op}`);
    await S.shot(`kujo_wall_${v.name}`);
  }
  log.push(`camera heights ${JSON.stringify(summary.camHeights)} rat opacity ${JSON.stringify(summary.ratOpacity)}`);
  // Draw cost (TECH.md medium budget): every pass of one frame at five wide views; under 250 draw calls and 600k triangles.
  summary.drawStats = {};
  for (const v of [
    { name: 'lab', feet: [0.6, 0, 9.8], yaw: P - 0.6 },
    { name: 'corridor', feet: [9.4, 0, 4.5], yaw: P / 2 },
    { name: 'cages_aisle', feet: [15.6, 0, 4.5], yaw: P / 2 },
    { name: 'cages_north', feet: [16.0, 0, 8.7], yaw: P / 2 + 0.3 },
    { name: 'trunk', feet: [3.0, 3.3, 4.5], yaw: P / 2 },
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
    summary.drawStats[v.name] = { calls, triangles: tris, passes: ds && ds.passes };
    if (calls >= 250 || tris >= 600000) bad.push(`${v.name}: ${calls} draw calls, ${tris} triangles (budget 250, 600k)`);
  }
  log.push(`drawStats ${JSON.stringify(Object.fromEntries(Object.entries(summary.drawStats).map(([k, v]) => [k, [v.calls, v.triangles]])))}`);
  summary.textures = D.region('gpuTextures');
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
