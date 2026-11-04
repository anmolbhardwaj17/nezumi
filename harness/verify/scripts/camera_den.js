// camera_den (P2-108): the den follow camera never loses the rat. Two cases from the P2-081 and P2-115 verifiers:
// (a) shrine: from the foot of the chopstick ladder the rat climbs onto the dais and walks on to the back of it, behind the
//     bottle-cap shrine (its torii, plate, omamori and cap pile have no colliders), then along the back both ways;
// (b) west wall: from the M01 spawn, move -1, 0.3 for 2 s presses the rat against the west wall (the camera used to sit
//     just above it, the rat's back filling the screen), then the rat stands still for 1 s;
// (c) off the east end of the dais into the alley by the pier and into its corner (checked once, after the stop);
// (d) P2-140, on every movement preset (Weighty, Balanced, Snappy): from the M01 spawn the same strafe along the west wall
//     on through the corner props at (-2.97, -0.77) (a thin pole) and past the shrine dais corner to the north end, then
//     still for 0.5 s. Every frame the checks above, and the camera arm never changes more than 0.1 m in 50 ms (3 sim
//     steps): a prop that cuts the arm is held, eased in at a capped rate or ridden over, never a snap (it was 0.7 to 0.2 m).
// Every rendered frame (lockstep, one sim step each) the script checks: the drawn rat (posed fur, `ratDrawn`) is on screen,
// 4 to 45% of the frame height; the camera is clear of geometry (`cameraInfo.clear`); and the rat is seen: the line to its
// back or its head is free of drawn meshes (`cameraSees`), or the see-through dither is on (its fade starts on the first
// blocked frame and must reach 0.3 within 6 frames). Case (b) also wants the camera arm at 0.25 m or more from 0.5 s on.
// Moves only through debug.input; cameraPlace and startMission are setup. Shots camden_shrine_<n>, camden_alley, camden_wall_<n>.
// Timing (P2-093): sim time and frames (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const problems = [];
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r3) : v);
const clearInput = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};

/** Checks the current frame; `tag` names the case and time in problems. Returns a short record. */
function check(tag, o) {
  const d = D.region('ratDrawn');
  const c = D.region('cameraInfo') || {};
  const pts = D.region('ratPoints');
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const frac = d ? d.frac : 0;
  const onScreen = !!d && d.visible && d.x1 > 0 && d.x0 < d.w && d.y1 > 0 && d.y0 < d.h;
  const hidden = head.blocked && back.blocked;
  const rec = { tag, rat: r3(D.state().player.pos), frac: r3(frac), arm: r3(c.length), hidden, dither: c.dither, ditherOn: c.ditherOn, drawn: c.drawn && c.drawn.blocked, by: head.by || back.by };
  if (!onScreen) problems.push(`${tag}: the rat is off screen (${JSON.stringify(d)})`);
  else if (frac < 0.04 || frac > 0.45) problems.push(`${tag}: the drawn rat is ${(frac * 100).toFixed(1)}% of the frame height (want 4 to 45%)`);
  if (c.clear !== true) problems.push(`${tag}: camera not clear (inside ${c.inside}, line ${c.lineBlocked})`);
  if (hidden && !c.ditherOn) problems.push(`${tag}: the rat is hidden behind ${head.by} and the dither is off`);
  if (o.minArm && typeof c.length === 'number' && c.length < o.minArm) problems.push(`${tag}: camera arm ${c.length.toFixed(3)} m (want ${o.minArm} m or more)`);
  return rec;
}

/** Runs `sec` of sim frame by frame, checking each; `blockedFor` counts frames hidden with the dither still under 0.3.
 * `o.armRate` (m per 50 ms): fails a larger arm change over any 3 sim steps (the step times from the sim clock). */
async function watch(name, sec, o = {}) {
  S.progress(name); // P5-110: load proof budget
  const t0 = D.clock().t;
  let lowRun = 0;
  let worstLow = 0;
  let n = 0;
  let hiddenFrames = 0;
  let last = null;
  const arms = [];
  let worstArm = 0;
  let worstArmAt = null;
  while (D.clock().t < t0 + sec - 1e-6 && !(o.until && o.until())) {
    await S.frames(1);
    const t = D.clock().t - t0;
    const rec = check(`${name} ${t.toFixed(2)} s`, { minArm: o.minArmFrom !== undefined && t >= o.minArmFrom ? o.minArm : 0 });
    n++;
    if (rec.hidden) hiddenFrames++;
    if (o.armRate && typeof rec.arm === 'number') {
      const now = D.clock().t;
      arms.push([now, rec.arm]);
      for (const [ta, a] of arms) {
        if (now - ta > 0.05 + 1e-6) continue;
        const d = Math.abs(rec.arm - a);
        if (d > worstArm) { worstArm = d; worstArmAt = +(t).toFixed(3); }
      }
      while (arms.length && now - arms[0][0] > 0.05 + 1e-6) arms.shift();
    }
    lowRun = rec.hidden && !(rec.dither >= 0.3) ? lowRun + 1 : 0;
    worstLow = Math.max(worstLow, lowRun);
    if (o.shotEvery && Math.floor(t / o.shotEvery) !== Math.floor((t - 1 / 60) / o.shotEvery)) o.onShot?.();
    last = rec;
  }
  if (worstLow > 6) problems.push(`${name}: the rat was hidden for ${worstLow} frames before the dither reached 0.3`);
  if (o.armRate && worstArm > o.armRate + 1e-6) problems.push(`${name}: the camera arm changed ${worstArm.toFixed(3)} m in 50 ms at ${worstArmAt} s (limit ${o.armRate} m)`);
  log.push(`${name}: ${n} frames, ${hiddenFrames} behind drawn meshes (dithered),${o.armRate ? ` largest arm change in 50 ms ${worstArm.toFixed(3)} m at ${worstArmAt} s,` : ''} last ${JSON.stringify(last)}`);
}

