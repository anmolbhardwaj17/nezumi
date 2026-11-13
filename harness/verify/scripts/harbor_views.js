// Harbor stills (P6-021 part 1, P6-024 part 2). Page-side script (async function body). Rat height views with the real follow camera
// (`cameraPlace`) at each built anchor and along the routes: facility_gate, the yard, the west door, warehouse_floor and the empty cage, the
// stair, the bands, the bales, the forklift, the rail, the gap, the riser, warehouse_door; the dock, the crane base, the cable, both ropes, the
// container tops, the deck, the cages, the stern gate, the lip. window.__harborViews: unset (night clear, harbor_view_*), 'storm'
// (harbor_storm_*, the night storm) or 'day' (harbor_day_*, day rain): those two shoot a shorter set and skip the tight and draw checks.
// Checks: every regions.json anchor exists, the camera is clear at every view, no view whites out, a small prop lies within 2 m of the rat
// in the floor views, six poses pressed against walls and props keep the camera over 0.12 m above the feet and the rat drawn, the wide
// views draw under 250 calls and 600k triangles (drawStats). Timing: waits are sim time; shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const summary = {};
const MODE = window.__harborViews || 'clear';
const pre = MODE === 'clear' ? 'harbor_view' : `harbor_${MODE}`;
const small = () => D.region('harborSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['fish_market_road', 'container_maze', 'crane_base', 'warehouse_door', 'warehouse_floor', 'kujo_boat', 'mooring_rope_a', 'mooring_rope_b', 'dock_edge', 'facility_gate'];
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
const whiteCheck = (name, f) => {
  if (!f) bad.push(`${name}: frame not readable`);
  else if (f.mean < 0.005) bad.push(`${name}: frame read empty (mean ${f.mean})`);
  else if (f.p05 > WHITE.p05 || f.share > WHITE.share) bad.push(`${name}: whiteout, frame p05 ${f.p05} (mean ${f.mean}), ${Math.round(f.share * 100)}% near white`);
};
const shoot = async (views) => {
  for (const v of views) {
    // The stills want the rat where it was put: no gust carries it off between the place and the shot.
    D.region('gusts', { seek: 'quiet', debris: false });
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
    await S.shot(`${pre}_${v.name}`);
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'harbor') return { ok: false, reason: 'region is not harbor', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  const core = [
    { name: 'facility_gate', feet: [2.4, 0, 9.5], yaw: P / 2, pitch: 0.12 },
    { name: 'gate_back', feet: [3.4, 0, 9.5], yaw: -P / 2, pitch: 0.1 },
    { name: 'warehouse_floor', feet: [12.4, 0, 9.5], yaw: P / 2, pitch: 0.14 },
    { name: 'warehouse_door', feet: [24.8, 0, 16.6], yaw: 0, pitch: 0.12 },
    { name: 'dock_door', feet: [24.8, 0, 18.9], yaw: 0.6, pitch: 0.12 },
    { name: 'crane_base', feet: [31.85, 0.42, 24.1], yaw: P / 2, pitch: 0.15 },
    { name: 'bollard_a', feet: [40.2, 0.4, 25.95], yaw: 0.66, pitch: 0.2 },
    { name: 'deck', feet: [44.1, 1.48, 29.4], yaw: 0, pitch: 0.14 },
    { name: 'dock_edge', feet: [45.2, 0, 26.55], yaw: P, pitch: 0.12 },
  ];
  const all = [
    ...core,
    { name: 'west_door', feet: [5.0, 0, 9.5], yaw: P / 2, pitch: 0.1 },
    { name: 'floor_east', feet: [13.0, 0, 11.4], yaw: 0.95, pitch: 0.1 },
    { name: 'stair_foot', feet: [14.62, 0, 6.5], yaw: P / 2, pitch: 0.16 },
    { name: 'stair_3', feet: [17.5, 1.2, 6.5], yaw: P / 2, pitch: 0.22, noSmall: true },
    { name: 'load_w', feet: [20.8, 2.0, 6.5], yaw: P / 2, pitch: 0.25 },
    { name: 'band_east', feet: [23.2, 2.0, 6.5], yaw: P / 2, pitch: 0.3, noSmall: true },
    { name: 'load_e', feet: [26.0, 2.0, 6.5], yaw: 0, pitch: 0.25 },
    { name: 'band_north', feet: [26.0, 2.0, 9.0], yaw: 0, pitch: 0.3, noSmall: true },
    { name: 'bales', feet: [26.0, 2.0, 11.9], yaw: 0, pitch: 0.42 },
    { name: 'forks', feet: [13.1, 0, 15.75], yaw: 0, pitch: 0.2 },
    { name: 'fork_pallet', feet: [13.1, 0.293, 16.6], yaw: -P / 2, pitch: 0.25 },
    { name: 'rail_w', feet: [12.78, 3.1, 16.6], yaw: P / 2, pitch: 0.25, noSmall: true },
    { name: 'rail_gap', feet: [17.05, 3.1, 16.6], yaw: P / 2, pitch: 0.3, noSmall: true },
    { name: 'rail_end', feet: [22.41, 3.1, 16.6], yaw: P / 2, pitch: 0.4, noSmall: true },
    { name: 'riser_foot', feet: [22.6, 0, 16.2], yaw: P / 2, pitch: 0.12 },
    { name: 'apron', feet: [24.8, 0, 19.4], yaw: 0, pitch: 0.12 },
    // P6-024: route D, the lee and the crane.
    { name: 'dock_lee', feet: [26.3, 0, 21.8], yaw: 0.4, pitch: 0.12 },
    { name: 'dock_row_north', feet: [30.5, 0, 22.5], yaw: P / 2, pitch: 0.12 },
    { name: 'crane_roof', feet: [35.2, 1.9, 24.1], yaw: 1.2, pitch: 0.3 },
    { name: 'cable', feet: [37.96, 1.15, 25.245], yaw: 1.2, pitch: 0.3, noSmall: true },
    { name: 'rope_a', feet: [41.03, 1.15, 27.16], yaw: 0.66, pitch: 0.28, noSmall: true },
    // Route C, the tops.
    { name: 'rod', feet: [28.4, 0, 19.3], yaw: 0, pitch: 0.2 },
    { name: 'tops', feet: [33.0, 2.6, 20.8], yaw: P / 2, pitch: 0.25 },
    { name: 'tops_gap', feet: [38.95, 2.6, 20.8], yaw: P / 2, pitch: 0.3 },
    { name: 'tops_end', feet: [47.8, 2.6, 21.9], yaw: 0, pitch: 0.4 },
    { name: 'stack', feet: [47.8, 0.867, 23.5], yaw: 0, pitch: 0.2 },
    { name: 'bollard_b', feet: [47.8, 0.4, 25.95], yaw: -0.66, pitch: 0.2 },
    { name: 'rope_b', feet: [46.97, 1.15, 27.16], yaw: -0.66, pitch: 0.28, noSmall: true },
    // The boat and the lip.
    { name: 'cages', feet: [44.35, 1.48, 32.4], yaw: 0, pitch: 0.14 },
    { name: 'stern_gate', feet: [45.2, 1.48, 28.6], yaw: P, pitch: 0.2 },
    { name: 'gangway', feet: [43.3, 0, 25.0], yaw: 0, pitch: 0.18 },
    { name: 'lip', feet: [38.0, 0, 26.7], yaw: 0.5, pitch: 0.12 },
  ];
  await shoot(MODE === 'clear' ? all : core);
  if (MODE === 'clear') {
    for (const v of [
      { name: 'cage_close', feet: [12.6, 0, 9.0], pose: { pos: [13.0, 0.82, 8.9], target: [13.9, 0.72, 9.5] } },
      { name: 'cage_door', feet: [12.6, 0, 9.0], pose: { pos: [14.85, 0.74, 9.05], target: [14.1, 0.68, 9.5] } },
      { name: 'culvert_mouth', feet: [2.4, 0, 9.5], pose: { pos: [1.8, 0.36, 9.5], target: [0.4, 0.2, 9.5] } },
    ]) {
      D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
      await S.waitSim(0.4);
      D.setCamera(v.pose);
      D.hud(false);
      await S.waitSim(0.2);
      await S.shot(`${pre}_${v.name}`);
      D.hud(true);
      D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
      await S.waitSim(0.2);
    }
    // Six poses pressed against walls and props (tight spots): the camera keeps over 0.12 m above the feet, clear, the rat drawn.
    const poses = [
      { name: 'west_wall', feet: [6.1, 0, 12.5], yaw: -P / 2 },
      { name: 'east_wall', feet: [29.88, 0, 12.0], yaw: P / 2 },
      { name: 'north_wall', feet: [20.0, 0, 17.72], yaw: 0 },
      { name: 'stair_side', feet: [17.5, 0, 5.82], yaw: 0 },
      { name: 'forklift_side', feet: [11.2, 0, 15.87], yaw: 0 },
      { name: 'fence', feet: [1.3, 0, 12.4], yaw: -P / 2 },
      // P6-024: the docks' tight spots.
      { name: 'row_wall', feet: [33.0, 0, 22.1], yaw: P / 2 },
      { name: 'ballast_wall', feet: [38.5, 0, 23.96], yaw: P / 2 },
      { name: 'crane_house', feet: [34.0, 0.42, 25.1], yaw: P / 2 },
      { name: 'bulwark', feet: [41.92, 1.48, 31.0], yaw: 0 },
      { name: 'cabin', feet: [43.0, 1.48, 33.92], yaw: P / 2 },
      { name: 'cage_stack', feet: [44.6, 1.48, 31.2], yaw: 0 },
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
      await S.shot(`harbor_wall_${v.name}`);
    }
    log.push(`camera heights ${JSON.stringify(summary.camHeights)} rat opacity ${JSON.stringify(summary.ratOpacity)}`);
    summary.drawStats = {};
    for (const v of [
      { name: 'floor', feet: [12.4, 0, 9.5], yaw: 0.9 },
      { name: 'floor_south', feet: [28.0, 0, 16.0], yaw: P + 0.9 },
      { name: 'yard', feet: [5.0, 0, 9.5], yaw: -P / 2 },
      { name: 'door', feet: [24.8, 0, 16.6], yaw: 0 },
      { name: 'rail', feet: [14.0, 3.1, 16.6], yaw: P / 2 },
      { name: 'dock_east', feet: [24.8, 0, 19.4], yaw: 1.2 },
      { name: 'dock_west', feet: [50.0, 0, 24.0], yaw: -1.4 },
      { name: 'dock_boat', feet: [40.0, 0, 26.2], yaw: 0.6 },
      { name: 'tops_look', feet: [33.0, 2.6, 20.8], yaw: 0.9 },
      { name: 'deck_back', feet: [44.1, 1.48, 33.0], yaw: P },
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
      if (calls >= 250 || tris >= 600000) bad.push(`${v.name}: ${calls} draw calls, ${tris} triangles (budget 250, 600k)`);
    }
    log.push(`drawStats ${JSON.stringify(summary.drawStats)}`);
    summary.textures = D.region('gpuTextures');
    log.push(`textures ${JSON.stringify(summary.textures).slice(0, 300)}`);
  }
  // P7-220: GPU memory (textures plus renderbuffers, as verify's perf gate counts it) is in every report and fails above 256 MB.
  const mem = D.region('memory') || {};
  const gpuMB = Math.round(((mem.textureMB || 0) + (mem.renderbufferMB || 0)) * 10) / 10;
  summary.gpuMB = gpuMB;
  log.push(`GPU memory ${gpuMB} MB (textures ${mem.textureMB}, renderbuffers ${mem.renderbufferMB}), limit 256`);
  if (!(mem.textureMB >= 0)) bad.push('GPU memory probe is off (textureMB < 0)');
  else if (gpuMB > 256) bad.push(`GPU memory ${gpuMB} MB is over the 256 MB budget`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
