// P5-026: the follow camera at tight spots of Gonzo's arena (arenaLayout.ts), near its walls. Page side (async function body),
// lockstep, night storm. The rat is put at each spot with `cameraPlace` (the real follow camera, its arm swept against the
// world); the water is held with `region('water', {level})` for the swim spots (a rat put in water deeper than 0.08 swims).
// Spots: swimming at the low flood against the walkway's face and against the gap's wall, swimming at the full flood along
// the walkway's face, on platform 1 by the wall (the hop to platform 2), on platform 5 facing the walkway's west end (the hop
// off), on the walkway pressed to the wall, at valve B facing the wheel, in the entry tunnel. After the arm settles (1.0 s)
// the lens must be 0.12 m or more over the feet (swimming: the floated feet), clear (cameraInfo.clear), and the rat's drawn
// box inside the frame (ratDrawn). Each spot is held 1.5 s more and sampled every 0.25 s (the lowest lift quoted).
// FAILS when a spot fails any of these, or a swim spot does not swim. Shots sd_arena_cam_<name>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const DEG = P / 180;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { poses: [] };
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  D.region('rivals', { op: 'remove' });
  D.region('aiCones', { on: false });
  const c = D.region('arena').center;
  const at = (r, a, y) => [c[0] + r * Math.sin(a * DEG), y, c[1] + r * Math.cos(a * DEG)];
  const anchor = (name) => D.region('anchorPos', { name });
  const p1 = at(6.32, 34, 0.9);
  const p5 = anchor('arena_plat_5');
  const poses = [
    // [name, feet, yaw (rad), pitch, water level, swims]
    ['swim_face', at(5.42, 165, 0), 165 * DEG, 0.15, 0.3, true],
    ['swim_gap_wall', at(6.78, 352, 0), 352 * DEG, 0.15, 0.3, true],
    ['swim_full_face', at(5.45, 205, 0), 205 * DEG - P / 2, 0.15, 0.5, true],
    ['plat_1_wall', p1, (34 - 90) * DEG, 0.2, 0, false],
    ['plat_5_hop', p5, (315 + 70) * DEG, 0.2, 0, false],
    ['walkway_wall', at(6.82, 200, 0.6), (200 - 90) * DEG, 0.15, 0, false],
    ['valve_b', anchor('valve_b'), 240 * DEG, 0.15, 0, false],
    ['tunnel', anchor('arena_tunnel'), -P / 2, 0.15, 0, false],
  ];
  for (const [name, feet, yaw, pitch, level, swims] of poses) {
    D.region('water', { level });
    D.region('cameraPlace', { feet, yaw, pitch });
    await S.waitSim(1.0);
    let minLift = Infinity;
    let clearAll = true;
    let inAll = true;
    let ci = null;
    let box = null;
    for (let i = 0; i <= 6; i++) {
      if (i) await S.waitSim(0.25);
      ci = D.region('cameraInfo');
      const st = D.state().player;
      box = D.region('ratDrawn');
      const W = window.innerWidth;
      const H = window.innerHeight;
      const lift = ci ? ci.pos[1] - st.pos[1] : -1;
      minLift = Math.min(minLift, lift);
      if (!ci || ci.clear === false) clearAll = false;
      if (!(!!box && box.x1 > box.x0 && box.y1 > box.y0 && box.x0 >= 0 && box.y0 >= 0 && box.x1 <= W && box.y1 <= H)) inAll = false;
    }
    const st = D.state().player;
    const row = { name, feet: r2(st.pos), mode: st.mode, cam: ci ? r2(ci.pos) : null, minLift: +minLift.toFixed(3), clear: clearAll, inFrame: inAll, ratFrac: box?.frac ?? null };
    summary.poses.push(row);
    log.push(`pose ${JSON.stringify(row)}`);
    if (minLift < 0.12) bad.push(`${name}: camera ${minLift.toFixed(3)} m over the feet`);
    if (!clearAll) bad.push(`${name}: camera not clear`);
    if (!inAll) bad.push(`${name}: rat not in the frame`);
    if (swims && st.mode !== 'swim') bad.push(`${name}: not swimming (${st.mode})`);
    await S.shot(`sd_arena_cam_${name}`);
  }
  D.region('water', { level: 0 });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