try {
  // (a) The shrine on the dais.
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  D.hud(false);
  clearInput();
  // P2-066: the dais is 70 cm and centred at x -2.01 (the ladder's line).
  D.region('cameraPlace', { feet: [-2.01, 0, -0.95], yaw: Math.PI, pitch: 0.16 });
  await S.waitSim(0.3);
  let shot = 0;
  const shots = [];
  const queueShot = (prefix) => () => shots.push(`${prefix}_${++shot}`);
  D.input('move', [0, 1]);
  await watch('shrine climb and walk', 4.0, { shotEvery: 1.0, onShot: queueShot('camden_shrine') });
  // Along the back of the dais behind the torii: right, then left past the middle (staying on the dais).
  D.input('move', [1, 0.3]);
  await watch('shrine back right', 0.3);
  D.input('move', [-1, 0.3]);
  await watch('shrine back left', 0.7);
  clearInput();
  await watch('shrine still', 1.0);
  // (c) Off the east end of the dais into the 45 cm alley between it and the pier, into the corner at the back wall: the
  // ledge drop framing has no room there (it used to keep the camera inside the rat, arm 1 cm); the wall hugging swing
  // turns it to the open south. Here only the end is checked: 0.6 s after the rat stops, the camera is back out.
  D.input('move', [1, 0.3]);
  await S.waitSim(1.4);
  D.input('move', [-1, 0.3]);
  await S.waitSim(1.6);
  clearInput();
  await S.waitSim(0.6);
  {
    const c = D.region('cameraInfo') || {};
    const rec = check('alley corner', { minArm: 0.3 });
    log.push(`alley corner: ${JSON.stringify(rec)}`);
    await S.shot('camden_alley');
    if (!(c.length >= 0.3)) problems.push(`alley corner: camera arm ${c.length} m 0.6 s after the stop`);
  }
  // The shots are taken after the run (a shot holds the sim): the same places, framed again from a settled stop.
  for (const [i, feet] of [[-2.01, 0.7, -1.95], [-2.25, 0.7, -1.95], [-1.8, 0.7, -1.93]].entries()) {
    D.region('cameraPlace', { feet, yaw: Math.PI, pitch: 0.16 });
    await S.waitSim(0.4);
    const rec = check(`shrine place ${i + 1}`, {});
    log.push(`shrine place ${i + 1}: ${JSON.stringify(rec)}`);
    await S.shot(`camden_shrine_${i + 1}`);
  }
  log.push(`shrine shots planned during the walk: ${shots.length}`);

  // (b) The west wall from the M01 spawn.
  await D.startMission('M01');
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 15);
  await S.waitSim(0.3);
  D.hud(false);
  D.input('move', [-1, 0.3]);
  await watch('wall strafe', 1.0, { minArm: 0.25, minArmFrom: 0.5 });
  await S.shot('camden_wall_1');
  // P2-106: let go at z -0.56, so the Weighty slide (about 0.13 m along the wall) ends where the Snappy rat stopped
  // (z -0.69); further on, at the corner props, the arm snaps in on its own (a camera follow-up, not this check).
  await watch('wall strafe on', 1.0, { minArm: 0.25, minArmFrom: 0, until: () => D.state().player.pos[2] <= -0.56 });
  await S.shot('camden_wall_2');
  clearInput();
  await watch('wall still', 1.0, { minArm: 0.25, minArmFrom: 0 });
  await S.shot('camden_wall_3');
  log.push(`wall: rat ended at ${JSON.stringify(r3(D.state().player.pos))}`);

  // (d) P2-140: the west wall corner on every preset, the arm rate checked every frame.
  for (const preset of ['weighty', 'balanced', 'snappy']) {
    if (D.region('movePreset', { name: preset }).name !== preset) throw new Error(`preset ${preset} did not switch`);
    await D.startMission('M01');
    await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 15);
    await S.waitSim(0.3);
    D.hud(false);
    D.input('move', [-1, 0.3]);
    await watch(`corner ${preset}`, 3.6, { armRate: 0.1 });
    await S.shot(`camden_corner_${preset}`);
    clearInput();
    await watch(`corner ${preset} still`, 0.5, { armRate: 0.1 });
    log.push(`corner ${preset}: rat ended at ${JSON.stringify(r3(D.state().player.pos))}`);
  }
  D.region('movePreset', { name: 'weighty' });
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  clearInput();
  D.region('movePreset', { name: 'weighty' });
}
