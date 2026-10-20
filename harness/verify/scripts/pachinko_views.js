// Golden Dragon pachinko parlour stills (P3-024). Page-side script (async function body). Eight rat height views with the
// real follow camera (`cameraPlace`): the entrance, the machine rows, the service gap (the chimney), the island tops, the
// prize counter, the staff corridor, the bagman's desk, inside the duct.
// Checks: the camera is clear at every view, a small prop lies within 2 m of the rat (every view but the desk, whose desk
// things are drawn parts), every regions.json anchor exists, the roar masks the hall and not the staff side, the machine
// lamps hold steady with the no flashing setting. Logs a ball spill bench in the parlour (the P3-009 hitch recheck).
// Timing: waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const small = () => D.region('pachinkoSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ['entrance', 'machine_row_a', 'machine_row_b', 'ball_tray', 'prize_counter', 'staff_door', 'staff_desk', 'back_exit', 'ceiling_duct']) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);

  const views = [
    { name: 'entrance', feet: [3.8, 0, 0.75], yaw: 0.45, pitch: 0.12, masked: true },
    { name: 'rows', feet: [1.3, 0, 6.0], yaw: P / 2, pitch: 0.1, masked: true },
    { name: 'service_gap', feet: [2.5, 0, 8.0], yaw: P / 2, pitch: 0.12, masked: true },
    { name: 'island_tops', feet: [4.2, 1.6, 8.4], yaw: P / 2 + 0.12, pitch: 0.16, masked: true },
    { name: 'prize_counter', feet: [11.3, 0, 2.35], yaw: 0.95, pitch: 0.12, masked: true },
    { name: 'staff_corridor', feet: [14.9, 0, 6.9], yaw: 0, pitch: 0.1, masked: false },
    { name: 'staff_desk', feet: [18.3, 0.72, 9.02], yaw: P / 2 - 0.5, pitch: 0.22, masked: false, noSmall: true },
    // In the duct over the hall's east aisle (inside the roar: the duct over the corridor and the staff room is not).
    { name: 'duct', feet: [13.6, 2.65, 8.3], yaw: P / 2, pitch: 0.08, masked: true },
  ];
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    const m = D.region('masking');
    const at = m && typeof m.atRat === 'number' ? m.atRat : null;
    log.push(`${v.name}: ${n} small props within 2 m, masking at the rat ${at}, camera ${ci ? ci.pos?.map?.((x) => +x.toFixed(2)) : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${v.name}: no small prop within 2 m`);
    if (v.masked && !(at !== null && at < 0.5)) bad.push(`${v.name}: the roar does not mask here (${at})`);
    if (!v.masked && at !== 1) bad.push(`${v.name}: masked on the staff side (${at})`);
    await S.shot(`pk_view_${v.name}`);
  }

  // The no flashing setting: every lamp group holds one level.
  D.region('lightMotion', { calm: true });
  await S.waitSim(0.3);
  const a = D.region('pachinkoLamps');
  await S.waitSim(1.2);
  const b = D.region('pachinkoLamps');
  D.region('lightMotion', { calm: null });
  if (!a || !b || a.some((v, i) => Math.abs(v - b[i]) > 1e-9)) bad.push(`lamps move with the no flashing setting: ${JSON.stringify(a)} then ${JSON.stringify(b)}`);
  // And they do flash without it (over 8 s some group leaves its pulse).
  let lo = 9;
  let hi = 0;
  for (let i = 0; i < 40; i++) {
    await S.waitSim(0.2);
    for (const v of D.region('pachinkoLamps') || []) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  log.push(`lamp levels over 8 s: ${lo.toFixed(2)} to ${hi.toFixed(2)}`);
  if (hi - lo < 0.1) bad.push(`the machine lamps do not move (${lo} to ${hi})`);

  // P3-009 recheck: a full spill's step cost in this region (a copy of the sim at the first box).
  // Run twice: the first run pays the JIT; the second is the steady cost (every box's balls at once: the worst case).
  for (const k of [1, 2]) {
    const bench = D.region('balls', { bench: true });
    log.push(`ball bench ${k}: ${JSON.stringify(bench && bench.bench)}`);
  }
  return { ok: bad.length === 0, reason: bad.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
