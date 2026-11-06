// Kurosawa roof stills (P6-027). Page-side script (async function body), lockstep, night storm. Rat height views with the real follow camera
// (`cameraPlace`) at each built anchor and along both routes, then the tight spots, then the camera in a live gust on the roof edge and the
// sign catwalk, then the draw stats.
// Checks: every regions.json anchor exists; the camera is clear at every view; no view whites out; a small prop lies within 2 m of the rat in the
// floor views; eight poses pressed against walls and props keep the camera over 0.12 m above the feet, clear, the rat drawn and opaque; six poses
// on the edge and the catwalk stay that way through a whole gust (sampled every 0.1 s, a sneaking rat, the wind blowing him at the sign or the
// gap); the arena's open lines are open; the wide views draw under 250 calls and 600k triangles (drawStats). Shots kurosawa_view_*, kurosawa_wall_*,
// kurosawa_gust_*. Timing: waits are sim time; shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const summary = {};
const pre = 'kurosawa_view';
const small = () => D.region('kurosawaSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['genkan', 'office_tatami', 'kamidana', 'koi_pond', 'stairwell', 'roof_door', 'roof_sign', 'roof_tank', 'roof_edge', 'roof_antenna'];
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
const shoot = async (views) => {
  for (const v of views) {
    D.region('gusts', { seek: 'quiet' });
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    const f = await frameLook();
    if (!f) bad.push(`${v.name}: frame not readable`);
    else if (f.mean < 0.005) bad.push(`${v.name}: frame read empty (mean ${f.mean})`);
    else if (f.p05 > WHITE.p05 || f.share > WHITE.share) bad.push(`${v.name}: whiteout (mean ${f.mean}, p05 ${f.p05}, white ${f.share})`);
    log.push(`${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? r2(ci.pos) : '-'}, frame ${f ? `mean ${f.mean} p05 ${f.p05} white ${f.share}` : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${v.name}: no small prop within 2 m`);
    await S.shot(`${pre}_${v.name}`);
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'kurosawa_hq') return { ok: false, reason: 'region is not kurosawa_hq', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  // The stills hold the lightning off: a flash is its own look, not the roof's.
  D.region('storm', { pin: 0 });
  const info = D.region('kurosawaInfo');
  summary.lines = info.lines;
  for (const l of info.lines) if (!l.open) bad.push(`arena line ${l.a} to ${l.b} is blocked`);
  await shoot([
    // The built anchors.
    { name: 'roof_door', feet: [4.7, 0, 7.05], yaw: P / 2, pitch: 0.14 },
    { name: 'roof_tank', feet: [13.7, 0, 4.0], yaw: P, pitch: 0.2 },
    { name: 'roof_sign', feet: [16.38, 0.9, 7.1], yaw: P / 2, pitch: 0.2 },
    { name: 'roof_edge', feet: [18.9, 0, 2.2], yaw: P / 2, pitch: 0.12 },
    { name: 'roof_antenna', feet: [15.2, 0, 13.98], yaw: P / 2, pitch: 0.2 },
    // Route A.
    { name: 'a_south', feet: [7.3, 0, 5.5], yaw: 1.75, pitch: 0.12 },
    { name: 'a_ladder', feet: [13.7, 0.7, 3.9], yaw: P, pitch: 0.3, noSmall: true },
    { name: 'a_gallery', feet: [13.7, 1.3, 3.54], yaw: P / 2, pitch: 0.2 },
    { name: 'a_pipe', feet: [15.92, 1.3, 3.46], yaw: 0.25, pitch: 0.28 },
    { name: 'a_catwalk', feet: [16.3, 0.9, 4.92], yaw: 0, pitch: 0.2 },
    // Route B.
    { name: 'b_north', feet: [7.3, 0, 9.1], yaw: 1.4, pitch: 0.12 },
    { name: 'b_foot', feet: [14.6, 0, 9.6], yaw: P / 2, pitch: 0.14 },
    { name: 'b_block', feet: [15.05, 0.34, 9.6], yaw: 0.14, pitch: 0.25 },
    { name: 'b_collar', feet: [15.62, 1.8, 13.7], yaw: P / 2, pitch: 0.25 },
    { name: 'b_catwalk', feet: [16.4, 0.9, 13.85], yaw: P, pitch: 0.2 },
    // The arena.
    { name: 'mid', feet: [11.4, 0, 8.9], yaw: P / 2, pitch: 0.14 },
    { name: 'mid_south', feet: [11.4, 0, 8.9], yaw: 2.6, pitch: 0.14 },
    { name: 'tetsu_corner', feet: [12.3, 0, 14.95], yaw: P, pitch: 0.14 },
    { name: 'back_to_door', feet: [13.0, 0, 8.0], yaw: -P / 2, pitch: 0.12 },
    { name: 'alley', feet: [18.6, 0, 8.0], yaw: 0, pitch: 0.14, noSmall: true },
    { name: 'frame_low', feet: [20.5, -1.3, 2.2], yaw: -P / 2, pitch: 0.3, noSmall: true },
    { name: 'pocket', feet: [17.6, 0, 2.2], yaw: -P / 2, pitch: 0.14 },
  ]);
  // Fixed poses: the sign whole, as M49's opening holds it.
  for (const [name, pose] of Object.entries({
    sign: { pos: [8.0, 1.4, 9.4], target: [17.0, 3.3, 9.4] },
    overview: { pos: [1.6, 3.6, 1.4], target: [14.0, 1.6, 9.0] },
  })) {
    D.setCamera(pose);
    D.hud(false);
    await S.waitSim(0.2);
    await S.shot(`${pre}_${name}`);
    D.hud(true);
  }
  // Pressed against walls and props: the camera over 0.12 m, clear, the rat drawn.
  const poses = [
    { name: 'door_leaf', feet: [4.5, 0, 7.5], yaw: 0.2 },
    { name: 'landing', feet: [3.4, 0, 7.4], yaw: P / 2 },
    { name: 'stair_wall', feet: [4.08, 0, 8.8], yaw: P / 2 },
    { name: 'plant_wall', feet: [11.09, 0, 14.8], yaw: P / 2 },
    { name: 'tetsu_parapet', feet: [12.4, 0, 15.7], yaw: P },
    { name: 'tank_leg', feet: [13.45, 0, 3.1], yaw: P / 2 },
    { name: 'under_catwalk', feet: [16.4, 0, 8.0], yaw: 0 },
    { name: 'under_gallery', feet: [14.6, 0, 2.2], yaw: P / 2 },
    { name: 'sign_col', feet: [18.05, 0, 9.4], yaw: -P / 2 },
    { name: 'mast', feet: [15.4, 0, 14.5], yaw: P / 2 },
  ];
  summary.camHeights = {};
  summary.ratOpacity = {};
  for (const v of poses) {
    D.region('gusts', { seek: 'quiet' });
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
    await S.shot(`kurosawa_wall_${v.name}`);
  }
  log.push(`camera heights ${JSON.stringify(summary.camHeights)} rat opacity ${JSON.stringify(summary.ratOpacity)}`);
  // The edge and the catwalk through a live gust: a braced rat, every way the camera can end up. The rat must stay in the frame for the whole gust.
  const gustPoses = [
    { name: 'edge_out', feet: [19.4, 0, 2.2], yaw: P / 2 },
    { name: 'edge_back', feet: [19.5, 0, 2.2], yaw: -P / 2 },
    { name: 'edge_along', feet: [19.5, 0, 3.4], yaw: P },
    { name: 'catwalk_sign', feet: [16.6, 0.9, 7.1], yaw: P / 2 },
    { name: 'catwalk_back', feet: [16.75, 0.9, 7.1], yaw: -P / 2 },
    { name: 'catwalk_along', feet: [16.4, 0.9, 11.0], yaw: P },
    { name: 'catwalk_rail', feet: [16.05, 0.9, 11.6], yaw: -P / 2 },
    { name: 'collar', feet: [15.7, 1.8, 13.65], yaw: -P / 2 },
    { name: 'wire', feet: null, yaw: 0 },
  ];
  summary.gust = {};
  D.input('sneak', true);
  for (const v of gustPoses) {
    if (!v.feet) continue;
    D.region('gusts', { seek: 'warning', offset: -0.1 });
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: 0.15 });
    await S.waitSim(0.3);
    let minLift = Infinity;
    let clear = true;
    let inFrame = true;
    let minOp = 1;
    let maxMove = 0;
    let n = 0;
    let shot = false;
    const W = window.innerWidth;
    const H = window.innerHeight;
    for (let i = 0; i < 32; i++) {
      await S.waitSim(0.1);
      const ci = D.region('cameraInfo');
      const st = D.state().player;
      const box = D.region('ratDrawn');
      minLift = Math.min(minLift, ci ? ci.pos[1] - st.pos[1] : -1);
      if (!ci || ci.clear === false) clear = false;
      if (ci && typeof ci.ratOpacity === 'number') minOp = Math.min(minOp, ci.ratOpacity);
      if (!(!!box && box.x1 > box.x0 && box.y1 > box.y0 && box.x0 >= 0 && box.y0 >= 0 && box.x1 <= W && box.y1 <= H)) inFrame = false;
      maxMove = Math.max(maxMove, Math.hypot(st.pos[0] - v.feet[0], st.pos[2] - v.feet[2]));
      n++;
      const g = D.region('gusts');
      if (!shot && g && g.zones && g.zones[0] && g.zones[0].phase === 'gust') {
        shot = true;
        await S.shot(`kurosawa_gust_${v.name}`);
      }
    }
    const g = D.region('gusts');
    const row = { minLift: +minLift.toFixed(3), clear, inFrame, minOp: +minOp.toFixed(2), moved: +maxMove.toFixed(2), samples: n, gustSeen: shot };
    summary.gust[v.name] = row;
    log.push(`gust ${v.name}: ${JSON.stringify(row)} zone ${JSON.stringify(g?.zones?.[0]?.phase)}`);
    if (!shot) bad.push(`${v.name}: no gust during the hold`);
    if (minLift < 0.12) bad.push(`${v.name}: camera ${minLift.toFixed(3)} m over the feet in the gust`);
    if (!clear) bad.push(`${v.name}: camera not clear in the gust`);
    if (!inFrame) bad.push(`${v.name}: rat out of the frame in the gust`);
    if (minOp < 0.5) bad.push(`${v.name}: rat opacity ${minOp} in the gust`);
  }
  D.input('sneak', false);
  summary.drawStats = {};
  for (const v of [
    { name: 'door', feet: [4.7, 0, 7.05], yaw: P / 2 },
    { name: 'mid', feet: [11.4, 0, 8.9], yaw: P / 2 },
    { name: 'catwalk', feet: [16.4, 0.9, 6.0], yaw: -2.2 },
    { name: 'collar', feet: [15.7, 1.8, 13.7], yaw: -2.4 },
    { name: 'edge', feet: [18.9, 0, 2.2], yaw: -1.0 },
    { name: 'corner', feet: [12.3, 0, 14.95], yaw: 2.6 },
  ]) {
    D.region('gusts', { seek: 'quiet' });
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
    if (calls >= 250 || tris >= 600000) bad.push(`${v.name}: ${calls} draw calls, ${tris} triangles (budget 250, 600k)`);
  }
  log.push(`drawStats ${JSON.stringify(summary.drawStats)}`);
  summary.textures = D.region('gpuTextures');
  log.push(`textures ${JSON.stringify(summary.textures).slice(0, 300)}`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: `threw: ${e && e.message}`, log: [...log, ...bad], summary };
}
