// Koban stills (P5-017). Page-side script (async function body). Rat height views at night in the rain with the real follow
// camera (`cameraPlace`): the alley nook and both vents, inside vent A on the duct, vent B's inside mouth by the radiator, the
// office (desks, posters, the rain windows), under the desk island, the file aisle (the fan chain, the data cable), the lobby
// stairs and the front door, the stair under the ceiling pipe, the hall (two cameras), the hall's end before the evidence wing,
// the interrogation room, the camera room (the monitors, the rack and the feed cable), the exit vent.
// Checks: every regions.json anchor exists, the camera is clear at every view, a small prop lies within 2 m of the rat in the
// floor views, the three cameras are spawned on the feed, the coverage snapshot (`kobanCover`) holds (the hall's middle seen
// by 2+ cameras, the vents by none), and 6 poses pressed against walls and desks keep the camera over 0.12 m off the floor.
// P5-018 part 2 adds: vent B's way out from inside, Mori's desk and its open drawer (the keypad cover tag), the pinboard with
// M26's page, the evidence corridor, the keypad (the code staged: digits lit), inside the evidence room's door, the capsule
// locker and its tubes (a fixed pose), the north shelf's and the west lockers' tops; four cameras; six more wall poses; two
// more draw cost views (the evidence room, the corridor).
// P5-019: the staff (three officers on foot and Mori) are spawned and held at home while the views are shot (the schedule
// waits: `kobanStaff {hold}`); three more views from rat height: the desk sitter at his desk, the hall pair at the front counter,
// Mori at his desk. The draw cost views come after the hall pair's first round is staged (the plan clock set to it), so the
// hall view has an officer walking in it.
// Timing: waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const summary = {};
const small = () => D.region('kobanSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['koban_door', 'officer_desk', 'evidence_drawer', 'station_vent', 'office_floor', 'mori_desk', 'evidence_room', 'keypad', 'lockers', 'camera_room', 'exit_vent'];
const r2 = (a) => a.map((n) => +n.toFixed(2));
// Whiteout guard (P5-017 attempt 2): the frame just rendered, read in the same task as the render (the drawing buffer is
// still there), scaled to 160 x 90. Luma is Rec. 709 of the sRGB values (0..1). A whiteout is a veil over the whole frame:
// even its darkest 5% is light (p05). Calibrated on the koban shots (2026-10-31): attempt 1's vent A film p05 0.77; the
// palest honest views (the stair under the ceiling, the file aisle) p05 0.45, the route's stairs 0.61. A view FAILS at
// p05 over WHITE.p05 or more than WHITE.share of pixels near white (every channel 230+). The mean is logged.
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
  else if (f.p05 > WHITE.p05 || f.share > WHITE.share) bad.push(`${name}: whiteout, frame p05 ${f.p05} (mean ${f.mean}), ${Math.round(f.share * 100)}% near white (limits p05 ${WHITE.p05}, ${WHITE.share * 100}%)`);
};
const shoot = async (views) => {
  for (const v of views) {
    if (v.stage) v.stage();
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
    await S.shot(`koban_view_${v.name}`);
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'koban') return { ok: false, reason: 'region is not koban', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  const cams = D.region('cctv') || [];
  summary.cameras = (Array.isArray(cams) ? cams : [cams]).map((c) => ({ id: c.id, state: c.state }));
  if (summary.cameras.length !== 4) bad.push(`expected 4 cameras (P5-018: the evidence room's), got ${summary.cameras.length}`);
  const cover = D.region('kobanCover') || {};
  summary.cover = cover;
  if (!(cover.hall_mid && cover.hall_mid.length >= 2)) bad.push(`hall_mid covered by ${JSON.stringify(cover.hall_mid)}`);
  for (const n of ['vent_a', 'vent_a_in', 'vent_b', 'vent_b_in', 'station_vent']) if (!cover[n] || cover[n].length !== 0) bad.push(`${n} covered by ${JSON.stringify(cover[n])}`);
  // P5-019: the staff at home, held there while the views are shot.
  const STAFF = ['off_desk', 'off_hall_a', 'off_hall_b', 'off_door', 'mori'];
  D.region('kobanStaff', { hold: true });
  const staffNow = () => (D.region('aiState') || []).filter((g) => STAFF.includes(g.id)).map((g) => `${g.id} ${g.state} ${r2(g.pos)}${g.seated ? ' seated' : ''}`);
  summary.staff = staffNow();
  if (summary.staff.length !== 5) bad.push(`expected 5 staff (3 officers on foot and Mori, 2 at the counter), got ${JSON.stringify(summary.staff)}`);
  await shoot([
    { name: 'staff_desk', feet: [4.6, 0, 0.55], yaw: -1.26, pitch: -0.15 },
    { name: 'staff_pair', feet: [10.2, 0, 4.4], yaw: -2.77, pitch: -0.2 },
    { name: 'staff_mori', feet: [6.25, 0, 0.62], yaw: 1.74, pitch: -0.15 },
  ]);
  summary.staffAtViews = staffNow();
  log.push(`staff at the views: ${summary.staffAtViews.join('; ')}`);
  for (const id of ['off_desk', 'mori']) if (!summary.staffAtViews.some((x) => x.startsWith(id) && x.endsWith('seated'))) bad.push(`${id} not seated at his desk for the views`);
  await shoot([
    { name: 'nook', feet: [-0.75, 0, 7.6], yaw: P - 0.35, pitch: 0.2 },
    { name: 'vent_a', feet: [-0.75, 0, 6.2], yaw: P - 0.5, pitch: -0.25 },
    { name: 'vent_a_in', feet: [0.45, 2.55, 5.0], yaw: P / 2, pitch: 0.2, noSmall: true },
    { name: 'vent_b_in', feet: [0.42, 0, 8.75], yaw: -0.4, pitch: 0.1 },
    { name: 'office', feet: [3.2, 0, 3.4], yaw: P - 0.4, pitch: 0.1 },
    { name: 'windows', feet: [1.8, 0, 0.62], yaw: P, pitch: -0.3 },
    { name: 'posters', feet: [1.1, 0, 3.6], yaw: -P / 2 - 0.3, pitch: -0.25 },
    { name: 'under_desks', feet: [2.1, 0, 1.88], yaw: P / 2, pitch: 0.06 },
    { name: 'file_aisle', feet: [5.7, 0, 4.48], yaw: P / 2, pitch: -0.05 },
    { name: 'lobby', feet: [9.6, 0, 4.7], yaw: P - 0.25, pitch: 0.05 },
    { name: 'stair_pipe', feet: [11.1, 2.0, 1.75], yaw: 0, pitch: 0.2, noSmall: true },
    { name: 'hall', feet: [4.6, 0, 6.4], yaw: P / 2, pitch: 0.08 },
    { name: 'hall_end', feet: [10.85, 0, 6.85], yaw: 0.6, pitch: 0.05 },
    { name: 'interrogation', feet: [2.6, 0, 7.4], yaw: -0.5, pitch: 0.08 },
    { name: 'camera_room', feet: [5.0, 0, 9.4], yaw: 0.5, pitch: 0.05 },
    { name: 'rack', feet: [5.6, 0, 8.83], yaw: P / 2, pitch: 0.15 },
    { name: 'exit_vent', feet: [-0.85, 0, 9.9], yaw: 0, pitch: 0.12 },
    // P5-018 part 2: vent B's way out from inside, Mori's desk, the evidence corridor, the keypad (the save's code staged: the
    // digits lit), inside the evidence room's door, the capsule locker (its tubes behind the door grille), the north shelf's
    // top and the west lockers' top (route C).
    { name: 'vent_b_out', feet: [0.6, 0, 8.7], yaw: -P / 2 - 0.3, pitch: 0.05 },
    { name: 'mori_desk', feet: [7.59, 0, 0.62], yaw: 0, pitch: 0.12 },
    { name: 'ev_corridor', feet: [11.0, 0, 7.75], yaw: 0, pitch: 0.1 },
    // On the pad's frame at its foot (no plate under the feet): the camera looks along it to the door, the digits ahead.
    { name: 'pad', feet: [10.58, 0.014, 10.1], yaw: -P / 2, pitch: 0.2, stage: () => D.region('heist', { op: 'code', code: '4821' }) },
    { name: 'evidence_room', feet: [8.9, 0, 10.38], yaw: P + 0.1, pitch: 0.1 },
    { name: 'locker', feet: [8.7, 0, 8.32], yaw: P, pitch: 0.0 },
    { name: 'shelf_top', feet: [8.6, 2.0, 10.8], yaw: -P / 2, pitch: 0.2, noSmall: true },
    { name: 'lockers_top', feet: [6.98, 1.8, 8.6], yaw: P, pitch: 0.25, noSmall: true },
  ]);
  // Mori's drawer open (the keypad cover tag standing in its tray, the notebook), from rat height in front of it.
  D.region('heist', { op: 'open', drawer: 'mori' });
  await shoot([{ name: 'mori_drawer', feet: [7.59, 0, 0.42], yaw: 0, pitch: 0.2 }]);
  D.region('heist', { op: 'reset' });
  // Vent A's way in, walked: the rat on the hole's sill and along the duct's first metre, the follow camera trailing it
  // through the wall (attempt 1 whited out the frame here). No shots: the frame read only.
  summary.ventAWalk = {};
  for (const x of [-0.12, -0.05, 0.1, 0.3, 0.6, 1.0]) {
    D.region('cameraPlace', { feet: [x, 2.55, 5.0], yaw: P / 2, pitch: 0.2 });
    await S.waitSim(0.5);
    const f = await frameLook();
    summary.ventAWalk[x] = f;
    whiteCheck(`vent A walk x ${x}`, f);
  }
  log.push(`vent A walk frames ${JSON.stringify(summary.ventAWalk)}`);
  // The two vents from the nook floor (fixed rat height poses): vent A high up the conduit, vent B by the radiator's pipe.
  for (const v of [
    { name: 'vent_a_mouth', feet: [-1.0, 0, 6.3], pose: { pos: [-1.35, 0.25, 6.2], target: [-0.15, 2.4, 5.0] } },
    { name: 'vent_b_mouth', feet: [-1.0, 0, 8.6], pose: { pos: [-1.2, 0.18, 8.2], target: [-0.15, 0.05, 9.0] } },
    // P5-018: the pinboard by Mori's desk (M26's 'S' page with the save's code, pinned among the notes), from the floor.
    { name: 'pinboard', feet: [7.6, 0, 2.2], pose: { pos: [7.62, 1.25, 1.0], target: [8.2, 1.33, 0.98] }, stage: () => D.region('heist', { op: 'code', code: '4821' }) },
    // P5-018: the capsule tubes standing in their rack behind the locker's door grille, from the floor in front of it.
    { name: 'capsule_tubes', feet: [8.7, 0, 8.9], pose: { pos: [8.72, 0.12, 8.42], target: [8.7, 0.08, 7.9] } },
  ]) {
    if (v.stage) v.stage();
    D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.4);
    D.setCamera(v.pose);
    D.hud(false);
    await S.waitSim(0.2);
    await S.shot(`koban_view_${v.name}`);
    D.hud(true);
    D.region('cameraPlace', { feet: v.feet, yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.2);
  }
  // Six poses pressed against walls and desks: the camera keeps over 0.12 m off the floor.
  const poses = [
    { name: 'office_west_wall', feet: [0.12, 0, 2.4], yaw: -P / 2 },
    { name: 'desk_leg', feet: [2.22, 0, 1.6], yaw: -P / 2 },
    { name: 'file_cabinet', feet: [6.2, 0, 4.08], yaw: P },
    { name: 'hall_north_wall', feet: [8.0, 0, 7.1], yaw: 0 },
    { name: 'radiator', feet: [0.24, 0, 9.2], yaw: -P / 2 },
    { name: 'rack_side', feet: [5.92, 0, 8.7], yaw: P / 2 },
    // P5-018: six more in the evidence wing and at Mori's desk.
    { name: 'ev_corridor_wall', feet: [11.5, 0, 9.0], yaw: P / 2 },
    { name: 'ev_keypad_wall', feet: [9.45, 0, 9.3], yaw: -P / 2 },
    { name: 'ev_lockers', feet: [8.0, 0, 8.12], yaw: P },
    { name: 'ev_shelf', feet: [8.2, 0, 10.48], yaw: 0 },
    { name: 'mori_desk_front', feet: [7.59, 0, 0.75], yaw: 0 },
    { name: 'pinboard_wall', feet: [8.12, 0, 0.4], yaw: P / 2 },
  ];
  summary.camHeights = {};
  for (const v of poses) {
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: 0.1 });
    await S.waitSim(0.8);
    const ci = D.region('cameraInfo');
    const h = ci ? +(ci.pos[1] - v.feet[1]).toFixed(3) : null;
    summary.camHeights[v.name] = h;
    if (h === null || h <= 0.12) bad.push(`${v.name}: camera ${h} m over the floor`);
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
  }
  log.push(`camera heights ${JSON.stringify(summary.camHeights)}`);
  // Draw cost (P5-017 perf): every pass of one frame at three wide rat height views (the office, the hall, the lobby); budget
  // (TECH.md medium): under 250 draw calls and 600k triangles.
  // P5-019: the hall pair's first round staged (the plan clock set to it): an officer walks into the hall for the draw cost views.
  D.region('kobanStaff', { hold: false, clock: 94.9 });
  await S.waitSim(7);
  summary.staffAtDraw = staffNow();
  log.push(`staff at the draw cost views: ${summary.staffAtDraw.join('; ')}`);
  summary.drawStats = {};
  for (const v of [
    { name: 'office', feet: [0.5, 0, 3.6], yaw: P / 2 + 0.5 },
    { name: 'hall', feet: [4.3, 0, 6.4], yaw: P / 2 },
    { name: 'lobby', feet: [9.4, 0, 4.0], yaw: P - 0.3 },
    { name: 'evidence_room', feet: [8.9, 0, 10.38], yaw: P + 0.3 },
    { name: 'ev_corridor', feet: [11.0, 0, 7.6], yaw: 0 },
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
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
