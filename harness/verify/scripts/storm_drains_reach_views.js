// P5-007: the storm drains' first reach at night (M31), stills and checks. Page side (async function body), lockstep. Staging:
// the camp is spawned (`region('camp', {op: 'spawn'})`) so the towers' sentries and lamps are in the shots; the rat is put at
// each place with `cameraPlace` (the real follow camera).
//   1. Rat height views at each built anchor (current_channel, sentry_tower, junk_gate) and each route's key place (the ferry's
//      quay, the shelf before tower_a's pool, the high pipe's junction box, the stash), shots sd_reach_<name>.
//   2. The towers at play distance: from the bank 2.4 m south of tower_a with its lamp lit (sd_reach_tower_play), and from the
//      south quay down the reach (sd_reach_long): the camera's distance to sentry_a is quoted.
//   3. Camera at tight spots by walls (the shelf twice, the east ledge, the tunnel by the gate, the alcove, the junction box):
//      after the arm settles, the lens is at least 0.12 m over the rat's feet, clear (cameraInfo.clear) and the rat's drawn box
//      is inside the frame (ratDrawn). Quoted per pose.
//   4. drawStats of the long view (every pass) and the textures resident, quoted.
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
const place = async (feet, yaw, pitch, settle = 0.6) => {
  D.region('cameraPlace', { feet, yaw, pitch });
  await S.waitSim(settle);
  return D.region('cameraInfo');
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const names = new Set(D.region('anchors') || []);
  for (const a of ['entrance_grate', 'current_channel', 'junk_gate', 'sentry_tower', 'stash', 'reach_quay', 'shelf_foot', 'downpipe_foot', 'ledger_room']) if (!names.has(a)) bad.push(`anchor ${a} missing`);
  D.region('rivals', { op: 'remove' });
  D.region('camp', { op: 'spawn', ids: ['sentry_a', 'sentry_b', 'patrol_a', 'patrol_b'] });
  // The AI cones off (debug view), as every route script.
  D.region('aiCones', { on: false });
  await S.waitSim(1.0);

  // 1. Rat height views.
  const views = [
    ['current_channel', anchor('current_channel'), 0, 0.12],
    ['sentry_tower', anchor('sentry_tower'), P / 2 + 0.2, 0.32],
    ['junk_gate', anchor('junk_gate'), P, 0.12],
    ['ferry_quay', anchor('reach_quay'), P, 0.12],
    ['shelf', anchor('wait_a'), P - 0.15, 0.12],
    ['junction', [-1.33, 1.93, -4.64], P + 0.05, 0.25],
    ['stash', anchor('stash'), P, 0.22],
  ];
  for (const [name, feet, yaw, pitch] of views) {
    const ci = await place(feet, yaw, pitch);
    const n = near(feet);
    summary.views.push({ name, feet: r2(feet), smallWithin2m: n, clear: ci?.clear });
    if (n === 0) bad.push(`${name}: no small prop within 2 m`);
    await S.shot(`sd_reach_${name}`);
  }

  // 2. The towers at play distance.
  {
    const t = [-1.62, 0.14, -5.7];
    const ci = await place(t, P + 0.12, 0.12);
    await S.until("sentry_a's lamp lit", () => (D.region('camp')?.rats ?? []).find((r) => r.id === 'sentry_a')?.lamp?.phase === 'on', 12).catch(() => null);
    const sa = (D.region('camp')?.rats ?? []).find((r) => r.id === 'sentry_a');
    const cam = D.region('cameraInfo');
    summary.towerPlay = { clear: ci?.clear, sentryDistance: sa && cam ? +Math.hypot(sa.pos[0] - cam.pos[0], sa.pos[1] - cam.pos[1], sa.pos[2] - cam.pos[2]).toFixed(2) : null, lamp: sa?.lamp?.phase ?? null };
    await S.shot('sd_reach_tower_play');
    await place([0.1, 0.14, -5.0], P - 0.05, 0.1);
    await S.shot('sd_reach_long');
    const ds = await D.region('drawStats');
    const sum = (st) => Object.values(st.passes ?? {}).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
    summary.drawStats = { all: sum(ds ?? {}), passes: Object.fromEntries(Object.entries(ds?.passes ?? {}).map(([k, v]) => [k, { calls: v.calls, triangles: v.triangles }])) };
    log.push(`long view drawStats ${JSON.stringify(summary.drawStats)}`);
  }

  // 3. Camera at tight spots by walls.
  const poses = [
    ['shelf_south', [-3.78, 0.7, -6.6], P, 0.15],
    ['shelf_north', [-3.78, 0.7, -13.4], P, 0.15],
    ['east_ledge', [0.98, 0.14, -7.6], P, 0.15],
    ['tunnel_gate', [0.6, 0.14, -3.0], P, 0.15],
    ['alcove', [-1.55, 0.14, -15.3], P, 0.2],
    ['junction_box', [-1.33, 1.93, -4.64], P, 0.2],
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
    if (!ci || lift === null || lift < 0.12) bad.push(`${name}: camera ${lift} m over the feet`);
    if (ci && ci.clear === false) bad.push(`${name}: camera not clear`);
    if (!inFrame) bad.push(`${name}: rat not in the frame (${JSON.stringify(box)})`);
    await S.shot(`sd_reach_pose_${name}`);
  }
  D.region('rivals', { op: 'remove' });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
