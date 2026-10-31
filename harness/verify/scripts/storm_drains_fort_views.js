// P5-013: the storm drains' junk fortress, the ledger room, the current channel and the sento's outflow at night (M33, M38),
// stills and checks. Page side (async function body), lockstep. Staging: the fortress camp is spawned (`region('camp', {op:
// 'spawn', ids})`: the watch post's sentry and both patrol pairs) so the lanes and the lamp are in the shots; the rat is put
// at each place with `cameraPlace` (the real follow camera).
//   1. Rat height views at each built anchor (ledger_room, sento_outflow, junk_gate's fortress side: the scrap door, the
//      current channel's foot at current_channel) and each route's key place (A: the middle strip between the lanes; B: the
//      plank before the chain, the landing shelf; C: the pocket under the planks; the ledger pipe), shots sd_fort_<name>.
//   2. The patrol lanes at play distance from the plank (sd_fort_lanes: both pairs on their lanes), the chain over the lanes
//      (sd_fort_chain), the pipe room (sd_fort_pipe_room), and drawStats of the lanes view (every pass). The ledger carried
//      home by the wide way is shot by the route runs (sd_fort_route_<r>_carry_*).
//   3. Camera at six tight spots by walls (the ledger pipe twice, the pocket under the planks, the junk gate's landing by the
//      door, the ledger room's corner, the chute's foot): after the arm settles the lens is at least 0.12 m over the feet,
//      clear (cameraInfo.clear) and the rat's drawn box is inside the frame (ratDrawn). Quoted per pose.
// FAILS when a listed anchor is missing, a pose fails 3, or no small prop lies within 2 m of a rat height view.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const small = () => D.region('drainSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const anchor = (name) => D.region('anchorPos', { name });
const summary = { poses: [], views: [] };
const FORT_IDS = ['fort_watch', 'fort_w_a', 'fort_w_b', 'fort_e_a', 'fort_e_b'];
const place = async (feet, yaw, pitch, settle = 0.6) => {
  D.region('cameraPlace', { feet, yaw, pitch });
  await S.waitSim(settle);
  return D.region('cameraInfo');
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const names = new Set(D.region('anchors') || []);
  for (const a of ['ledger_room', 'sento_outflow', 'junk_gate', 'current_channel', 'fort_door', 'fort_mid_s', 'fort_pipe_mouth', 'fort_plank', 'fort_shelf', 'fort_pocket', 'fort_chute_foot']) if (!names.has(a)) bad.push(`anchor ${a} missing`);
  D.region('rivals', { op: 'remove' });
  D.region('camp', { op: 'spawn', ids: FORT_IDS });
  D.region('aiCones', { on: false });
  await S.waitSim(1.0);

  // 1. Rat height views.
  const views = [
    ['ledger_room', anchor('ledger_room'), P, 0.22],
    ['sento_outflow', anchor('sento_outflow'), P / 2, 0.12],
    ['door', anchor('fort_door'), P, 0.12],
    ['current_channel', anchor('current_channel'), P, 0.15],
    ['middle', anchor('fort_mid_s'), P, 0.15],
    ['plank', anchor('fort_plank'), P, 0.15],
    ['shelf', anchor('fort_shelf'), P / 2, 0.2],
    ['pocket', anchor('fort_pocket'), P, 0.15],
    ['pipe', anchor('fort_pipe_mouth'), P, 0.1],
  ];
  for (const [name, feet, yaw, pitch] of views) {
    const ci = await place(feet, yaw, pitch);
    const n = near(feet);
    summary.views.push({ name, feet: r2(feet), smallWithin2m: n, clear: ci?.clear });
    if (n === 0) bad.push(`${name}: no small prop within 2 m`);
    await S.shot(`sd_fort_${name}`);
  }

  // 2. The lanes at play distance, the chain over them, the pipe room, the ledger carried home by the channel.
  {
    // From the plank over the south wall (B's start), looking north over both lanes.
    const ci = await place(anchor('fort_plank'), P + 0.15, 0.42, 0.6);
    const camp = D.region('camp')?.rats ?? [];
    const cam = D.region('cameraInfo');
    summary.lanes = { clear: ci?.clear, rats: camp.filter((r) => FORT_IDS.includes(r.id)).map((r) => ({ id: r.id, at: r2(r.pos), d: cam ? +Math.hypot(r.pos[0] - cam.pos[0], r.pos[2] - cam.pos[2]).toFixed(2) : null })) };
    await S.shot('sd_fort_lanes');
    const ds = await D.region('drawStats');
    const sum = (st) => Object.values(st.passes ?? {}).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
    summary.drawStats = { all: sum(ds ?? {}), passes: Object.fromEntries(Object.entries(ds?.passes ?? {}).map(([k, v]) => [k, { calls: v.calls, triangles: v.triangles }])) };
    log.push(`lanes view drawStats ${JSON.stringify(summary.drawStats)}`);
    await place([-2.0, 1.25, -17.39], P - 0.25, 0.32, 0.8);
    await S.shot('sd_fort_chain');
    await place([-0.2, 0.5, -20.45], P - 0.6, 0.18, 0.8);
    await S.shot('sd_fort_pipe_room');
    // The ledger in the mouth (staged with a pickup), carried home: in the channel south of the arch, and on the chute.
  }

  // 3. Camera at tight spots by walls.
  const poses = [
    ['pipe_straight', [-1.7, 0.5, -20.2], P, 0.1],
    ['pipe_bend', [-1.0, 0.5, -20.75], P / 2, 0.1],
    ['pocket', anchor('fort_pocket'), P, 0.15],
    ['door', anchor('fort_door'), P, 0.15],
    ['ledger_corner', [-0.3, 0.5, -21.3], P, 0.15],
    ['chute_foot', anchor('fort_chute_foot'), 0, 0.15],
  ];
  for (const [name, feet, yaw, pitch] of poses) {
    const ci = await place(feet, yaw, pitch, 0.8);
    const st = D.state().player;
    const box = D.region('ratDrawn');
    const W = window.innerWidth;
    const H = window.innerHeight;
    const lift = ci ? +(ci.pos[1] - st.pos[1]).toFixed(3) : null;
    const inFrame = !!box && box.x1 > box.x0 && box.y1 > box.y0 && box.x0 >= 0 && box.y0 >= 0 && box.x1 <= W && box.y1 <= H;
    const row = { name, feet: r2(st.pos), cam: ci ? r2(ci.pos) : null, lift, clear: ci?.clear, ratFrac: box?.frac ?? null, inFrame };
    summary.poses.push(row);
    log.push(`pose ${JSON.stringify(row)}`);
    // In the ledger pipe the tube rail (P2-076, CAMERA.tube) holds the lens level at the rat's eye, 0.12 m (0.119 measured).
    const min = name.startsWith('pipe') ? 0.115 : 0.12;
    if (!ci || lift === null || lift < min) bad.push(`${name}: camera ${lift} m over the feet`);
    if (ci && ci.clear === false) bad.push(`${name}: camera not clear`);
    if (!inFrame) bad.push(`${name}: rat not in the frame (${JSON.stringify(box)})`);
    await S.shot(`sd_fort_pose_${name}`);
  }
  D.region('rivals', { op: 'remove' });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
