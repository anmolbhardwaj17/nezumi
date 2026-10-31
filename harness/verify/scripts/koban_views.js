// Koban stills (P5-017). Page-side script (async function body). Rat height views at night in the rain with the real follow
// camera (`cameraPlace`): the alley nook and both vents, inside vent A on the duct, vent B's inside mouth by the radiator, the
// office (desks, posters, the rain windows), under the desk island, the file aisle (the fan chain, the data cable), the lobby
// stairs and the front door, the stair under the ceiling pipe, the hall (two cameras), the hall's end before the evidence wing,
// the interrogation room, the camera room (the monitors, the rack and the feed cable), the exit vent.
// Checks: every regions.json anchor exists, the camera is clear at every view, a small prop lies within 2 m of the rat in the
// floor views, the three cameras are spawned on the feed, the coverage snapshot (`kobanCover`) holds (the hall's middle seen
// by 2+ cameras, the vents by none), and 6 poses pressed against walls and desks keep the camera over 0.12 m off the floor.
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
const shoot = async (views) => {
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    log.push(`${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? r2(ci.pos) : '-'}`);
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
  if (summary.cameras.length !== 3) bad.push(`expected 3 cameras, got ${summary.cameras.length}`);
  const cover = D.region('kobanCover') || {};
  summary.cover = cover;
  if (!(cover.hall_mid && cover.hall_mid.length >= 2)) bad.push(`hall_mid covered by ${JSON.stringify(cover.hall_mid)}`);
  for (const n of ['vent_a', 'vent_a_in', 'vent_b', 'vent_b_in', 'station_vent']) if (!cover[n] || cover[n].length !== 0) bad.push(`${n} covered by ${JSON.stringify(cover[n])}`);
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
  ]);
  // The two vents from the nook floor (fixed rat height poses): vent A high up the conduit, vent B by the radiator's pipe.
  for (const v of [
    { name: 'vent_a_mouth', feet: [-1.0, 0, 6.3], pose: { pos: [-1.35, 0.25, 6.2], target: [-0.15, 2.4, 5.0] } },
    { name: 'vent_b_mouth', feet: [-1.0, 0, 8.6], pose: { pos: [-1.2, 0.18, 8.2], target: [-0.15, 0.05, 9.0] } },
  ]) {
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
  summary.drawStats = {};
  for (const v of [
    { name: 'office', feet: [0.5, 0, 3.6], yaw: P / 2 + 0.5 },
    { name: 'hall', feet: [4.3, 0, 6.4], yaw: P / 2 },
    { name: 'lobby', feet: [9.4, 0, 4.0], yaw: P - 0.3 },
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
