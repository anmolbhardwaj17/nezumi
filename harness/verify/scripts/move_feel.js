// move_feel (TECH.md "Movement feel", "How it is measured"). Page side: the body of an async function.
// Plays every measurable row of harness/verify/move_targets.json on the move_course region and writes what it measured.
// Rules: every move is driven through window.__nezumi.debug.input only; numbers come from the read only probe
// region('moveMetrics'). Between measurements the rat is put back on a station anchor with debug.respawn (setup, not a
// move), and region('simHold') pauses the loop on the exact step an input changes, so every number is the same at any
// frame rate or time scale. The follow camera steps on the sim clock too (P2-059), so the camera rows are as exact as the
// movement rows; the rat's screen height is projected per sample with the camera of that step.
// Returns { ok, reason?, metrics: {rowId: {value, ok, ...}}, pending: [rowId], summary, log }. FAILS only on rows with
// `enforced: true` that are out of range (or could not be measured).
const D = window.__nezumi.debug;
const T = window.__scriptData;
if (!T || !Array.isArray(T.rows)) return { ok: false, reason: 'no targets: the scenario step needs data: harness/verify/move_targets.json' };
const log = [];
const note = (s) => log.push(s);
// Timing (P2-093): waits poll once per render frame with sim second timeouts (window.__sim, harness/verify/scripts/lib/sim.js).
const S = window.__sim;
const DT = 1 / 60;
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);

const hold = () => D.region('simHold');
/** Pauses the loop at the end of the first step at or after sim time t (no-op when already paused there). */
const holdAt = S.holdAt;
/** Disarms any hold and lets the loop run. */
const release = S.release;
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const b of ['jump', 'sprint', 'sneak']) D.input(b, false);
};
const player = () => D.state().player;
const rested = () => S.until('stamina to refill', () => (player()?.stamina ?? 0) >= 0.99, 60);

const ev = (at, fn) => ({ at, fn });
const fwd = (k = 1) => () => D.input('move', [0, k]);
const back = () => () => D.input('move', [0, -1]);
const stop = () => () => D.input('move', [0, 0]);
const jump = (v) => () => D.input('jump', v);
const both = (...fns) => () => fns.forEach((f) => f());
const sprintFwd = () => both(() => D.input('sprint', true), fwd());

const camClear = [];
const starts = [];
const camSamples = [];

/**
 * One measurement: respawn on `anchor`, let the rat settle, start the probe, apply each event at its sim time (seconds
 * after the start), stop the probe at `end`. Returns the probe report ({t0, samples, noises, modes, summary}).
 */
async function run(anchor, events, end, o = {}) {
  release();
  clearInput();
  D.timeScale(o.scale ?? 4);
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  if (o.rest) await rested();
  // Place the rat again on a held step, so the number of steps from the respawn to the start is exact (P2-092): the idle
  // rat's ground contact alternates between two heights 0.1 mm apart on every step, so a wall clock wait (the stamina
  // refill) left the start state, and through the first step's tiny side slip the follow camera, on the parity of that
  // wait (cam_follow_gentle read 1.54, 1.54, 1.52). The respawn also resets the follow state (rate, side, move reference).
  await holdAt(hold().t + DT);
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  await holdAt(hold().t + (o.settle ?? 0.5));
  const t0 = hold().t;
  D.region('moveMetrics', { start: true });
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    await holdAt(t0 + e.at);
    e.fn();
  }
  await holdAt(t0 + end);
  const cam = D.region('cameraInfo');
  if (cam) (o.clearSink || camClear).push(cam.clear !== false);
  const r = D.region('moveMetrics', { stop: true });
  // P2-151: the first sample of every run (counters left out), so move_feel_same can name the first run whose start differs.
  if (r.samples[0]) {
    const { t, lifts, ...s0 } = r.samples[0];
    starts.push({ anchor, s0: JSON.stringify(s0) });
  }
  clearInput();
  release();
  // Framing over every station run (the knock out restart teleports the rat: those samples are left out). `o.sink` keeps a
  // preset's own framing apart (P2-105: the camera rows on Weighty).
  if (o.camera !== false) for (const x of r.samples) if (!(x.stun > 0 && x.speed > 3)) (o.sink || camSamples).push({ ...x, anchor });
  return r;
}

const V = {};
const detail = {};
const errors = [];
const timing = {};
async function measure(name, fn) {
  const w0 = performance.now();
  try {
    await fn();
    timing[name] = Math.round(performance.now() - w0);
  } catch (e) {
    errors.push(`${name}: ${String(e && e.message ? e.message : e)}`);
    note(`ERROR ${name}: ${String(e && e.message ? e.message : e)}`);
  }
}
const firstAir = (r) => r.samples.findIndex((s, i) => i > 0 && r.samples[i - 1].grounded && !s.grounded);
const firstLandAfter = (r, i0) => r.samples.findIndex((s, i) => i > i0 && s.grounded);
/** The real landing of a drop: the biggest fall (a sneak over an edge first records a 2 cm bump). */
const mainLanding = (r) => r.summary.landings.reduce((m, l) => (!m || l.fall > m.fall ? l : m), null);
/**
 * Air acceleration as a share of the ground one (rows air_accel_ratio, w_ and b_): `g` walks from standing, `a` jumps
 * straight up and pushes the stick from 0.1 s until `stickEnd`. The ratio of the times to half a walk; a committed jump
 * (Weighty, Balanced: P2-104) lands before half a walk, then the mean air acceleration from the stick to the last step in
 * the air with the stick held over the ground's mean acceleration to half a walk (`meanAccel`). Null when the ground
 * walk never reaches half a walk or the jump has no air step 0.1 s after the stick.
 */
function airAccelRatio(g, a, walk, stickEnd) {
  const g0 = g.samples.find((s) => s.move > 0.1);
  const g1 = g.samples.find((s) => s.speed >= 0.5 * walk);
  if (!g0 || !g1) return null;
  const tg = g1.t - (g0.t - DT);
  const tStick = a.t0 + 0.1;
  const a1 = a.samples.find((s) => s.t > tStick + 1e-6 && !s.grounded && s.speed >= 0.5 * walk);
  if (a1) return { ratio: tg / (a1.t - tStick), detail: { ground: r4(tg), air: r4(a1.t - tStick) } };
  const air = a.samples.filter((s) => s.t > tStick + 1e-6 && s.t <= a.t0 + stickEnd + 1e-6);
  const land = air.findIndex((s) => s.grounded);
  const end = (land < 0 ? air : air.slice(0, land)).pop();
  if (!end || end.t <= tStick + 0.1) return null;
  return { ratio: end.speed / (end.t - tStick) / ((0.5 * walk) / tg), detail: { ground: r4(tg), airSpeed: r4(end.speed), airFor: r4(end.t - tStick), meanAccel: true } };
}
const groundJumpAfter = (r, t) => r.modes.some((m) => m.reason === 'jump' && m.from !== 'air' && m.t >= t - 1e-6);

D.timeScale(4);
// Movement presets (P2-101): the preset independent rows (preset 'all') and the old snappy rows run once on the default
// preset; every preset's own rows (w_, b_, s_) run below with region('movePreset') switched first (setup, like a respawn).
const DEFAULT_PRESET = D.region('movePreset').default;
D.region('movePreset', { name: DEFAULT_PRESET });
/** A number of the active preset (`group.key`), read at call time. */
const presetVal = (k) => {
  const v = D.region('movePreset', { get: true });
  return v && v.values ? v.values[k] : undefined;
};
/** The active preset's jump gather (P2-103): take off this long after the press, so a press-timed apex moves by it. */
const gatherT = () => (presetVal('body.gatherSteps') || 0) * DT;

// ---- Run lane: sneak, walk, sprint, stop, reverse, stamina, step noise, camera at speed.
await measure('sneak', async () => {
  const r = await run('s_run_lane', [ev(0, both(() => D.input('sneak', true), fwd())), ev(3.0, stop())], 3.5);
  V.sneak_top_speed = r.summary.topSpeed;
  V.step_noise_sneak = r.summary.noise.step ? r.summary.noise.step.median : null;
});
await measure('walk', async () => {
  const r = await run('s_run_lane', [ev(0, fwd()), ev(2.5, stop())], 3.2, { scale: 1, settle: 1.0, camera: true });
  const s = r.summary;
  V.walk_top_speed = s.topSpeed;
  V.walk_time_to_90 = s.timeTo90;
  V.step_noise_walk = s.noise.step ? s.noise.step.median : null;
  V.cam_arm_walk = s.armAtTop;
  V.cam_fov_walk = s.fovAtTop;
  V.cam_lookahead_walk = s.lookaheadAtTop;
});
await measure('carry', async () => {
  // A small test item in the mouth (debug setup, not a move): the walk top speed with it over the one without.
  D.region('playerCarry', { on: true });
  try {
    const r = await run('s_run_lane', [ev(0, fwd()), ev(2.0, stop())], 2.4);
    const carried = r.samples.length > 0 && D.state().player?.carrying != null;
    if (!carried) throw new Error('the test item was not carried');
    V.carry_speed_mul = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? r.summary.topSpeed / V.walk_top_speed : null;
    detail.carry = { topSpeed: r.summary.topSpeed };
  } finally {
    D.region('playerCarry', { on: false });
  }
});
await measure('ground and air acceleration', async () => {
  // Time to half a walk from standing, on the ground and in the air (jump straight up first): their ratio is the air
  // acceleration as a share of the ground one.
  const walk = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? V.walk_top_speed : 1.1;
  const g = await run('s_run_lane', [ev(0, fwd()), ev(0.6, stop())], 0.9);
  const g0 = g.samples.find((s) => s.move > 0.1);
  const g1 = g.samples.find((s) => s.speed >= 0.5 * walk);
  const a = await run('s_run_lane', [ev(0, jump(true)), ev(0.1, fwd()), ev(0.3, jump(false)), ev(0.45, stop())], 0.9);
  const x = airAccelRatio(g, a, walk, 0.45);
  if (!x) throw new Error('no half walk speed on the ground, or no air step with the stick held');
  V.air_accel_ratio = x.ratio;
  detail.halfWalk = x.detail;
});
await measure('sprint', async () => {
  let fx = null;
  const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(2.6, () => {
    const p = player();
    fx = p && typeof p.speedFx === 'number' ? p.speedFx : null;
    D.input('move', [0, 0]);
    D.input('sprint', false);
  })], 3.4, { scale: 1, settle: 1.0, rest: true, camera: true });
  const s = r.summary;
  V.sprint_top_speed = s.topSpeed;
  V.sprint_time_to_90 = s.timeTo90;
  V.sprint_stop_time = s.stopTime;
  V.sprint_skid = s.stopDistance;
  V.step_noise_sprint = s.noise.step ? s.noise.step.median : null;
  V.cam_arm_sprint = s.armAtTop;
  V.cam_fov_sprint = s.fovAtTop;
  V.cam_lookahead_sprint = s.lookaheadAtTop;
  V.sprint_speed_fx = fx;
  const sp = r.samples.filter((x) => x.sprint);
  if (sp.length > 10) {
    const a = sp[0];
    const b = sp[sp.length - 1];
    V.stamina_drain = (a.stamina - b.stamina) / (b.t - a.t);
  }
});
await measure('reverse', async () => {
  const tr = 1.5;
  const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(tr, back())], 2.3, { rest: true });
  const tRev = r.t0 + tr;
  const before = r.samples.filter((s) => s.t <= tRev + 1e-6);
  const last = before[before.length - 1];
  const v0 = Math.hypot(last.vel[0], last.vel[2]);
  const dir = [last.vel[0] / v0, last.vel[2] / v0];
  const hit = r.samples.find((s) => s.t > tRev + 1e-6 && -(s.vel[0] * dir[0] + s.vel[2] * dir[1]) >= 0.5 * v0);
  V.sprint_reverse_time = hit ? hit.t - tRev : null;
  detail.reverse = { speedBefore: r4(v0) };
});

/** How far (deg) the tail's root to tip line points off straight back (the probe's tail yaw and pitch, body frame). */
const tailOff = (s) => {
  const d = 180 / Math.PI;
  return Math.acos(Math.max(-1, Math.min(1, Math.cos(s.tailPitch / d) * Math.cos(s.tailYaw / d)))) * d;
};
/** P2-127: the most the tail points off the body axis while the rat falls (never a pole straight up). */
const tailFallAngle = (r) => {
  const xs = r.samples.filter((s) => !s.grounded && s.vel[1] < 0 && typeof s.tailPitch === 'number' && typeof s.tailYaw === 'number');
  return xs.length > 0 ? Math.max(...xs.map(tailOff)) : null;
};

// ---- Jump wall: tap, full, partial holds, double jump, camera pivot.
await measure('tap jump', async () => {
  const r = await run('s_jump_wall', [ev(0, jump(true)), ev(0.05, jump(false))], 1.0);
  V.tap_jump_apex = r.summary.apexAbove;
});
await measure('full jump', async () => {
  const r = await run('s_jump_wall', [ev(0, jump(true)), ev(0.3, jump(false))], 1.0, { scale: 1, settle: 1.0, camera: true });
  V.full_jump_apex = r.summary.apexAbove;
  V.full_jump_time_to_apex = r.summary.timeToApex;
  V.cam_jump_pivot_rise = r.summary.pivotRangeInAir;
  // No horizon bob (move_seq_camera_jump): the view pitch and the camera height over the whole run, jump and landing.
  const pitches = r.samples.map((x) => x.camPitch * 57.29578);
  V.cam_jump_horizon = pitches.length > 0 ? Math.max(...pitches) - Math.min(...pitches) : null;
  const camYs = r.samples.map((x) => x.cam[1]);
  V.cam_jump_height = camYs.length > 0 ? Math.max(...camYs) - Math.min(...camYs) : null;
  detail.fullJumpApexScreenY = r4(Math.min(...r.samples.map((x) => x.screenY)));
  // The back bunches as the rat pushes off and again as it lands (summed spine pitch of the drawn pose, degrees).
  const ia = firstAir(r);
  const il = ia > 0 ? firstLandAfter(r, ia) : -1;
  const spineMax = (from, to) => r.samples.filter((s) => s.t >= from - 1e-6 && s.t <= to + 1e-6 && typeof s.spine === 'number').reduce((m, s) => Math.max(m, s.spine), -Infinity);
  // In game numbers for GAME.md "Spine in moves" (the rows live in anatomy_targets.json, measured by rat_gait).
  detail.spine = detail.spine || {};
  detail.spine.still = r.samples.length > 0 ? r.samples[0].spine : null;
  if (ia > 0) detail.spine.bunchJump = spineMax(r.samples[ia - 1].t, r.samples[ia - 1].t + 0.15);
  if (il > 0) detail.spine.bunchLand = spineMax(r.samples[il].t, r.samples[il].t + 0.15);
  detail.fullJumpAirTime = r.summary.landings[0] ? r4(r.summary.landings[0].t - (r.summary.takeoff?.t ?? 0)) : null;
  V.tail_fall_angle = tailFallAngle(r);
});
const tApex = () => (typeof V.full_jump_time_to_apex === 'number' && V.full_jump_time_to_apex > 0.08 ? V.full_jump_time_to_apex : 0.2);
/** Full jump pressed at `t`, held up to 0.25 s (released before the apex), and a second press at its apex. */
const doubleJump = (t, ta = tApex() + gatherT()) => {
  const up = Math.min(0.25, ta - 2 * DT);
  return [ev(t, jump(true)), ev(t + up, jump(false)), ev(t + ta, jump(true)), ev(t + ta + 0.1, jump(false))];
};
await measure('partial holds', async () => {
  const apexes = [];
  for (const h of [0.05, 0.1, 0.15, 0.2, 0.25]) {
    const r = await run('s_jump_wall', [ev(0, jump(true)), ev(h, jump(false))], 1.0);
    apexes.push(r4(r.summary.apexAbove));
  }
  detail.partialHoldApex = apexes;
  V.partial_hold_monotonic = apexes.every((a, i) => i === 0 || a > apexes[i - 1] + 0.002);
});
await measure('double jump', async () => {
  const r = await run('s_jump_wall', doubleJump(0), 1.4);
  const tPress = r.t0 + tApex() + gatherT();
  const at = r.samples.filter((s) => s.t <= tPress + 1e-6).pop();
  const after = r.samples.filter((s) => s.t > tPress && !s.grounded);
  const top = after.reduce((m, s) => Math.max(m, s.feet[1]), at ? at.feet[1] : 0);
  V.double_jump_gain = at ? top - at.feet[1] : null;
  V.reach_double_apex = r.summary.apexAbove;
  // The flip: how long the double jump's flip plays.
  const flips = r.samples.filter((s) => s.flip === true);
  V.double_jump_flip = flips.length > 0 ? flips.length * DT : null;
  detail.doubleJumpEvents = r.modes.filter((m) => m.reason === 'double_jump').length;
  const n = r.noises.find((e) => e.t > tPress && e.t <= tPress + 0.1 && e.kind !== 'step' && e.kind !== 'land');
  V.noise_double_jump = n ? n.radius : null;
});

await measure('double jump restore', async () => {
  // Landing gives the double jump back: two jump plus double jump in a row, both doubles happen.
  const ta = tApex() + gatherT();
  const r = await run('s_jump_wall', [...doubleJump(0), ...doubleJump(1.2)], 2.6);
  const landing = r.modes.filter((m) => m.reason === 'double_jump').length === 2;
  // A ledge grab gives it back: at the 0.86 m step box, a full jump and the double jump (spent) end in a ledge grab; the
  // stick is let go before the hang pulls up, sneak lets go of the edge, and a jump on the way down is a double jump.
  const walk = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? V.walk_top_speed : 1.1;
  const tj = Math.max(0.05, (0.55 - 0.25) / walk);
  const up = Math.min(0.25, ta - 2 * DT);
  const td = tj + ta;
  const g = await run('s_step_086', [ev(0, fwd()), ev(tj, jump(true)), ev(tj + up, jump(false)), ev(td, jump(true)), ev(td + 0.08, jump(false)), ev(td + 0.2, stop()), ev(td + 0.45, () => D.input('sneak', true)), ev(td + 0.5, () => D.input('sneak', false)), ev(td + 0.62, jump(true)), ev(td + 0.67, jump(false))], td + 1.4);
  const grab = g.modes.find((m) => m.to === 'hang');
  const go = g.modes.find((m) => m.reason === 'let_go');
  const firstDouble = g.modes.find((m) => m.reason === 'double_jump');
  const ledge = !!grab && !!go && !!firstDouble && firstDouble.t < grab.t && g.modes.some((m) => m.reason === 'double_jump' && m.t > go.t);
  V.double_jump_restore = landing && ledge;
  detail.doubleRestore = { landing, ledge, grabbed: !!grab, letGo: !!go, doubles: g.modes.filter((m) => m.reason === 'double_jump').length, ta: r4(ta) };
});

// ---- Step boxes: can the rat get on top of 0.86 and 0.9 from the floor (jump, double jump at apex, forward held)?
/** Walk at the box, full jump at `tj`, double jump at the apex (or `dLate` s later), forward held: on top of it? */
const reach = async (anchor, h, k = 1, dLate = 0, ta = tApex() + gatherT()) => {
  const walk = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? V.walk_top_speed : 0.9;
  const tj = Math.max(0.05, ((0.55 - 0.25) / walk) * k);
  const up = Math.min(0.25, ta - 2 * DT);
  const r = await run(anchor, [ev(0, fwd()), ev(tj, jump(true)), ev(tj + up, jump(false)), ev(tj + ta + dLate, jump(true)), ev(tj + ta + dLate + 0.1, jump(false))], 3.0);
  return { on: r.samples.some((s) => s.grounded && s.feet[1] >= h - 0.01), grab: r.modes.some((m) => m.to === 'hang'), top: r4(Math.max(...r.samples.map((s) => s.feet[1]))) };
};
await measure('reach 0.86', async () => {
  // One timing on Snappy; a facing preset builds walk speed slower, so a few timings are tried (as in 'weighty reach').
  const grid = presetVal('ground.facing') > 0 ? [[1, 0], [1.25, 0], [1.5, 0], [1.25, 0.04], [1.5, -0.015]] : [[1, 0]];
  const tries = [];
  for (const [k, late] of grid) {
    const a = await reach('s_step_086', 0.86, k, late);
    tries.push(a);
    if (a.on) break;
  }
  V.reach_box_086 = tries.some((a) => a.on);
  detail.box086 = tries;
});
await measure('reach 0.90', async () => {
  // Five tries with different timings (the jump earlier and later, the double jump just before, at and after the apex): never on top.
  const tries = [];
  for (const [k, late] of [[1, 0], [0.75, 0], [1.25, 0], [1, 0.04], [1, -0.015]]) tries.push(await reach('s_step_090', 0.9, k, late));
  V.reach_box_090 = tries.some((t) => t.on);
  detail.box090 = tries;
});

// ---- Drop tower 1.0 m: coyote time (P2-057 retune: at 40 m/s2 fall gravity a walk off the 0.5 m pillar lands in about
// 0.16 s, so the 160 ms press would be a jump off the floor) (calibrated on a plain walk off, the physics is deterministic).
await measure('coyote and buffer', async () => {
  const cal = await run('s_drop_100', [ev(0, fwd())], 1.4);
  const ia = firstAir(cal);
  if (ia < 1) throw new Error('the rat never left the 1.0 m pillar');
  const tLeave = cal.samples[ia - 1].t - cal.t0;
  const il = firstLandAfter(cal, ia);
  const tLand = cal.samples[il].t - cal.t0;
  detail.coyoteCalibration = { leave: r4(tLeave), land: r4(tLand) };
  detail.coyote = {};
  for (const [key, dtj] of [['coyote_100ms_jumps', 0.1], ['coyote_160ms_ground_jump', 0.16]]) {
    const r = await run('s_drop_100', [ev(0, fwd()), ev(tLeave + dtj, jump(true)), ev(tLeave + dtj + 0.05, jump(false))], tLeave + dtj + 0.6);
    V[key] = groundJumpAfter(r, r.t0 + tLeave + dtj);
    detail.coyote[key] = { groundJump: V[key], doubleJump: r.modes.some((m) => m.reason === 'double_jump') };
  }
});
await measure('jump buffer', async () => {
  // On flat floor: a full jump and the double jump at its apex (spent), then one more press 120 or 200 ms before the
  // landing, calibrated on the same run without it. A buffered press jumps on the landing frame.
  const seq = doubleJump(0);
  const cal = await run('s_jump_wall', seq, 1.6);
  const id = cal.samples.findIndex((s) => s.t > cal.t0 + tApex() + 0.05 && s.grounded);
  if (id < 0) throw new Error('the double jump never landed');
  const tLand = cal.samples[id].t - cal.t0;
  detail.bufferCalibration = { land: r4(tLand) };
  for (const [key, early] of [['jump_buffer_120ms', 0.12], ['jump_buffer_200ms', 0.2]]) {
    const r = await run('s_jump_wall', [...seq, ev(tLand - early, jump(true)), ev(tLand - early + 0.05, jump(false))], tLand + 0.5);
    V[key] = groundJumpAfter(r, r.t0 + tLand - 2 * DT);
  }
});

// ---- Air control and long jumps on the flat lane.
/**
 * Air reverse (P2-104): a run, a jump, then the stick straight back 0.08 s after the press. The time is from the reverse
 * to the horizontal velocity changing sign in the air. A committed jump (Weighty: 0.40 to 0.55 s from a walk, 0.80 to
 * 1.10 s from a sprint, longer than a 0.46 s jump) lands before it flips: then the time is the speed along the run at the
 * reverse over the mean air braking measured from the reverse to the last step in the air (`extrapolated`).
 */
const airReverse = async (sprint) => {
  const tj = 0.8;
  const tr = tj + 0.08;
  const r = await run('s_run_lane', [ev(0, sprint ? sprintFwd() : fwd()), ev(tj, jump(true)), ev(tj + 0.2, jump(false)), ev(tr, back())], 2.0, { rest: sprint });
  const tRev = r.t0 + tr;
  const last = r.samples.filter((s) => s.t <= tRev + 1e-6).pop();
  const sign = Math.sign(last.vel[2]);
  const flip = r.samples.find((s) => s.t > tRev && Math.sign(s.vel[2]) === -sign && Math.abs(s.vel[2]) > 0.02);
  if (flip && !flip.grounded) return { t: flip.t - tRev, air: true };
  // Landed first: the air part after the reverse, up to the last step before touch down.
  const after = r.samples.filter((s) => s.t > tRev + 1e-6);
  const land = after.findIndex((s) => s.grounded);
  const inAir = land < 0 ? after : after.slice(0, land);
  const end = inAir[inAir.length - 1];
  if (!last.grounded && end && end.t > tRev + 0.1) {
    const along0 = last.vel[2] * sign;
    const decel = (along0 - end.vel[2] * sign) / (end.t - tRev);
    if (decel > 1e-3) return { t: along0 / decel, air: false, extrapolated: true, decel: r4(decel), airAfter: r4(end.t - tRev) };
  }
  return flip ? { t: flip.t - tRev, air: false } : null;
};
await measure('air reverse walk', async () => {
  const f = await airReverse(false);
  V.air_reverse_walk_time = f ? f.t : null;
  detail.airReverseWalkInAir = f ? f.air : null;
});
await measure('air reverse sprint', async () => {
  const f = await airReverse(true);
  V.air_reverse_sprint_time = f ? f.t : null;
  detail.airReverseSprintInAir = f ? f.air : null;
});
/** Long jumps and the gap set (preset 'all' rows), written into `O`; `det` gets the details. Run on the default preset and on Weighty. */
async function longJumpRows(O, det, tag = '', ro = {}, ta = tApex()) {
  await measure(`${tag}long jump`, async () => {
    const tj = 1.2;
    const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(tj, jump(true)), ev(tj + 0.3, jump(false))], 2.8, { rest: true, ...ro });
    const L = r.summary.landings[0];
    O.long_jump_sprint = L ? L.distance : null;
    const ia = firstAir(r);
    const il = firstLandAfter(r, ia);
    if (ia > 0 && il > ia) {
      const take = r.samples[ia - 1].speed;
      const air = r.samples.slice(ia, il).reduce((m, s) => Math.max(m, s.speed), 0);
      const walk = typeof V.walk_top_speed === 'number' ? V.walk_top_speed : take;
      O.air_top_speed_ratio = air / Math.max(walk, take);
      det.longJump = { takeoffSpeed: r4(take), airTop: r4(air), takeoffAt: r4(r.samples[ia].t - r.t0) };
    }
    const r2 = await run('s_run_lane', [ev(0, sprintFwd()), ...doubleJump(tj, ta)], 3.0, { rest: true, ...ro });
    const L2 = r2.summary.landings[0];
    O.long_jump_double = L2 ? L2.distance : null;
    det.longJumpDouble = { landing: L2 || null, modes: r2.modes.map((m) => [r4(m.t - r2.t0), m.reason]), air: r2.samples.filter((x, i) => !x.grounded && i % 3 === 0).map((x) => [r4(x.t - r2.t0), r4(x.speed), r4(x.move), x.sprint]) };
  });
  await measure(`${tag}gap 1.0`, async () => {
    // A sprint and a full jump from the deck edge clear the 1.0 m gap.
    const cal = await run('s_gap_100', [ev(0, sprintFwd())], 2.6, { rest: true, ...ro });
    const ia = firstAir(cal);
    if (ia < 1) throw new Error('the rat never left the gap deck');
    const tEdge = cal.samples[ia - 1].t - cal.t0;
    const r = await run('s_gap_100', [ev(0, sprintFwd()), ev(Math.max(0.05, tEdge - 2 * DT), jump(true)), ev(tEdge + 0.3, jump(false))], tEdge + 1.6, { rest: true, ...ro });
    const farZ = 3.0 + 1.0;
    O.gap_100_cleared = r.samples.some((s) => s.grounded && s.feet[1] >= 0.29 && s.feet[2] >= farZ - 0.02);
    det.gap100 = { edgeAt: r4(tEdge), maxZ: r4(Math.max(...r.samples.map((s) => s.feet[2]))) };
  });
  await measure(`${tag}gap 2.2`, async () => {
    const cal = await run('s_gap_220', [ev(0, sprintFwd())], 2.6, { rest: true, ...ro });
    const ia = firstAir(cal);
    if (ia < 1) throw new Error('the rat never left the gap deck');
    const tEdge = cal.samples[ia - 1].t - cal.t0;
    const r = await run('s_gap_220', [ev(0, sprintFwd()), ...doubleJump(Math.max(0.05, tEdge - 0.05), ta)], tEdge + 2.0, { rest: true, ...ro });
    const farZ = 3.0 + 2.2;
    O.gap_220_cleared = r.samples.some((s) => s.grounded && s.feet[1] >= 0.29 && s.feet[2] >= farZ - 0.02);
    det.gap220 = { edgeAt: r4(tEdge), maxZ: r4(Math.max(...r.samples.map((s) => s.feet[2]))) };
  });
}
await longJumpRows(V, detail);

// ---- Drop tower: falls, landing kinds and noise, terminal speed.
const dropRun = async (anchor, k = 1, extra = [], o = {}) => run(anchor, [ev(0, fwd(k)), ...extra], 2.4, o);
await measure('drops', async () => {
  for (const [anchor, key] of [['s_drop_020', '020'], ['s_drop_050', '050'], ['s_drop_100', '100'], ['s_drop_250', '250'], ['s_drop_300', '300']]) {
    // The 0.5 m drop runs at time scale 1 (it did when the squash clip ran on rendered frames; clips run on sim steps now).
    const r = await dropRun(anchor, 1, [], key === '050' ? { scale: 1 } : {});
    const L = mainLanding(r);
    if (!L) throw new Error(`${anchor}: no landing`);
    V[`land_${key}_kind`] = L.kind;
    if (key === '020' || key === '050') V[`land_noise_${key}`] = L.noise;
    detail[`drop_${key}`] = { fall: L.fall, kind: L.kind, noise: L.noise, speed: L.speed, fallSpeed: L.fallSpeed };
    const tl = r.t0 + L.t;
    if (key === '100') {
      V.land_100_fall_height = L.fall;
      const after = r.samples.filter((s) => s.t > tl + 0.05 && s.t <= tl + 0.3);
      V.land_roll_speed_keep = after.length > 0 && L.speed > 0.05 ? after.reduce((a, s) => a + s.speed, 0) / after.length / L.speed : null;
    }
    if (key === '050') {
      const sq = r.samples.filter((s) => s.t >= tl - 1e-6 && s.clip === 'land_squash');
      V.land_squash_time = sq.length > 0 ? sq[sq.length - 1].t - sq[0].t + DT : null;
    }
    if (key === '300') {
      // Stun: how long after touch down the rat (move still held) stays under 0.1 m/s.
      // (L.t is rounded to 0.1 ms: half a step past it is the first step after touch down.)
      const moving = r.samples.find((s) => s.t > tl + DT / 2 && s.speed > 0.1);
      V.land_hard_stun = moving ? moving.t - tl : null;
    }
  }
});
await measure('slow drop', async () => {
  const r = await dropRun('s_drop_100', 0.4);
  const L = mainLanding(r);
  V.land_100_slow_kind = L ? L.kind : null;
  detail.drop_100_slow = L ? { speed: L.speed, kind: L.kind, noise: L.noise } : null;
  // P2-065: the landing noise rows are the radius of the fall itself (TECH.md r = 0.1 + 2.0 x sqrt(fall) on tile), so the
  // 1.0 and 2.5 m rows come from these slow walk offs (a crouch landing, x1); the walk speed drops roll (x0.7) and give
  // the roll multiplier; the 3.0 m drop is hard (x1.5).
  V.land_noise_100 = L && L.kind === 'crouch' ? L.noise : null;
  const r2 = await dropRun('s_drop_250', 0.4);
  const L2 = mainLanding(r2);
  detail.drop_250_slow = L2 ? { speed: L2.speed, kind: L2.kind, noise: L2.noise, fall: L2.fall } : null;
  V.land_noise_250 = L2 && L2.kind === 'crouch' ? L2.noise : null;
  const roll = detail.drop_100;
  V.land_roll_noise_mul = roll && roll.kind === 'roll' && typeof roll.noise === 'number' && L && L.kind === 'crouch' && L.noise > 0 ? roll.noise / L.noise : null;
  const hard = detail.drop_300;
  V.land_hard_noise_mul = hard && hard.kind === 'hard' && typeof hard.noise === 'number' ? hard.noise / (0.1 + 2.0 * Math.sqrt(hard.fall)) : null;
});
await measure('soft landing', async () => {
  const r = await run('s_drop_050', [ev(0, both(() => D.input('sneak', true), fwd()))], 3.0);
  const L = mainLanding(r);
  V.land_soft_noise_mul = L && L.noise && typeof V.land_noise_050 === 'number' && V.land_noise_050 > 0 ? L.noise / V.land_noise_050 : null;
  detail.softLanding = L ? { noise: L.noise, fall: L.fall } : null;
});
await measure('terminal', async () => {
  // Let go of the stick 1.5 s in (after the touch down at about 1.1 s, before the restart 1.2 s later), so the restarted
  // rat stands on its spawn instead of walking on from it.
  const r = await run('s_drop_650', [ev(0, fwd()), ev(1.5, stop())], 2.4);
  V.terminal_fall_speed = r.summary.maxFallSpeed;
  V.land_650_kind = r.summary.landingKind;
  detail.drop_650 = mainLanding(r);
  // Knocked out: the rat is put back on its spawn (no mission runs on the course: the region's arrival anchor) after a
  // short hold, with the HUD message.
  const L = mainLanding(r);
  const toast = D.ui ? (D.ui('state')?.hud?.toast ?? null) : null;
  const start = D.region('anchorPos', { name: 'start' });
  await holdAt(r.t0 + 2.4 + 1.6);
  const p = player();
  const back = !!p && !!start && Math.hypot(p.pos[0] - start[0], p.pos[2] - start[2]) < 0.1 && p.knockedOut === false;
  V.knockout_restart = L && L.kind === 'knockout' ? back : null;
  detail.knockout = { back, toast, at: p ? p.pos.map(r4) : null, start };
  release();
});

// ---- Landing pads: a 0.5 m drop onto each surface.
await measure('pads', async () => {
  for (const s of ['tile', 'metal', 'wood', 'cloth', 'cardboard']) {
    const r = await run(`s_pad_${s}`, [ev(0, fwd())], 1.6);
    const L = mainLanding(r);
    detail[`pad_${s}`] = L ? { noise: L.noise, surface: L.surface, fall: L.fall } : null;
    if (s !== 'tile') V[`land_noise_${s}`] = L && L.surface === s ? L.noise : null;
  }
});

// ---- Other move noises (P2-065, TECH.md "Stealth balance"): the skid scuff, the climb pulses, the squeak, the coyote
// walk off landing (land_noise_020 above), and the guard look up station.
await measure('skid noise', async () => {
  // A sprint skid stop on the tile run lane (the stick let go at a gallop) and a skid-turn (back held at a gallop).
  const st = await run('s_run_lane', [ev(0, sprintFwd()), ev(2.0, both(stop(), () => D.input('sprint', false)))], 2.8, { rest: true, camera: false });
  const a = st.noises.filter((e) => e.kind === 'skid');
  V.noise_skid_stop = a.length === 1 ? a[0].radius : a.length > 1 ? `x${a.length}` : null;
  const tu = await run('s_run_lane', [ev(0, sprintFwd()), ev(1.5, back())], 2.3, { rest: true, camera: false });
  const b = tu.noises.filter((e) => e.kind === 'skid');
  V.noise_skid_turn = b.length === 1 ? b[0].radius : b.length > 1 ? `x${b.length}` : null;
  // A walk stop never scuffs.
  const wk = await run('s_run_lane', [ev(0, fwd()), ev(1.5, stop())], 2.0, { camera: false });
  detail.skid = { stop: a.map((e) => [r4(e.t - st.t0), r4(e.radius), e.surface]), turn: b.map((e) => [r4(e.t - tu.t0), r4(e.radius), e.surface]), walkStop: wk.noises.filter((e) => e.kind === 'skid').length };
  if (detail.skid.walkStop > 0) V.noise_skid_stop = `walk stop scuffed x${detail.skid.walkStop}`;
});
await measure('climb noise', async () => {
  // Up the pole for 2.5 s: the grab, then one 0.5 m pulse per second of climbing.
  const r = await run('s_pole', [ev(0, fwd())], 3.2, { camera: false });
  const c = r.noises.filter((e) => e.kind === 'climb');
  const start = r.modes.find((m) => m.to === 'climb');
  const pulses = start ? c.filter((e) => e.t > start.t + 0.05) : [];
  const gaps = pulses.slice(1).map((e, i) => e.t - pulses[i].t);
  V.noise_climb = c.length > 0 ? Math.max(...c.map((e) => e.radius)) : null;
  V.noise_climb_every = gaps.length > 0 ? gaps.reduce((x, y) => x + y, 0) / gaps.length : pulses.length === 1 && start ? pulses[0].t - start.t : null;
  detail.climbNoise = { at: c.map((e) => [r4(e.t - r.t0), r4(e.radius)]), start: start ? r4(start.t - r.t0) : null };
});
await measure('squeak noise', async () => {
  const r = await run('s_run_lane', [ev(0.1, () => D.input('squeak', true)), ev(0.2, () => D.input('squeak', false))], 0.6, { camera: false });
  const q = r.noises.find((e) => e.kind === 'squeak');
  V.noise_squeak = q ? q.radius : null;
});
await measure('look up', async () => {
  // TECH.md "Look up check": the cook (spawned on his spot, facing the shelf, setup like a respawn) and the rat on the
  // middle of the 2.1 m steel shelf 1.0 m in front of him in full light. 5 s: his meter stays 0 (the rat is 31 degrees above
  // his eyes, over his 20 degree band). Then a full jump on the shelf (a metal landing from 0.5 m): within 0.6 s he looks
  // up (band 70 above, head 20 degrees or more up) and his meter fills.
  release();
  clearInput();
  D.timeScale(1);
  D.region('aiRemove', { id: 'lookup_cook' });
  if (!D.region('aiSpawn', { spec: { id: 'lookup_cook', archetype: 'night_cook', at: 'cook_spot', route: [] } })) throw new Error('could not spawn the cook');
  try {
    if (!D.respawn('s_look_up')) throw new Error('no anchor s_look_up');
    await holdAt(hold().t + DT);
    if (!D.respawn('s_look_up')) throw new Error('no anchor s_look_up');
    await holdAt(hold().t + 0.3);
    const cook = () => D.region('aiState', { id: 'lookup_cook' })[0];
    const t0 = hold().t;
    let meterMax = 0;
    const blind = new Set();
    for (let k = 1; k <= 50; k++) {
      await holdAt(t0 + k * 0.1);
      const c = cook();
      meterMax = Math.max(meterMax, c.meter);
      blind.add(c.blind);
    }
    const light = D.region('lightAt');
    const before = cook();
    D.region('moveMetrics', { start: true });
    const tj = hold().t;
    D.input('jump', true);
    const trace = [];
    let tUp = null;
    let meterAfter = 0;
    let meterBump = null;
    for (let k = 1; k <= Math.round(4.0 / DT); k++) {
      await holdAt(tj + k * DT);
      if (k === Math.round(0.3 / DT)) D.input('jump', false);
      const c = cook();
      meterAfter = Math.max(meterAfter, c.meter);
      if (tUp === null && c.headPitch >= 20 && c.band.up >= 70) tUp = hold().t;
      if (k % 6 === 0) trace.push([r4(hold().t - tj), c.state, c.meter, c.headPitch, c.band.up, c.blind]);
      if (meterBump === null && c.meter > 0 && c.blind === 'seen') meterBump = { t: hold().t, meter: c.meter };
    }
    const m = D.region('moveMetrics', { stop: true });
    const land = m.noises.find((e) => e.kind === 'land');
    const after = cook();
    const rat = player();
    V.look_up_meter_still = meterMax;
    V.gaze_band = meterMax === 0 && blind.has('out_of_band') && blind.size === 1;
    V.look_up_time = land && tUp !== null ? Math.max(0, tUp - land.t) : null;
    V.look_up_head_pitch = trace.length > 0 ? Math.max(...trace.map((x) => x[3])) : null;
    V.guards_look_up = !!land && tUp !== null && tUp - land.t <= 0.6 + 1e-6 && after.lookUp.at !== null;
    // His meter fills: past the bump the landing noise gave it, from seeing the rat (not only the noise).
    V.look_up_check = V.gaze_band === true && V.guards_look_up === true && meterBump !== null && meterAfter > meterBump.meter + 0.05;
    detail.lookUp = {
      light, rat: rat ? rat.pos.map(r4) : null, before: { meter: before.meter, blind: before.blind, band: before.band, headPitch: before.headPitch },
      landing: land ? { t: r4(land.t - tj), radius: r4(land.radius), surface: land.surface } : null,
      lookedUpAt: tUp === null ? null : r4(tUp - tj), meterAfter: r4(meterAfter), meterBump: meterBump ? { t: r4(meterBump.t - tj), meter: meterBump.meter } : null, after: { state: after.state, meter: after.meter, band: after.band, headPitch: after.headPitch }, trace,
    };
  } finally {
    clearInput();
    D.region('aiRemove', { id: 'lookup_cook' });
    release();
  }
});

// ---- Ledges 0.10, 0.14, 0.18 m above the full jump apex: grab or not, the pull up time and the shimmy (P2-109).
// Built and tuned on Weighty (the default, its numbers are the rows); Balanced and Snappy are measured the same way and
// reported in detail.ledges (every traversal number is the same in every preset).
/** One preset's ledge rows into `O`: walk at the ledge, full jump, forward held (grab, then the auto pull up). */
async function ledgeRows(O, det, o = {}) {
  const walk = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? V.walk_top_speed : 0.9;
  const tj = Math.max(0.05, (0.45 - 0.2) / walk);
  const runUp = [ev(0, fwd()), ev(tj, jump(true)), ev(tj + 0.28, jump(false))];
  let tGrab = null;
  for (const id of ['010', '014', '018']) {
    const r = await run(`s_ledge_${id}`, runUp, 2.5, o);
    O[`ledge_grab_${id}`] = r.modes.some((m) => m.to === 'hang');
    const grab = r.modes.find((m) => m.to === 'hang');
    if (grab && id === '010') tGrab = grab.t - r.t0;
    if (grab && O.reach_stretch === undefined) {
      // The back stretches as the paws catch the edge: the most extended summed spine pitch just after the grab (deg).
      const sp = r.samples.filter((s) => s.t >= grab.t - 1e-6 && s.t <= grab.t + 0.2 && typeof s.spine === 'number').map((s) => s.spine);
      if (sp.length > 0) O.reach_stretch = -Math.min(...sp);
    }
    const up = r.modes.find((m) => m.reason === 'pull_up');
    const done = up ? r.modes.find((m) => m.reason === 'mantle_done' && m.t > up.t) : null;
    if (up && done && O.pull_up_time === undefined) O.pull_up_time = done.t - up.t;
    det[id] = { grab: !!grab, top: r4(Math.max(...r.samples.map((x) => x.feet[1]))), modes: r.modes.map((m) => `${r4(m.t - r.t0)} ${m.to}:${m.reason}`) };
  }
  if (tGrab === null) return;
  // Shimmy: the same grab at 0.10, the stick let go (no pull up), then held right: the hang's speed along the edge over
  // 0.5 s once it is under way (the 0.6 m ledge leaves about 0.25 m each way).
  const sh = await run('s_ledge_010', [...runUp, ev(tGrab + 0.03, stop()), ev(tGrab + 0.2, () => D.input('move', [1, 0]))], tGrab + 1.0, { camera: false });
  const win = sh.samples.filter((x) => x.mode === 'hang' && x.t > sh.t0 + tGrab + 0.3 && x.t < sh.t0 + tGrab + 0.8);
  const a = win[0];
  const b = win[win.length - 1];
  O.shimmy_speed = a && b && b.t > a.t ? Math.hypot(b.feet[0] - a.feet[0], b.feet[2] - a.feet[2]) / (b.t - a.t) : null;
  det.shimmy = { samples: win.length, held: sh.modes.every((m) => m.to !== 'mantle' && m.reason !== 'let_go') };
}
await measure('ledges', async () => {
  const det = (detail.ledges = { [DEFAULT_PRESET]: {} });
  await ledgeRows(V, det[DEFAULT_PRESET]);
  detail.spine = detail.spine || {};
  detail.spine.reachStretch = V.reach_stretch;
  for (const name of ['weighty', 'balanced', 'snappy']) {
    if (name === DEFAULT_PRESET) continue;
    if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
    const O = {};
    det[name] = {};
    try {
      await ledgeRows(O, det[name], { camera: false });
    } finally {
      D.region('movePreset', { name: DEFAULT_PRESET });
    }
    det[name].rows = { ledge_grab_010: O.ledge_grab_010, ledge_grab_014: O.ledge_grab_014, ledge_grab_018: O.ledge_grab_018, pull_up_time: r4(O.pull_up_time), shimmy_speed: r4(O.shimmy_speed) };
  }
  det[DEFAULT_PRESET].rows = { ledge_grab_010: V.ledge_grab_010, ledge_grab_014: V.ledge_grab_014, ledge_grab_018: V.ledge_grab_018, pull_up_time: r4(V.pull_up_time), shimmy_speed: r4(V.shimmy_speed) };
});

// ---- Wall kick and chimney (P3-002, TECH.md "Traversal": Wall kick, Chimney; "Stealth balance": the kick's noise). The
// move_course single wall (face z 4.4, metal plate) and the chimney (inner faces x -1.5 and -1.05, 1.2 m tall). The runs
// steer step by step on exact holds: jump is pressed on the step the player reports a kickable touch
// (`state().player.wallTouch`, released for one step first when still down), the way a player presses at the wall. Built
// and tuned on Weighty (the default, its numbers are the rows); Balanced and Snappy run the same and are reported in
// detail.wallKick (the kick is the same in every preset).
const SINGLE_WALL_Z = 4.4;
const CHIMNEY_AT = { x0: -1.5, x1: -1.05, top: 1.2 };
/** Respawn on `anchor`, settle on held steps, start the probe, then call `each(player, t)` before every step until it returns true or `end` s pass. */
async function stepRun(anchor, each, end, o = {}) {
  release();
  clearInput();
  D.timeScale(o.scale ?? 4);
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  await holdAt(hold().t + DT);
  D.respawn(anchor);
  await holdAt(hold().t + 0.5);
  const t0 = hold().t;
  D.region('moveMetrics', { start: true });
  while (hold().t < t0 + end - 1e-9) {
    if (each(player(), hold().t - t0)) break;
    await holdAt(hold().t + DT);
  }
  const r = D.region('moveMetrics', { stop: true });
  clearInput();
  release();
  return r;
}
/**
 * The jump button for one run: `set(v)` presses or lets go; `kick(p)` presses on a kickable touch (letting go for one
 * step first when the button is still down: a press needs a released step before it) and returns true on the press.
 * Off a wall it leaves the button as it is (a held take off stays a full jump).
 */
function jumpButton() {
  let down = false;
  const set = (v) => {
    down = v;
    D.input('jump', v);
  };
  const kick = (p) => {
    if (p.mode === 'air' && p.wallTouch !== null && p.wallTouch !== undefined) {
      if (down) {
        set(false);
        return false;
      }
      set(true);
      return true;
    }
    return false;
  };
  return { set, kick, down: () => down };
}
/** The stick that moves the rat along world direction w (x, z) with the current move reference yaw. */
function stickToward(w) {
  const c = D.region('cameraYaw');
  const f = [Math.sin(c), Math.cos(c)];
  const rt = [-Math.cos(c), Math.sin(c)];
  return [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]];
}
const kicksOf = (r) => r.modes.filter((m) => m.reason === 'wall_kick');
/** The sample of the step before a mode change (its take off point). */
const before = (r, m) => r.samples.filter((x) => x.t < m.t - 1e-6).pop();
async function wallKickRows(O, det, o = {}) {
  // One kick: a walk at the single wall, a full jump 0.2 m short of it, the kick on the touch, then everything let go.
  const j1 = jumpButton();
  let jumped = false;
  let kicked = false;
  const r1 = await stepRun('s_single_wall', (p) => {
    if (!jumped) {
      D.input('move', [0, 1]);
      if (p.mode === 'ground' && SINGLE_WALL_Z - p.pos[2] <= 0.2) {
        j1.set(true);
        jumped = true;
      }
      return false;
    }
    if (!kicked) {
      if (j1.kick(p)) {
        kicked = true;
        D.input('move', [0, 0]);
      }
      return false;
    }
    if (j1.down()) j1.set(false);
    return p.mode === 'ground' && p.grounded;
  }, 2.5, o);
  const k = kicksOf(r1)[0];
  const at = k ? before(r1, k) : null;
  const after = k ? r1.samples.filter((x) => x.t > k.t - 1e-6) : [];
  const land = after.find((x) => x.grounded);
  O.wall_kick_gain = at && after.length ? Math.max(...after.map((x) => x.feet[1])) - at.feet[1] : null;
  O.wall_kick_land = land ? SINGLE_WALL_Z - land.feet[2] : null;
  const kn = k ? r1.noises.find((e) => e.kind === 'jump' && Math.abs(e.t - k.t) <= DT * 1.5) : null;
  O.noise_wall_kick = kn ? kn.radius : null;
  det.kick = { from: at ? r4(at.feet[1]) : null, top: after.length ? r4(Math.max(...after.map((x) => x.feet[1]))) : null, land: land ? land.feet.map(r4) : null, noise: kn ? { r: r4(kn.radius), surface: kn.surface } : null, modes: r1.modes.map((m) => `${r4(m.t - r1.t0)} ${m.to}:${m.reason}`) };

  // A single wall again and again: the stick held into it, a jump on every landing and a kick on every touch, 5 kicks.
  const j5 = jumpButton();
  let presses = 0;
  let after5 = 0;
  const r5 = await stepRun('s_single_wall', (p) => {
    D.input('move', [0, 1]);
    // Five presses on a touch (each one a kick), then 1 s more for the last flight.
    if (presses >= 5) {
      if (j5.down()) j5.set(false);
      after5 += DT;
      return after5 >= 1;
    }
    // On the floor: walk back at the wall and jump 0.2 m short of it (a fresh press), as for the first kick.
    if (p.mode === 'ground' && p.grounded) j5.set(SINGLE_WALL_Z - p.pos[2] <= 0.2 && !j5.down());
    else if (j5.kick(p)) presses++;
    return false;
  }, 14, o);
  const ks = kicksOf(r5);
  const first = ks[0] ? before(r5, ks[0]) : null;
  const top5 = first ? Math.max(...r5.samples.filter((x) => x.t >= first.t).map((x) => x.feet[1])) : null;
  O.wall_kick_single = first && ks.length >= 5 ? top5 - first.feet[1] : null;
  // Kicks in one air time (between two landings): never more than one off a single wall.
  let perAir = 0;
  let run = 0;
  for (const m of r5.modes) {
    if (m.reason === 'wall_kick') perAir = Math.max(perAir, ++run);
    else if (m.to === 'ground') run = 0;
  }
  det.single = { kicks: ks.length, perAir, from: first ? r4(first.feet[1]) : null, top: r4(top5), kickHeights: ks.map((m) => r4(before(r5, m)?.feet[1])) };

  // The chimney: a walk at the +x wall (the stick's left with the camera behind the rat facing +z) and a full jump 0.12 m
  // short of it, then kicks on every touch until the feet reach the top (1.2 m). `held`: after each kick the stick is held
  // toward the next wall (else let go).
  const chimney = async (held) => {
    let up = false;
    let top = 0;
    const jc = jumpButton();
    const r = await stepRun('s_chimney', (p) => {
      top = Math.max(top, p.pos[1]);
      if (top >= CHIMNEY_AT.top - 1e-6) return true;
      if (!up) {
        D.input('move', [-1, 0]);
        if (p.mode === 'ground' && CHIMNEY_AT.x1 - p.pos[0] <= 0.12 + 0.032) {
          jc.set(true);
          up = true;
        }
        return false;
      }
      jc.kick(p);
      // Held: toward the wall the rat is flying at (it faces away from the one it kicked off).
      D.input('move', held ? stickToward([Math.sin(p.yaw) >= 0 ? 1 : -1, 0]) : [0, 0]);
      return false;
    }, 4, o);
    const ks2 = kicksOf(r);
    const reach = r.samples.find((x) => x.feet[1] >= CHIMNEY_AT.top - 1e-6);
    const n = reach ? ks2.filter((m) => m.t <= reach.t + 1e-6).length : null;
    return { kicks: n, heights: ks2.map((m) => r4(before(r, m)?.feet[1])), top: r4(Math.max(...r.samples.map((x) => x.feet[1]))), floor: r.modes.filter((m) => m.reason.startsWith('land')).map((m) => r4(m.t - r.t0)), modes: r.modes.map((m) => `${r4(m.t - r.t0)} ${m.to}:${m.reason}`) };
  };
  const cl = await chimney(false);
  O.chimney_kicks = cl.kicks;
  det.chimney = cl;
  // With the stick held across (the default preset only, to keep the scenario's run time down).
  if (o.held !== false) det.chimneyHeld = await chimney(true);
}
await measure('wall kick', async () => {
  const det = (detail.wallKick = { [DEFAULT_PRESET]: {} });
  await wallKickRows(V, det[DEFAULT_PRESET], { camera: false });
  const keys = ['wall_kick_gain', 'wall_kick_land', 'wall_kick_single', 'chimney_kicks', 'noise_wall_kick'];
  for (const name of ['weighty', 'balanced', 'snappy']) {
    if (name === DEFAULT_PRESET) continue;
    if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
    const O = {};
    det[name] = {};
    try {
      await wallKickRows(O, det[name], { camera: false, held: false });
    } finally {
      D.region('movePreset', { name: DEFAULT_PRESET });
    }
    det[name].rows = Object.fromEntries(keys.map((k) => [k, r4(O[k])]));
  }
  det[DEFAULT_PRESET].rows = Object.fromEntries(keys.map((k) => [k, r4(V[k])]));
});

// ---- Balance lines (P2-061, TECH.md "Traversal", Balance line): the wire, the slack rope, the chopstick bridge and the
// pipe on move_course, each 4 m. Built and tuned on Weighty (the default, its numbers are the rows); Balanced and Snappy
// run the same and are reported in detail.balance (every traversal number is the same in every preset). Runs start on the
// line itself (`on_<id>`: a respawn there is balancing), except the walk on from the start platform (`s_wire`).
const LINE_IDS = ['wire', 'rope', 'chopstick', 'pipe'];
/** SURFACE_INFO loudness of the wire's metal (src/systems/noise.ts): a footstep there is 1.4 x the tile one. */
const METAL_LOUD = 1.4;
/** Mean speed along +x (the lines run east) of the balance samples in [t0 + a, t0 + b] (m/s). */
function lineSpeed(r, a, b) {
  const w = r.samples.filter((s) => s.mode === 'balance' && s.t >= r.t0 + a - 1e-6 && s.t <= r.t0 + b + 1e-6);
  const p = w[0];
  const q = w[w.length - 1];
  return p && q && q.t > p.t ? (q.feet[0] - p.feet[0]) / (q.t - p.t) : null;
}
async function balanceRows(O, det, o = {}) {
  const diag = () => D.input('move', [Math.SQRT1_2, Math.SQRT1_2]);
  // 4 m end to end on every line, the stick held 45 degrees right of it: never off the line until its far end.
  let all = true;
  det.lines = {};
  for (const id of LINE_IDS) {
    const r = await run(`on_${id}`, [ev(0, diag)], 6.5, o);
    const s0 = r.samples[0];
    const on = r.samples.filter((s) => s.mode === 'balance');
    const last = on[on.length - 1];
    const end = r.modes.find((m) => m.reason === 'balance_end');
    const off = r.modes.find((m) => m.from === 'balance' && m.reason !== 'balance_end');
    const dist = last && s0 ? last.feet[0] - s0.feet[0] : 0;
    const low = on.length > 0 ? Math.min(...on.map((s) => s.feet[1] - s0.feet[1])) : null;
    const ok = !!s0 && s0.mode === 'balance' && !off && !!end && dist >= 3.9;
    all = all && ok;
    det.lines[id] = { ok, dist: r4(dist), end: !!end, off: off ? off.reason : null, low: r4(low), speed: r4(lineSpeed(r, 1.0, 3.0)) };
  }
  O.balance_no_fall = all;
  // Speeds along the wire, the stick straight along it (mean over 1.0 to 2.5 s, past the speed up).
  const walk = await run('on_wire', [ev(0, fwd())], 2.6, o);
  O.balance_walk_speed = lineSpeed(walk, 1.0, 2.5);
  const sprint = await run('on_wire', [ev(0, sprintFwd())], 2.6, { ...o, rest: true });
  O.balance_sprint_speed = lineSpeed(sprint, 1.0, 2.5);
  // P2-061 attempt 2: galloping on the wire the tail trails out behind and low (it whipped up like a pole): the largest
  // |pitch| of the drawn tail, base to tip in the body frame, over 1.0 to 2.5 s.
  const sp = sprint.samples.filter((s) => s.mode === 'balance' && s.t >= sprint.t0 + 1.0 - 1e-6 && s.t <= sprint.t0 + 2.5 + 1e-6 && typeof s.tailPitch === 'number');
  O.balance_sprint_tail_pitch = sp.length > 0 ? Math.max(...sp.map((s) => Math.abs(s.tailPitch))) : null;
  det.sprintTail = sp.length > 0 ? { max: r4(O.balance_sprint_tail_pitch), mean: r4(sp.reduce((a, s) => a + s.tailPitch, 0) / sp.length), samples: sp.length } : null;
  const sneak = await run('on_wire', [ev(0, both(() => D.input('sneak', true), fwd()))], 2.6, o);
  O.balance_sneak_speed = lineSpeed(sneak, 1.0, 2.5);
  // Steps on the wire: half a footstep (on metal, against the run lane's walking step on tile).
  const steps = walk.noises.filter((e) => e.kind === 'step');
  const tileStep = typeof V.step_noise_walk === 'number' && V.step_noise_walk > 0 ? V.step_noise_walk : 1.4;
  O.balance_step_noise = steps.length > 0 ? steps.reduce((a, e) => a + e.radius, 0) / steps.length / (tileStep * METAL_LOUD) : null;
  // Walked on from the start platform, the stick along the wire.
  const on = await run('s_wire', [ev(0, fwd())], 1.5, o);
  O.balance_walk_on = on.modes.some((m) => m.from === 'ground' && m.to === 'balance') && on.samples[on.samples.length - 1].mode === 'balance';
  // The stick 90 degrees across (right, +z) after 1 s on the wire: off to the right within 0.6 s, a landing that does no harm.
  const st = await run('on_wire', [ev(0, fwd()), ev(1.0, () => D.input('move', [1, 0])), ev(1.65, stop())], 2.8, { ...o, camera: false });
  const offAt = st.modes.find((m) => m.reason === 'balance_off');
  const landing = st.summary.landings[st.summary.landings.length - 1] || null;
  const endS = st.samples[st.samples.length - 1];
  const wireZ = st.samples[0].feet[2];
  const offFor = offAt ? offAt.t - (st.t0 + 1.0) : null;
  O.balance_step_off = !!offAt && offFor <= 0.6 + DT / 2 && !!landing && !['hard', 'knockout'].includes(landing.kind) && !(endS.stun > 0) && endS.feet[2] > wireZ + 0.05 && endS.mode === 'ground';
  det.stepOff = { after: r4(offFor), side: r4(endS.feet[2] - wireZ), landing: landing ? landing.kind : null, fall: landing ? r4(landing.fall) : null, stun: endS.stun, modes: st.modes.map((m) => `${r4(m.t - st.t0)} ${m.to}:${m.reason}`) };
  // A full jump from the wire while walking along it lands back on it.
  const j = await run('on_wire', [ev(0, fwd()), ev(0.8, jump(true)), ev(1.1, jump(false))], 2.2, o);
  const back = j.modes.findIndex((m) => m.reason === 'jump' && m.from === 'balance');
  O.balance_jump = back >= 0 && j.modes.slice(back + 1).some((m) => m.reason === 'balance_on') && !j.modes.some((m) => m.to === 'ground');
  det.jump = { apex: r4(j.summary.apex), modes: j.modes.map((m) => `${r4(m.t - j.t0)} ${m.to}:${m.reason}`) };
  // The slack rope sways sideways under the rat, 3 cm at most (the feet off the rope's still line).
  const rp = await run('on_rope', [ev(0, fwd())], 4.5, o);
  const rz = rp.samples[0].feet[2];
  const sw = rp.samples.filter((s) => s.mode === 'balance').map((s) => Math.abs(s.feet[2] - rz));
  O.balance_rope_sway = sw.length > 0 ? Math.max(...sw) : null;
  // The lean and the tail against it on the wire, the stick 45 degrees right (mean over 1.5 to 3.0 s).
  const ln = await run('on_wire', [ev(0, diag)], 3.0, o);
  const w = ln.samples.filter((s) => s.mode === 'balance' && s.t >= ln.t0 + 1.5 - 1e-6 && typeof s.roll === 'number');
  const roll = w.length > 0 ? w.reduce((a, s) => a + s.roll, 0) / w.length : null;
  const tail = w.length > 0 ? w.reduce((a, s) => a + s.tailSide, 0) / w.length : null;
  O.balance_lean = roll === null ? null : Math.abs(roll);
  // Opposite sides: + when the tail swings away from the lean (tail side deg, + left; lean deg, + left).
  O.balance_tail_counter = roll === null || tail === null ? null : -Math.sign(roll) * tail;
  det.lean = { roll: r4(roll), tail: r4(tail), samples: w.length };
}
await measure('balance', async () => {
  const det = (detail.balance = { [DEFAULT_PRESET]: {} });
  await balanceRows(V, det[DEFAULT_PRESET]);
  const keys = ['balance_no_fall', 'balance_walk_speed', 'balance_sprint_speed', 'balance_sneak_speed', 'balance_step_noise', 'balance_walk_on', 'balance_step_off', 'balance_jump', 'balance_rope_sway', 'balance_lean', 'balance_tail_counter', 'balance_sprint_tail_pitch'];
  const rows = (O) => Object.fromEntries(keys.map((k) => [k, r4(O[k])]));
  for (const name of ['weighty', 'balanced', 'snappy']) {
    if (name === DEFAULT_PRESET) continue;
    if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
    const O = {};
    det[name] = {};
    try {
      await balanceRows(O, det[name], { camera: false });
    } finally {
      D.region('movePreset', { name: DEFAULT_PRESET });
    }
    det[name].rows = rows(O);
  }
  det[DEFAULT_PRESET].rows = rows(V);
});

// ---- Sniff: standing still, the rat sniffs now and then with its back arched.
await measure('sniff', async () => {
  const r = await run('s_run_lane', [], 4.5, { scale: 2 });
  const sp = r.samples.filter((s) => typeof s.spine === 'number').map((s) => s.spine);
  detail.spine = detail.spine || {};
  detail.spine.sniffArch = sp.length > 0 ? r4(Math.max(...sp) - sp[0]) : null;
  detail.sniff = sp.length > 0 ? { still: sp[0], max: Math.max(...sp) } : null;
});

// ---- Climbing (P2-062, TECH.md "Traversal": Pole climb, Towel and wall climb). The 1.2 m steel pole (move_course
// layout.ts POLE, radius 12 mm), the broom handle leaning on its cabinet and the towel down the 0.9 m counter. Built on
// Weighty (the default, its numbers are the rows); Balanced and Snappy run the same and are reported in detail.climb
// (every traversal number is the same in every preset).
const POLE_AT = { x: -0.2, z: 6.6, top: 1.2, r: 0.012 };
/** Mean speed (m/s) of the climbing samples in [a, b] (absolute sim times): `axis` 1 is up (vertical), 0 sideways (x). */
function climbSpeed(r, a, b, axis = 1) {
  const w = r.samples.filter((s) => s.mode === 'climb' && s.t >= a - 1e-6 && s.t <= b + 1e-6);
  const p = w[0];
  const q = w[w.length - 1];
  return p && q && q.t > p.t ? (q.feet[axis] - p.feet[axis]) / (q.t - p.t) : null;
}
/** Angle of the feet round the pole's axis (rad, unwrapped over the samples). */
function poleTurn(r, a, b) {
  const w = r.samples.filter((s) => s.mode === 'climb' && s.t >= a - 1e-6 && s.t <= b + 1e-6);
  if (w.length < 2) return null;
  let total = 0;
  let prev = Math.atan2(w[0].feet[0] - POLE_AT.x, w[0].feet[2] - POLE_AT.z);
  for (const s of w.slice(1)) {
    const ang = Math.atan2(s.feet[0] - POLE_AT.x, s.feet[2] - POLE_AT.z);
    total += Math.atan2(Math.sin(ang - prev), Math.cos(ang - prev));
    prev = ang;
  }
  return Math.abs(total) / (w[w.length - 1].t - w[0].t);
}
async function climbRows(O, det, o = {}) {
  const startOf = (r) => r.modes.find((m) => m.to === 'climb') || null;
  // The pole, forward held from 0.25 m south of it: the climb's start to the feet at its top (1.2 m), and the up speed.
  const up = await run('s_pole', [ev(0, fwd())], 3.4, o);
  const st = startOf(up);
  const top = st ? up.samples.find((x) => x.t > st.t && x.mode === 'climb' && x.feet[1] >= POLE_AT.top - 0.005) : null;
  O.pole_climb_time = st && top ? top.t - st.t : null;
  O.climb_up_speed = st ? climbSpeed(up, st.t + 0.3, st.t + 1.5) : null;
  det.pole = { start: st ? r4(st.t - up.t0) : null, top: top ? r4(top.t - up.t0) : null, from: st ? r4(up.samples.find((x) => x.t >= st.t)?.feet[1]) : null };
  // Down (back held) and the sneak slide, from about 0.7 m up.
  const dn = await run('s_pole', [ev(0, fwd()), ev(1.6, back())], 2.5, o);
  O.climb_down_speed = startOf(dn) ? -climbSpeed(dn, dn.t0 + 1.7, dn.t0 + 2.4) : null;
  const sl = await run('s_pole', [ev(0, fwd()), ev(1.6, both(stop(), () => D.input('sneak', true)))], 2.05, o);
  O.climb_slide_speed = startOf(sl) ? -climbSpeed(sl, sl.t0 + 1.65, sl.t0 + 2.0) : null;
  // The sprint climb (rested, sprint held from the start).
  const sp = await run('s_pole', [ev(0, sprintFwd())], 2.0, { ...o, rest: true });
  const sps = startOf(sp);
  O.climb_sprint_speed = sps ? climbSpeed(sp, sps.t + 0.2, sps.t + 1.0) : null;
  det.sprint = { stamina: sp.samples.length ? r4(sp.samples[sp.samples.length - 1].stamina) : null };
  // Round the pole: up for 1.0 s, then right held.
  const ci = await run('s_pole', [ev(0, fwd()), ev(1.0, () => D.input('move', [1, 0]))], 2.0, o);
  O.pole_circle_rate = startOf(ci) ? poleTurn(ci, ci.t0 + 1.15, ci.t0 + 1.9) : null;
  // Jump off from about 0.1 m up (0.2 s after the climb starts): out along the back, 0.2 m up, landing 0.3 to 0.45 m out.
  const t1 = st ? st.t - up.t0 : 0.4;
  const jo = await run('s_pole', [ev(0, fwd()), ev(t1 + 0.2, both(stop(), jump(true))), ev(t1 + 0.3, jump(false))], t1 + 1.3, { ...o, camera: false });
  const off = jo.modes.find((m) => m.reason === 'climb_jump');
  // The take off: the last climbing sample, the step before the mode change (that step's sample is already in the air).
  const s0 = off ? jo.samples.filter((x) => x.t < off.t - 1e-6).pop() : null;
  const air = off ? jo.samples.filter((x) => x.t > off.t) : [];
  const land = air.find((x) => x.grounded) || null;
  O.pole_jump_out = s0 && land ? Math.hypot(land.feet[0] - s0.feet[0], land.feet[2] - s0.feet[2]) : null;
  O.pole_jump_up = s0 && air.length ? Math.max(...air.map((x) => x.feet[1])) - s0.feet[1] : null;
  // Out where the arc comes back down through the take off height (TECH.md: 0.35 m out), between the two samples.
  const k = s0 ? air.findIndex((x, i) => i > 0 && x.feet[1] <= s0.feet[1] && air[i - 1].feet[1] > s0.feet[1]) : -1;
  let level = null;
  if (k > 0) {
    const a = air[k - 1];
    const b = air[k];
    const u = (a.feet[1] - s0.feet[1]) / (a.feet[1] - b.feet[1]);
    level = Math.hypot(a.feet[0] + (b.feet[0] - a.feet[0]) * u - s0.feet[0], a.feet[2] + (b.feet[2] - a.feet[2]) * u - s0.feet[2]);
  }
  det.jumpOff = { from: r4(s0 ? s0.feet[1] : null), level: r4(level), land: land ? land.feet.map(r4) : null, modes: jo.modes.map((m) => `${r4(m.t - jo.t0)} ${m.to}:${m.reason}`) };
  // Grab from the air: a run at the pole from 0.75 m, jumping 0.45 m short of it (by position, so every preset jumps from
  // the same place): caught in the air within 0.065 m of its surface.
  release();
  clearInput();
  D.timeScale(o.scale ?? 4);
  if (!D.respawn('s_pole_runup')) throw new Error('no anchor s_pole_runup');
  await holdAt(hold().t + DT);
  D.respawn('s_pole_runup');
  await holdAt(hold().t + 0.5);
  const g0 = hold().t;
  D.region('moveMetrics', { start: true });
  D.input('move', [0, 1]);
  let jumped = -1;
  while (hold().t < g0 + 2.5) {
    await holdAt(hold().t + DT);
    const p = player();
    const gap = Math.hypot(p.pos[0] - POLE_AT.x, p.pos[2] - POLE_AT.z) - POLE_AT.r;
    if (jumped < 0 && gap <= 0.45) {
      D.input('jump', true);
      jumped = hold().t;
    }
    if (jumped >= 0 && hold().t >= jumped + 0.3) D.input('jump', false);
    if (p.mode === 'climb') break;
  }
  const gr = D.region('moveMetrics', { stop: true });
  clearInput();
  release();
  const grab = gr.modes.find((m) => m.to === 'climb');
  const before = grab ? gr.samples.filter((x) => x.t < grab.t - 1e-6).pop() : null;
  O.climb_air_grab = !!grab && grab.from === 'air';
  det.airGrab = { from: grab ? grab.from : null, gap: before ? r4(Math.hypot(before.feet[0] - POLE_AT.x, before.feet[2] - POLE_AT.z) - POLE_AT.r) : null, y: before ? r4(before.feet[1]) : null };
  // The broom handle: hopped onto over its head, climbed and over the top onto its 1.4 m cabinet.
  const br = await run('s_broom', [ev(0, fwd())], 3.5, o);
  const bs = startOf(br);
  const bTop = br.samples.find((x) => x.grounded && x.feet[1] >= 1.39);
  O.broom_climb = !!bs && !!bTop && br.modes.some((m) => m.reason === 'mantle_done');
  O.broom_up_speed = bs ? climbSpeed(br, bs.t + 0.3, bs.t + 1.5) / Math.cos(Math.atan2(0.32, 1.29)) : null;
  det.broom = { start: bs ? r4(bs.t - br.t0) : null, top: bTop ? r4(bTop.t - br.t0) : null, modes: br.modes.map((m) => `${r4(m.t - br.t0)} ${m.to}:${m.reason}`) };
  // The towel: floor to the counter top, and sideways along it (0.5 s up, then right held).
  const tw = await run('s_towel', [ev(0, fwd())], 4.0, o);
  const ts = startOf(tw);
  const tTop = tw.samples.find((x) => x.grounded && x.feet[1] >= 0.89);
  O.towel_climb_time = ts && tTop ? tTop.t - ts.t : null;
  O.towel_up_speed = ts ? climbSpeed(tw, ts.t + 0.3, ts.t + 1.2) : null;
  det.towel = { climbed: !!ts, onTop: !!tTop, start: ts ? r4(ts.t - tw.t0) : null, top: tTop ? r4(tTop.t - tw.t0) : null };
  const tsd = await run('s_towel', [ev(0, fwd()), ev(1.0, () => D.input('move', [1, 0]))], 1.6, o);
  O.climb_side_speed = startOf(tsd) ? Math.abs(climbSpeed(tsd, tsd.t0 + 1.05, tsd.t0 + 1.4, 0)) : null;
}
/** Climb rows out of range on any preset (P2-062: the same in every preset, so every preset is judged). */
const climbFails = [];
const CLIMB_KEYS = ['pole_climb_time', 'towel_climb_time', 'climb_up_speed', 'towel_up_speed', 'broom_up_speed', 'climb_down_speed', 'climb_slide_speed', 'climb_sprint_speed', 'climb_side_speed', 'pole_circle_rate', 'pole_jump_out', 'pole_jump_up', 'climb_air_grab', 'broom_climb'];
await measure('climb', async () => {
  const det = (detail.climb = { [DEFAULT_PRESET]: {} });
  await climbRows(V, det[DEFAULT_PRESET]);
  const rows = (O) => Object.fromEntries(CLIMB_KEYS.map((k) => [k, r4(O[k])]));
  for (const name of ['weighty', 'balanced', 'snappy']) {
    if (name === DEFAULT_PRESET) continue;
    if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
    const O = {};
    det[name] = {};
    try {
      await climbRows(O, det[name], { camera: false });
    } finally {
      D.region('movePreset', { name: DEFAULT_PRESET });
    }
    det[name].rows = rows(O);
  }
  det[DEFAULT_PRESET].rows = rows(V);
  // Every preset holds the climb rows (TECH.md: traversal is the same in every preset).
  const T2 = Object.fromEntries(T.rows.filter((r) => CLIMB_KEYS.includes(r.measure)).map((r) => [r.measure, r]));
  for (const name of ['weighty', 'balanced', 'snappy']) {
    for (const k of CLIMB_KEYS) {
      const row = T2[k];
      const v = det[name].rows[k];
      if (!row || !row.enforced) continue;
      const ok = row.range ? typeof v === 'number' && v >= row.range[0] - 1e-9 && v <= row.range[1] + 1e-9 : v === row.expect;
      if (!ok) climbFails.push(`${row.id} on ${name} = ${JSON.stringify(v)} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : JSON.stringify(row.expect)})`);
    }
  }
});

// ---- Cord swing (P2-063, TECH.md "Traversal", Cord swing): the 0.6 m cord from the 1.5 m beam over the 1.8 m gap. Built
// and tuned on Weighty (the default, its numbers are the rows); Balanced and Snappy run the same and are reported in
// detail.swing. The arc, decay, climb and release runs start hanging on the cord (`region('swing', {cord})`: a stage, like a
// respawn); the pump is the stick along the swing (forward while it swings forward, back while it swings back), read
// from the read only `region('swing')` each step. The grab run jumps at the cord from deck A with debug input only.
const CORD_ID = 'course_cord';
const swingNow = () => D.region('swing').swing;
/** Respawn on deck A, settle, then hang on the cord (`stage`), start the probe and call `each(swing, player, t)` before every step. */
async function swingRun(stage, each, end, o = {}) {
  release();
  clearInput();
  D.timeScale(o.scale ?? 4);
  if (!D.respawn('s_cord')) throw new Error('no anchor s_cord');
  await holdAt(hold().t + 0.3);
  if (stage) D.region('swing', { cord: CORD_ID, yaw: Math.PI / 2, ...stage });
  await holdAt(hold().t + DT);
  const t0 = hold().t;
  D.region('moveMetrics', { start: true });
  while (hold().t < t0 + end - 1e-9) {
    if (each(swingNow(), player(), hold().t - t0)) break;
    await holdAt(hold().t + DT);
  }
  const r = D.region('moveMetrics', { stop: true });
  clearInput();
  release();
  return r;
}
/** The stick that pumps: along the swing's way (forward from still). */
const pumpStick = (sw) => D.input('move', stickToward([Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega), 0]));
async function swingRows(O, det) {
  // From hanging still: pump for 3.0 s, the arc reached; then let go of the stick for 4.0 s, the arc left.
  let reach60 = null;
  let arc3 = null;
  let arcLeft = null;
  const trace = [];
  await swingRun({ theta: 0, omega: 0 }, (sw, p, t) => {
    if (!sw) return true;
    if (t <= 3.0 + DT / 2) {
      if (reach60 === null && sw.arc >= 60) reach60 = t;
      arc3 = Math.max(arc3 ?? 0, sw.arc);
      pumpStick(sw);
    } else D.input('move', [0, 0]);
    // The arc every 0.5 s (30 steps).
    if (Math.round(t / DT) % 30 === 0) trace.push([r4(t), r4(sw.arc)]);
    if (t >= 7.0 - DT / 2) {
      arcLeft = sw.arc;
      return true;
    }
    return false;
  }, 7.2);
  O.cord_arc = arc3;
  O.cord_decay = arcLeft;
  det.arc = { reach60: r4(reach60), at3s: r4(arc3), after4s: r4(arcLeft), trace };
  // The release: pump to the full arc (3.5 s), then jump at the forward peak (the swing turning back) with the stick let go;
  // where the feet land, measured from the pivot along the swing (+x). The double jump is there after the release.
  let pressed = null;
  let lastW = 0;
  let airJ = null;
  let at = null;
  const rl = await swingRun({ theta: 0, omega: 0 }, (sw, p, t) => {
    if (pressed === null) {
      if (!sw) return true;
      if (t < 3.5) {
        pumpStick(sw);
        lastW = sw.omega;
        return false;
      }
      if (lastW > 0 && sw.omega <= 0 && sw.theta > 0) {
        D.input('move', [0, 0]);
        D.input('jump', true);
        pressed = t;
        at = { theta: sw.theta, arc: sw.arc };
        return false;
      }
      pumpStick(sw);
      lastW = sw.omega;
      return false;
    }
    if (airJ === null && p.mode === 'air') airJ = p.airJumps;
    if (t > pressed + 0.15) D.input('jump', false);
    return p.mode === 'ground' && p.grounded;
  }, 6.0);
  const off = rl.modes.find((m) => m.reason === 'swing_jump');
  const land = off ? rl.samples.find((x) => x.t > off.t && x.grounded) : null;
  const PIVOT_X = 3.4;
  O.cord_release_land = land ? land.feet[0] - PIVOT_X : null;
  O.cord_double_jump = off ? airJ === 1 : null;
  const s0 = off ? rl.samples.filter((x) => x.t < off.t - 1e-6).pop() : null;
  const a1 = off ? rl.samples.find((x) => x.t > off.t + 1e-6) : null;
  det.release = { at: at ? { theta: r4(at.theta), arc: r4(at.arc) } : null, from: s0 ? s0.feet.map(r4) : null, vel: a1 ? a1.vel.map(r4) : null, land: land ? land.feet.map(r4) : null, kind: rl.summary.landings.map((l) => l.kind), modes: rl.modes.map((m) => `${r4(m.t - rl.t0)} ${m.to}:${m.reason}`) };
  // Climbing the cord: sprint held from a grip of 0.45 m for 0.5 s.
  let d0 = null;
  let d1 = null;
  await swingRun({ theta: 0, omega: 0, d: 0.45 }, (sw, p, t) => {
    if (!sw) return true;
    if (d0 === null) {
      d0 = sw.d;
      D.input('sprint', true);
    }
    if (t >= 0.5 - DT / 2) {
      d1 = sw.d;
      return true;
    }
    return false;
  }, 0.6);
  O.cord_climb_speed = d0 !== null && d1 !== null ? (d0 - d1) / 0.5 : null;
  // The grab: a sprint from deck A and a full jump 0.1 m short of its edge, at the cord; the creak on the grab.
  let jumped = false;
  const gr = await stepRun('s_cord', (p) => {
    D.input('sprint', true);
    D.input('move', [0, 1]);
    if (!jumped && p.mode === 'ground' && p.pos[0] >= 2.7) {
      D.input('jump', true);
      jumped = true;
    }
    return p.mode === 'swing';
  }, 2.0, { camera: false });
  const g = gr.modes.find((m) => m.reason === 'swing_grab');
  O.cord_grab = g !== undefined && g !== null;
  const cr = g ? gr.noises.find((e) => e.kind === 'climb' && Math.abs(e.t - g.t) <= DT * 1.5) : null;
  O.noise_cord_creak = cr ? cr.radius : null;
  det.grab = { at: g ? r4(g.t - gr.t0) : null, feet: g ? (gr.samples.filter((x) => x.t < g.t - 1e-6).pop()?.feet ?? []).map(r4) : null, creak: cr ? r4(cr.radius) : null, swing: swingNow() };
}
const SWING_KEYS = ['cord_arc', 'cord_decay', 'cord_release_land', 'cord_double_jump', 'cord_climb_speed', 'cord_grab', 'noise_cord_creak'];
await measure('swing', async () => {
  const det = (detail.swing = { [DEFAULT_PRESET]: {} });
  await swingRows(V, det[DEFAULT_PRESET]);
  const rows = (O) => Object.fromEntries(SWING_KEYS.map((k) => [k, r4(O[k])]));
  for (const name of ['weighty', 'balanced', 'snappy']) {
    if (name === DEFAULT_PRESET) continue;
    if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
    const O = {};
    det[name] = {};
    try {
      await swingRows(O, det[name]);
    } finally {
      D.region('movePreset', { name: DEFAULT_PRESET });
    }
    det[name].rows = rows(O);
  }
  det[DEFAULT_PRESET].rows = rows(V);
});

// ---- Thread-Line (P3-017, GAME.md "Chapter 2 systems", TECH.md "Traversal" Thread-Line): the hook station (two hooks
// over a 2.5 m gap between 0.6 m decks, the rat on deck A facing them) and the 4 m zip line from a 1.2 m platform. Built and
// tuned on Weighty (the default, its numbers are the rows); Balanced and Snappy run the same and are reported in
// detail.thread. The gadget is a stage (`region('gadget', {owned, equipped})` sets the save: setup, like a respawn); every
// move is debug input only, the numbers come from the probe and the read only `region('gadget')` and `region('swing')`.
const gadgetNow = () => D.region('gadget');
const giveThread = (on) => D.region('gadget', on ? { owned: ['thread_line'], equipped: 'thread_line' } : { owned: [], equipped: null });
const HOOK_DECK_B = 2.9;
const ZIP_LINE = { from: [8.55, 1.72, 5.66], to: [8.55, 1.02, 9.65] };
const zipLineY = (z) => ZIP_LINE.from[1] + ((ZIP_LINE.to[1] - ZIP_LINE.from[1]) * (z - ZIP_LINE.from[2])) / (ZIP_LINE.to[2] - ZIP_LINE.from[2]);
async function threadRows(O, det) {
  // Locked: without the gadget, on deck A facing the hooks, a press does nothing and no hook prompt shows.
  giveThread(false);
  let lockAim = false;
  let lockFocus = false;
  const lk = await stepRun('s_hook', (p, t) => {
    D.input('gadget', t < 0.1);
    if (gadgetNow().aim) lockAim = true;
    if (typeof p.focus === 'string' && p.focus.startsWith('hook:')) lockFocus = true;
    return false;
  }, 0.6, { camera: false });
  O.thread_locked = !lockAim && !lockFocus && lk.modes.length === 0 && player().mode === 'ground';
  det.locked = { aim: lockAim, focus: lockFocus, modes: lk.modes.map((m) => `${m.to}:${m.reason}`) };
  giveThread(true);
  // The hook: the prompt shows over hook A (the near one), a press fires the line; on the hook the stick pumps for 2.0 s,
  // then jump at the next forward peak with the stick let go. Where the feet land, from deck B's near edge (+z).
  let pressT = null;
  let prompt = null;
  let held = null;
  let grabT = null;
  let lastW = 0;
  let released = null;
  let at = null;
  const hr = await stepRun('s_hook', (p, t) => {
    if (pressT === null) {
      prompt = { aim: gadgetNow().aim, focus: p.focus };
      D.input('gadget', true);
      pressT = t;
      return false;
    }
    if (t > pressT + 0.05) D.input('gadget', false);
    const sw = swingNow();
    if (released === null) {
      if (!sw) return false;
      if (grabT === null) {
        grabT = t;
        held = gadgetNow().holding;
      }
      if (t - grabT < 2.0 || !(lastW > 0 && sw.omega <= 0 && sw.theta > 0)) {
        D.input('move', stickToward([0, Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega)]));
        lastW = sw.omega;
        return false;
      }
      D.input('move', [0, 0]);
      D.input('jump', true);
      released = t;
      at = { theta: sw.theta, arc: sw.arc };
      return false;
    }
    if (t > released + 0.15) D.input('jump', false);
    return p.mode === 'ground' && p.grounded;
  }, 8.0, { camera: false });
  const grab = hr.modes.find((m) => m.reason === 'hook_grab');
  const off = hr.modes.find((m) => m.reason === 'swing_jump');
  const land = off ? hr.samples.find((x) => x.t > off.t && x.grounded) : null;
  O.hook_fire_time = grab && pressT !== null ? grab.t - hr.t0 - pressT : null;
  O.hook_line_length = held ? held.len : null;
  O.hook_prompt = !!(prompt && prompt.aim && prompt.aim.id === 'hook_a' && prompt.focus === 'hook:hook_a');
  O.hook_swing_land = land && land.feet[1] > 0.5 ? land.feet[2] - HOOK_DECK_B : null;
  const cr = grab ? hr.noises.find((e) => e.kind === 'climb' && Math.abs(e.t - grab.t) <= DT * 1.5) : null;
  O.noise_hook_creak = cr ? cr.radius : null;
  det.hook = { prompt, fire: r4(O.hook_fire_time), held, release: at ? { t: r4(released), theta: r4(at.theta), arc: r4(at.arc) } : null, land: land ? land.feet.map(r4) : null, kind: hr.summary.landings.map((l) => l.kind), modes: hr.modes.map((m) => `${r4(m.t - hr.t0)} ${m.to}:${m.reason}`) };
  // The zip line: on the platform under its high end, a press; the slide's top speed, how far the feet hang under the
  // line halfway down, the whirr, and the drop at the end with the speed.
  let top = 0;
  let hang = null;
  let zPress = null;
  const zr = await stepRun('s_zip', (p, t) => {
    if (zPress === null) {
      D.input('gadget', true);
      zPress = t;
      return false;
    }
    if (t > zPress + 0.05) D.input('gadget', false);
    const z = gadgetNow().zip;
    if (z) {
      top = Math.max(top, z.speed);
      if (hang === null && p.pos[2] >= (ZIP_LINE.from[2] + ZIP_LINE.to[2]) / 2) hang = zipLineY(p.pos[2]) - p.pos[1];
    }
    return p.mode === 'ground' && p.grounded && t > zPress + 0.5;
  }, 6.0, { camera: false });
  const zg = zr.modes.find((m) => m.reason === 'zip_grab');
  const ze = zr.modes.find((m) => m.reason === 'zip_end');
  O.zip_speed = zg && ze ? top : null;
  O.zip_hang = hang;
  const wh = zr.noises.filter((e) => e.kind === 'climb' && zg && e.t > zg.t + 1e-6);
  O.noise_zip_whirr = wh.length > 0 ? Math.max(...wh.map((e) => e.radius)) : null;
  const a1 = ze ? zr.samples.find((x) => x.t > ze.t + 1e-6) : null;
  det.zip = { top: r4(top), hang: r4(hang), whirrs: wh.length, drop: a1 ? { vel: a1.vel.map(r4), feet: a1.feet.map(r4) } : null, land: zr.summary.landings.map((l) => l.kind), modes: zr.modes.map((m) => `${r4(m.t - zr.t0)} ${m.to}:${m.reason}`) };
  giveThread(false);
}
const THREAD_KEYS = ['thread_locked', 'hook_prompt', 'hook_fire_time', 'hook_line_length', 'hook_swing_land', 'noise_hook_creak', 'zip_speed', 'zip_hang', 'noise_zip_whirr'];
await measure('thread', async () => {
  const det = (detail.thread = { [DEFAULT_PRESET]: {} });
  try {
    await threadRows(V, det[DEFAULT_PRESET]);
    const rows = (O) => Object.fromEntries(THREAD_KEYS.map((k) => [k, typeof O[k] === 'number' ? r4(O[k]) : O[k]]));
    for (const name of ['weighty', 'balanced', 'snappy']) {
      if (name === DEFAULT_PRESET) continue;
      if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
      const O = {};
      det[name] = {};
      try {
        await threadRows(O, det[name]);
      } finally {
        D.region('movePreset', { name: DEFAULT_PRESET });
      }
      det[name].rows = rows(O);
    }
    det[DEFAULT_PRESET].rows = rows(V);
  } finally {
    giveThread(false);
  }
});

// ---- Slides and spring launchers (P2-064, TECH.md "Traversal" Slide and Spring launcher): the 25 degree, 2 m gutter and
// rail from their 0.845 m start blocks (`s_gutter`, `s_rail`, facing down them), and the spoon launcher beside the 0.9 m
// counter (`s_launcher` 0.75 m south of the block's edge, `s_spoon_pad` standing in the bowl). Every move is debug input
// at fixed sim times (`run`), the ride read from the probe's samples: on the straight 25 degree slides the speed along the
// slide is the ground speed over cos 25 and the lean is the feet's x off the slide's line. Built and tuned on Weighty (the
// default, its numbers are the rows); Balanced and Snappy run the same and are reported in detail.slide.
const slideNow = () => D.region('slide');
const CI_NUM = D.region('courseInfo').numbers || {};
/** The spoon's pad (its middle on top, world m) and the slides' x and slope, from the course's own numbers. */
const SPOON_PAD = CI_NUM.spoonPad || [0.1, 0.0555, 11.715];
const SL = CI_NUM.SLIDES || { angle: (25 * Math.PI) / 180, gutter: { x: 6.2 }, rail: { x: 7.4 } };
const COS_SLIDE = Math.cos(SL.angle);
async function slideRows(O, det) {
  const walk = 1.1;
  const reason = (r, why) => r.modes.find((m) => m.reason === why) || null;
  const riding = (r) => r.samples.filter((x) => x.mode === 'slide');
  const along = (x) => x.speed / COS_SLIDE;
  // The walk entry ride: the time to 2.5 m/s, its top speed, the scrapes, the run out and that nothing lands.
  const g = await run('s_gutter', [ev(0, fwd())], 2.4, { camera: false });
  const on = reason(g, 'slide_on');
  const end = reason(g, 'slide_end');
  const ride = riding(g);
  const fast = on ? ride.find((x) => along(x) >= 2.5 - 1e-6) : null;
  O.slide_time_to_25 = on && fast ? fast.t - on.t : null;
  O.slide_top = ride.length > 0 ? Math.max(...ride.map(along)) : null;
  if (end) {
    const back = g.samples.find((x) => x.t > end.t + 1e-6 && x.mode === 'ground' && Math.abs(x.speed - walk) <= 0.1 * walk);
    O.slide_run_out = back ? back.t - end.t : null;
    const lands = g.modes.filter((m) => /^land/.test(m.reason) && on && m.t >= on.t - 1e-6 && m.t <= end.t + 0.6);
    const after = g.samples.filter((x) => x.t > end.t + 1e-6 && x.t <= end.t + 0.6);
    O.slide_run_out_safe = lands.length === 0 && after.length > 20 && after.every((x) => x.mode === 'ground' && !(x.stun > 0));
  } else O.slide_run_out = O.slide_run_out_safe = null;
  const sc = on && end ? g.noises.filter((e) => e.kind === 'skid' && e.surface === 'metal' && e.t >= on.t - 1e-6 && e.t <= end.t + 1e-6) : [];
  O.noise_slide = sc.length > 0 ? Math.max(...sc.map((e) => e.radius)) : null;
  const gaps = sc.slice(1).map((e, i) => e.t - sc[i].t).sort((x, y) => x - y);
  O.noise_slide_every = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : null;
  const onAt = on ? on.t - g.t0 : null;
  det.gutter = { onAt: r4(onAt), fast: r4(O.slide_time_to_25), top: r4(O.slide_top), runOut: r4(O.slide_run_out), scrapes: sc.length, every: r4(O.noise_slide_every), modes: g.modes.map((m) => `${r4(m.t - g.t0)} ${m.to}:${m.reason}`) };
  // Sneak brakes: pressed 0.4 s into the ride, the mean speed over the ride's last 0.25 s.
  const tOn = onAt ?? 0.35;
  const br = await run('s_gutter', [ev(0, fwd()), ev(tOn + 0.4, () => D.input('sneak', true))], 2.6, { camera: false });
  const brRide = riding(br);
  const last = brRide.length > 0 ? brRide[brRide.length - 1].t : null;
  const tail = last === null ? [] : brRide.filter((x) => x.t >= last - 0.25 + 1e-6);
  O.slide_brake = tail.length > 3 && last - br.t0 - tOn > 0.9 ? tail.reduce((acc, x) => acc + along(x), 0) / tail.length : null;
  det.brake = { sneakAt: r4(tOn + 0.4), end: r4(last === null ? null : last - br.t0), mean: r4(O.slide_brake), n: tail.length };
  // The lean: the stick across 0.1 s into the ride, the feet's rate off the line over 0.1 s while inside the channel.
  const ln = await run('s_gutter', [ev(0, fwd()), ev(tOn + 0.1, () => D.input('move', stickToward([-1, 0])))], tOn + 0.6, { camera: false });
  const lRide = riding(ln);
  const s0 = lRide.find((x) => x.t >= ln.t0 + tOn + 0.15 - 1e-6);
  const s1 = s0 ? lRide.find((x) => x.t >= s0.t + 0.1 - 1e-6) : null;
  O.slide_lean = s0 && s1 ? Math.abs(s1.feet[0] - s0.feet[0]) / (s1.t - s0.t) : null;
  det.lean = { from: s0 ? r4(s0.feet[0] - SL.gutter.x) : null, to: s1 ? r4(s1.feet[0] - SL.gutter.x) : null, most: lRide.length > 0 ? r4(Math.max(...lRide.map((x) => Math.abs(x.feet[0] - SL.gutter.x)))) : null };
  // The rail: rides it down with the stick held across from the catch; no lean, and a run out at the bottom.
  const rr = await run('s_rail', [ev(0, fwd()), ev(tOn + 0.05, () => D.input('move', stickToward([1, 0.3])))], 1.8, { camera: false });
  const rRide = riding(rr);
  O.slide_rail = !!reason(rr, 'slide_on') && !!reason(rr, 'slide_end');
  O.slide_rail_lean = rRide.length > 0 ? Math.max(...rRide.map((x) => Math.abs(x.feet[0] - SL.rail.x))) : null;
  det.rail = { modes: rr.modes.map((m) => `${r4(m.t - rr.t0)} ${m.to}:${m.reason}`), lean: r4(O.slide_rail_lean) };
  // Jump off at about 2.4 m/s (0.4 s into the ride): the horizontal speed kept 0.1 s after the take off; a second press
  // 0.2 s later is the double jump.
  const tj = tOn + 0.4;
  const jr = await run('s_gutter', [ev(0, fwd()), ev(tj, jump(true)), ev(tj + 0.15, jump(false)), ev(tj + 0.2, jump(true)), ev(tj + 0.3, jump(false))], tj + 0.7, { camera: false });
  const jm = jr.modes.find((m) => m.reason === 'jump' && m.from === 'slide') || null;
  const a1 = jm ? jr.samples.find((x) => x.t >= jm.t + 0.1 - 1e-6) : null;
  const b1 = jm ? before(jr, jm) : null;
  O.slide_jump_keep = a1 && b1 && b1.speed > 0.5 ? a1.speed / b1.speed : null;
  O.slide_double_jump = !!jm && jr.modes.some((m) => m.reason === 'double_jump' && m.t > jm.t);
  det.jump = { before: r4(b1 ? b1.speed : null), alongBefore: r4(b1 ? along(b1) : null), after: r4(a1 ? a1.speed : null), modes: jr.modes.map((m) => `${r4(m.t - jr.t0)} ${m.to}:${m.reason}`) };
}
async function launcherRows(O, det) {
  // From the bowl: a press with the stick let go: the apex over the pad, the throw, the boing's noise.
  const pr = await run('s_spoon_pad', [ev(0.1, jump(true)), ev(0.15, jump(false))], 1.4, { camera: false });
  const lm = pr.modes.find((m) => m.reason === 'launch');
  const air = lm ? pr.samples.filter((x) => x.t > lm.t - 1e-6) : [];
  const take = lm ? before(pr, lm) : null;
  O.launcher_apex = air.length > 0 ? Math.max(...air.map((x) => x.feet[1])) - SPOON_PAD[1] : null;
  // The throw: where the arc comes back down to the pad's height. The counter catches the throw first, so it is the flight
  // carried on from the last step before the landing (its fall gravity and the air drag, as the player's own step does).
  let cross = null;
  const landI = air.findIndex((x, k) => k > 0 && x.grounded);
  for (let i = 1; i < (landI > 0 ? landI : air.length); i++) {
    const p0 = air[i - 1];
    const p1 = air[i];
    if (p0.vel[1] < 0 && p0.feet[1] >= SPOON_PAD[1] && p1.feet[1] < SPOON_PAD[1]) {
      cross = p0.feet[2] + ((p1.feet[2] - p0.feet[2]) * (p0.feet[1] - SPOON_PAD[1])) / Math.max(1e-9, p0.feet[1] - p1.feet[1]);
      break;
    }
  }
  if (cross === null && landI > 1) {
    const q = air[landI - 1];
    let y = q.feet[1];
    let z = q.feet[2];
    let vy = q.vel[1];
    let vz = q.vel[2];
    for (let k = 0; k < 200 && y > SPOON_PAD[1]; k++) {
      vy -= (vy > 0 ? 10.8 : 40) * DT;
      vz = Math.max(0, vz - 1.2 * DT);
      const ny = y + vy * DT;
      const nz = z + vz * DT;
      if (ny < SPOON_PAD[1]) {
        cross = z + ((nz - z) * (y - SPOON_PAD[1])) / Math.max(1e-9, y - ny);
        break;
      }
      y = ny;
      z = nz;
    }
  }
  O.launcher_throw = cross !== null && take ? cross - take.feet[2] : null;
  const boing = lm ? pr.noises.find((e) => e.kind === 'jump' && Math.abs(e.t - lm.t) <= DT * 1.5) : null;
  O.noise_launcher = boing ? boing.radius : null;
  det.press = { apex: r4(O.launcher_apex), throw: r4(O.launcher_throw), boing: boing ? r4(boing.radius) : null, info: slideNow().lastLaunch, modes: pr.modes.map((m) => `${r4(m.t - pr.t0)} ${m.to}:${m.reason}`) };
  // The double jump after a throw: from the bowl, jump, then again 0.25 s later.
  const dr = await run('s_spoon_pad', [ev(0.1, jump(true)), ev(0.15, jump(false)), ev(0.35, jump(true)), ev(0.45, jump(false))], 0.8, { camera: false });
  O.launcher_double_jump = dr.modes.some((m) => m.reason === 'launch') && dr.modes.some((m) => m.reason === 'double_jump');
  // The landing: from s_launcher a walk at the spoon, a full jump 0.57 m short of the pad over the block and its weight,
  // the stick held at the counter: the spoon fires on the landing and the first landing after it is on the counter.
  const padZ = SPOON_PAD[2];
  let jumped = false;
  const first = await stepRun('s_launcher', (p) => {
    D.input('move', stickToward([0, 1]));
    if (!jumped && p.pos[2] >= padZ - 0.57) {
      D.input('jump', true);
      jumped = true;
    }
    return jumped && p.mode === 'ground' && p.grounded && p.pos[1] > 0.5;
  }, 3.0, { camera: false });
  const fm = first.modes.find((m) => m.reason === 'launch');
  O.launcher_land_fires = !!fm && fm.from === 'air';
  const landAfter = fm ? first.modes.find((m) => m.t > fm.t && /^land/.test(m.reason)) : null;
  const on = landAfter ? first.samples.find((x) => x.t >= landAfter.t - 1e-6) : null;
  O.launcher_counter = !!on && Math.abs(on.feet[1] - 0.9) < 0.01 && on.feet[2] > 12.2;
  det.land = { fire: fm ? r4(fm.t - first.t0) : null, fireFeet: fm ? (before(first, fm) || { feet: [] }).feet.map(r4) : null, landing: on ? on.feet.map(r4) : null, modes: first.modes.map((m) => `${r4(m.t - first.t0)} ${m.from}>${m.to}:${m.reason}`) };
  D.input('jump', false);
}
const SLIDE_KEYS = ['slide_time_to_25', 'slide_top', 'slide_brake', 'slide_lean', 'slide_rail_lean', 'slide_rail', 'slide_jump_keep', 'slide_double_jump', 'slide_run_out', 'slide_run_out_safe', 'noise_slide', 'noise_slide_every', 'launcher_apex', 'launcher_throw', 'launcher_land_fires', 'launcher_counter', 'launcher_double_jump', 'noise_launcher'];
await measure('slide', async () => {
  const det = (detail.slide = { [DEFAULT_PRESET]: {} });
  const all = async (O, d) => {
    await slideRows(O, d);
    await launcherRows(O, d);
  };
  await all(V, det[DEFAULT_PRESET]);
  const rows = (O) => Object.fromEntries(SLIDE_KEYS.map((k) => [k, typeof O[k] === 'number' ? r4(O[k]) : O[k]]));
  for (const name of ['weighty', 'balanced', 'snappy']) {
    if (name === DEFAULT_PRESET) continue;
    if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
    const O = {};
    det[name] = {};
    try {
      await all(O, det[name]);
    } finally {
      D.region('movePreset', { name: DEFAULT_PRESET });
    }
    det[name].rows = rows(O);
  }
  det[DEFAULT_PRESET].rows = rows(V);
});

// ---- Wet tiles (P4-004, GAME.md "Chapter 3 systems": Wet tiles): the move_course wet lane (`s_wet_lane`, facing east down
// 5.9 m of wet bath tile, a `wet: true` floor collider) and its 0.4 m landing block at the east end (`s_wet_drop`, facing
// west onto the lane). Every move is debug input at fixed sim times; the slip and the floor come from the probe's samples
// (`slip`, `wet`, `landSlide`), the splash from its noises (kind skid on surface water). Built on Weighty (the default).
const WET_TURN = { sharp: 150, soft: 60 };
async function wetRows(O, det) {
  const slips = (r) => {
    const out = [];
    let cur = null;
    for (const x of r.samples) {
      if (x.slip > 0 && !cur) cur = { from: x.t - DT, to: null };
      if (!(x.slip > 0) && cur) {
        cur.to = x.t - DT;
        out.push(cur);
        cur = null;
      }
    }
    if (cur) out.push(cur);
    return out;
  };
  const splashes = (r) => r.noises.filter((e) => e.kind === 'skid' && e.surface === 'water');
  // Walk 1.6 s, let go: the stop distance, no slip.
  const w = await run('s_wet_lane', [ev(0, fwd()), ev(1.6, stop())], 2.8, { camera: false });
  O.wet_walk_stop = w.summary.stopDistance;
  O.wet_walk_no_slip = slips(w).length === 0;
  const onWet = w.samples.filter((x) => x.mode === 'ground').every((x) => x.wet === true);
  // Gallop 1.6 s, let go: it slips (0.5 s, a 1.2 m splash) and stops 0.9 to 1.3 m on.
  const g = await run('s_wet_lane', [ev(0, sprintFwd()), ev(1.6, both(stop(), () => D.input('sprint', false)))], 3.4, { rest: true, camera: false });
  O.wet_sprint_stop = g.summary.stopDistance;
  const gs = slips(g);
  O.wet_slip_time = gs.length === 1 && gs[0].to !== null ? gs[0].to - gs[0].from : null;
  const sp = splashes(g);
  O.wet_slip_noise = sp.length === 1 ? sp[0].radius : null;
  // Sneak 1.4 s, let go: within 0.08 m, never a slip.
  const sn = await run('s_wet_lane', [ev(0, both(() => D.input('sneak', true), fwd())), ev(1.4, stop())], 2.0, { camera: false });
  O.wet_sneak_stop = sn.summary.stopDistance;
  O.wet_sneak_safe = slips(sn).length === 0 && splashes(sn).length === 0;
  // A turn at a gallop: the stick 150 degrees off the heading slips; 60 degrees does not.
  const turnRun = async (deg) => {
    const a = (deg * Math.PI) / 180;
    return run('s_wet_lane', [ev(0, sprintFwd()), ev(1.0, () => D.input('move', stickToward([Math.cos(a), Math.sin(a)])))], 1.8, { rest: true, camera: false });
  };
  const sharp = await turnRun(WET_TURN.sharp);
  const soft = await turnRun(WET_TURN.soft);
  const sharpSpeed = (sharp.samples.find((x) => x.t >= sharp.t0 + 1.0 - 1e-6) || {}).speed;
  O.wet_turn_slip = slips(sharp).length >= 1 && slips(soft).length === 0 && sharpSpeed >= 1.6;
  // Walked off the 0.4 m block onto the lane, the stick let go on the landing: the slide on (feet from the touch down to the stop).
  let landed = null;
  const ld = await stepRun('s_wet_drop', (p, t) => {
    if (landed === null && t > 0.1 && p.grounded && p.pos[1] < 0.05) {
      landed = t;
      D.input('move', [0, 0]);
    } else if (landed === null) D.input('move', [0, 1]);
    return landed !== null && t > landed + 1.2;
  }, 3.0, { camera: false });
  const lm = ld.modes.find((m) => m.from === 'air' && /^land/.test(m.reason) && m.t > ld.t0 + 0.05);
  const lAt = lm ? ld.samples.find((x) => x.t >= lm.t - 1e-6) : null;
  const lEnd = ld.samples[ld.samples.length - 1];
  O.wet_land_slide = lAt && lEnd ? Math.hypot(lEnd.feet[0] - lAt.feet[0], lEnd.feet[2] - lAt.feet[2]) : null;
  // Steps on wet tile: the walk's median step noise over the run lane's (dry tile) on the same walk.
  const dry = await run('s_run_lane', [ev(0, fwd()), ev(1.6, stop())], 2.0, { camera: false });
  const wm = w.summary.noise.step ? w.summary.noise.step.median : null;
  const dm = dry.summary.noise.step ? dry.summary.noise.step.median : null;
  O.wet_step_noise = wm && dm ? wm / dm : null;
  det.lane = {
    onWet,
    walk: { top: r4(w.summary.topSpeed), stop: r4(O.wet_walk_stop), stopTime: r4(w.summary.stopTime) },
    sprint: { top: r4(g.summary.topSpeed), stop: r4(O.wet_sprint_stop), stopTime: r4(g.summary.stopTime), slips: gs.map((x) => [r4(x.from - g.t0), x.to === null ? null : r4(x.to - g.t0)]), splash: sp.map((e) => [r4(e.t - g.t0), r4(e.radius)]) },
    sneak: { stop: r4(O.wet_sneak_stop) },
    turn: { sharp: { deg: WET_TURN.sharp, speed: r4(sharpSpeed), slips: slips(sharp).length }, soft: { deg: WET_TURN.soft, slips: slips(soft).length } },
    land: { at: lAt ? lAt.feet.map(r4) : null, end: lEnd ? lEnd.feet.map(r4) : null, slide: r4(O.wet_land_slide), fall: lm ? lm.reason : null },
    steps: { wet: r4(wm), dry: r4(dm) },
  };
}
const WET_KEYS = ['wet_walk_stop', 'wet_walk_no_slip', 'wet_sprint_stop', 'wet_slip_time', 'wet_slip_noise', 'wet_sneak_stop', 'wet_sneak_safe', 'wet_turn_slip', 'wet_land_slide', 'wet_step_noise'];
await measure('wet', async () => {
  const det = (detail.wet = { [DEFAULT_PRESET]: {} });
  await wetRows(V, det[DEFAULT_PRESET]);
  det[DEFAULT_PRESET].rows = Object.fromEntries(WET_KEYS.map((k) => [k, typeof V[k] === 'number' ? r4(V[k]) : V[k]]));
});

// ---- Swimming (P4-012, GAME.md "Chapter 3 systems": Swimming): the move_course swim pool (0.3 m of water; `s_swim_pool`
// floats on its lane facing west, 1.9 m of water to the 0.2 m west wall; the south wall is a 0.12 m edge 0.65 m away; a
// current runs east along the north wall, `s_swim_current`). Every move is debug input at fixed sim times; the speed, the
// stamina and the mode come from the probe's samples, the stroke noise from its noises (kind step on surface water), the
// tired paddle and the drown pips from the player state each step. Built on Weighty (the default).
async function swimRows(O, det) {
  const meanSpeed = (r, a, b) => {
    const xs = r.samples.filter((x) => x.t >= r.t0 + a - 1e-6 && x.t <= r.t0 + b + 1e-6 && x.mode === 'swim');
    return xs.length ? xs.reduce((m, x) => m + x.speed, 0) / xs.length : null;
  };
  const staminaAt = (r, t) => (r.samples.find((x) => x.t >= r.t0 + t - 1e-6) || {}).stamina;
  const west = () => () => D.input('move', stickToward([-1, 0]));
  // A: swim west 6 s: the speed (1.4 to 2.8 s), the drain (1 to 3 s), the strokes, and the 0.2 m west wall is no way out.
  const a = await run('s_swim_pool', [ev(0, west())], 6.0, { camera: false });
  O.swim_speed = meanSpeed(a, 1.4, 2.8);
  const s1 = staminaAt(a, 1.0);
  const s3 = staminaAt(a, 3.0);
  O.swim_drain = typeof s1 === 'number' && typeof s3 === 'number' ? ((s1 - s3) / 2) * 100 : null;
  const strokes = a.noises.filter((e) => e.kind === 'step' && e.surface === 'water');
  O.swim_stroke_noise = strokes.length ? strokes.map((e) => e.radius).sort((x, y) => x - y)[Math.floor(strokes.length / 2)] : null;
  const last = a.samples[a.samples.length - 1];
  O.swim_no_climb_high = a.samples.every((x) => x.mode === 'swim') && !!last && last.feet[0] < -7.94;
  // B: sprint west: the speed (1.0 to 2.0 s) and the drain.
  const b = await run('s_swim_pool', [ev(0, both(() => D.input('sprint', true), west()))], 2.2, { camera: false });
  O.swim_sprint = meanSpeed(b, 1.0, 2.0);
  const b1 = staminaAt(b, 1.0);
  const b2 = staminaAt(b, 2.0);
  O.swim_sprint_drain = typeof b1 === 'number' && typeof b2 === 'number' ? (b1 - b2) * 100 : null;
  // C: swim south into the 0.12 m glass edge: the climb out (mantle, reason swim_out), then standing on its coping.
  const c = await run('s_swim_pool', [ev(0, () => D.input('move', stickToward([0, -1]))), ev(1.6, stop())], 2.6, { camera: false });
  const out = c.modes.find((m) => m.from === 'swim' && m.to === 'mantle' && m.reason === 'swim_out');
  const cEnd = c.samples[c.samples.length - 1];
  O.swim_climb_out_low = !!out && !!cEnd && cEnd.mode === 'ground' && Math.abs(cEnd.feet[1] - 0.42) < 0.01;
  // D: a jump pressed in the water does nothing (still swimming, still at the float height).
  const d = await run('s_swim_pool', [ev(0.3, jump(true)), ev(0.4, jump(false))], 1.2, { camera: false });
  const ys = d.samples.map((x) => x.feet[1]);
  O.swim_no_jump = d.samples.every((x) => x.mode === 'swim') && Math.max(...ys) - Math.min(...ys) < 0.004;
  // E: still in the current along the north wall: carried east at its 0.3 m/s (1.2 to 2.0 s).
  const e = await run('s_swim_current', [], 2.2, { camera: false });
  O.swim_current = meanSpeed(e, 1.2, 2.0);
  // F: tread water until the bar is empty (16.7 s), then swim west: the tired paddle and the pips (one 2 s after empty).
  let zeroAt = null;
  let pipAt = null;
  let pips0 = null;
  const f = await stepRun('s_swim_pool', (p, t) => {
    if (pips0 === null) pips0 = p.health ? p.health.pips : null;
    if (zeroAt === null && p.stamina <= 1e-6) zeroAt = t;
    if (pipAt === null && p.health && pips0 !== null && p.health.pips < pips0) pipAt = t;
    if (t >= 17.4) D.input('move', stickToward([-1, 0]));
    return t >= 19.8;
  }, 20.0, { camera: false });
  O.swim_tired_speed = meanSpeed(f, 18.6, 19.6);
  O.swim_pip_time = zeroAt !== null && pipAt !== null ? pipAt - zeroAt : null;
  D.region('health', { refill: true });
  det.pool = {
    swim: { speed: r4(O.swim_speed), drain: r4(O.swim_drain), strokes: strokes.length, stroke: r4(O.swim_stroke_noise), end: last ? last.feet.map(r4) : null, modes: [...new Set(a.samples.map((x) => x.mode))] },
    sprint: { speed: r4(O.swim_sprint), drain: r4(O.swim_sprint_drain) },
    climbOut: { at: out ? r4(out.t - c.t0) : null, end: cEnd ? cEnd.feet.map(r4) : null, mode: cEnd ? cEnd.mode : null },
    jump: { modes: [...new Set(d.samples.map((x) => x.mode))], yRange: r4(Math.max(...ys) - Math.min(...ys)) },
    current: { speed: r4(O.swim_current) },
    tired: { zeroAt: r4(zeroAt), pipAt: r4(pipAt), speed: r4(O.swim_tired_speed) },
  };
}
const SWIM_KEYS = ['swim_speed', 'swim_sprint', 'swim_drain', 'swim_sprint_drain', 'swim_climb_out_low', 'swim_no_climb_high', 'swim_no_jump', 'swim_stroke_noise', 'swim_current', 'swim_tired_speed', 'swim_pip_time'];
await measure('swim', async () => {
  const det = (detail.swim = { [DEFAULT_PRESET]: {} });
  await swimRows(V, det[DEFAULT_PRESET]);
  det[DEFAULT_PRESET].rows = Object.fromEntries(SWIM_KEYS.map((k) => [k, typeof V[k] === 'number' ? r4(V[k]) : V[k]]));
});

// ---- Combat (P3-013, GAME.md "Chapter 2 systems" Dodge, Bite, Lunge; TECH.md "Combat"): the sparring corner on the
// open south east floor: open floor facing west (`s_spar_open`), the sack 0.2 m ahead (`s_spar`), 1.3 m ahead
// (`s_spar_lunge`), 2.45 m ahead (`s_spar_run`). Every press is debug input; the act and the sack's hits come from the
// read only `region('combat')` (its `reset` clears the sack's log: setup), staged damage through `region('damage')`.
// Built on Weighty (the default, its numbers are the rows); Balanced and Snappy run the same into detail.combat.
const combatNow = () => D.region('combat');
const combatAct = () => (combatNow().player || {}).act;
const sparDummy = () => (combatNow().targets || []).find((t) => t.id === 'spar_dummy') || null;
const clearCombat = () => {
  D.input('dodge', false);
  D.input('attack', false);
};
/** One press: down on this step, up a step later (the run's callback lets go). */
function presser() {
  const at = {};
  return {
    press(name, t) {
      D.input(name, true);
      at[name] = t;
    },
    tick(t) {
      for (const [name, t0] of Object.entries(at)) if (t > t0 + 1e-6) {
        D.input(name, false);
        delete at[name];
      }
    },
  };
}
async function combatRows(O, det) {
  D.region('health', { refill: true });
  // Dodge with no stick on open floor: distance (east, straight back), time, stamina and the scuffle.
  {
    const k = presser();
    let x0 = null;
    let st0 = null;
    let st1 = null;
    let tStart = null;
    let tEnd = null;
    let x1 = null;
    let lat = null;
    const r = await stepRun('s_spar_open', (p, t) => {
      k.tick(t);
      const act = combatAct();
      if (x0 === null) {
        x0 = p.pos[0];
        lat = p.pos[2];
        st0 = p.stamina;
        k.press('dodge', t);
        return false;
      }
      if (tStart === null && act === 'dodge') {
        tStart = t;
        st1 = p.stamina;
      }
      if (tStart !== null && act !== 'dodge') {
        tEnd = t;
        x1 = p.pos[0];
        lat = p.pos[2] - lat;
        return true;
      }
      return false;
    }, 1.5, { camera: false });
    clearCombat();
    O.dodge_distance = x1 !== null ? x1 - x0 : null;
    O.dodge_time = tStart !== null && tEnd !== null ? tEnd - tStart : null;
    O.dodge_stamina = st1 !== null ? st0 - st1 : null;
    const sc = r.noises.find((e) => e.kind === 'scuffle');
    O.noise_dodge = sc ? sc.radius : null;
    det.dodge = { distance: r4(O.dodge_distance), sideways: r4(lat), time: r4(O.dodge_time), stamina: r4(O.dodge_stamina), noise: sc ? { radius: r4(sc.radius), surface: sc.surface } : null };
  }
  // The invulnerable window: a staged hit 0.2 s into one roll is dodged, one 0.3 s into another lands.
  {
    const lost = {};
    for (const at of [0.2, 0.3]) {
      D.region('health', { refill: true });
      const k = presser();
      let pressed = false;
      let done = false;
      await stepRun('s_spar_open', (p, t) => {
        k.tick(t);
        if (!pressed) {
          k.press('dodge', t);
          pressed = true;
          return false;
        }
        const c = combatNow().player;
        if (!done && c.act === 'dodge' && c.t >= at - 1e-6) {
          lost[at] = D.region('damage', { n: 1, source: 'test_bite' }).lost;
          done = true;
        }
        return done;
      }, 1.0, { camera: false });
      clearCombat();
    }
    D.region('health', { refill: true });
    O.dodge_invulnerable = lost[0.2] === 0 && lost[0.3] === 1;
    det.invulnerable = { at020: lost[0.2], at030: lost[0.3] };
  }
  // The lunge window: attack 0.29 s and 0.31 s after a roll ends (the press is read on the next step).
  {
    const got = {};
    for (const delay of [0.29, 0.31]) {
      const k = presser();
      let tEnd = null;
      let seen = false;
      let pressT = null;
      await stepRun('s_spar_open', (p, t) => {
        k.tick(t);
        const act = combatAct();
        if (!seen && tEnd === null && act !== 'dodge' && pressT === null) {
          k.press('dodge', t);
          pressT = -1;
          return false;
        }
        if (act === 'dodge') seen = true;
        if (seen && tEnd === null && act !== 'dodge') tEnd = t;
        if (tEnd !== null && pressT === -1 && t >= tEnd + delay - DT - 1e-6) {
          k.press('attack', t);
          pressT = t;
          return false;
        }
        if (pressT !== null && pressT >= 0 && t > pressT + 1e-6) {
          got[delay] = { act, after: r4(pressT + DT - tEnd) };
          return true;
        }
        return false;
      }, 2.0, { camera: false });
      clearCombat();
    }
    O.lunge_window = !!(got[0.29] && got[0.31] && got[0.29].act === 'lunge' && got[0.31].act === 'bite');
    det.window = got;
  }
  // A missed lunge over open floor (a dodge, then attack 0.1 s after it ends): the dash, its stamina, the opening.
  {
    const k = presser();
    let tEnd = null;
    let seen = false;
    let pressT = null;
    let x0 = null;
    let st0 = null;
    let st1 = null;
    let missT = null;
    let missX = null;
    let doneT = null;
    let started = false;
    await stepRun('s_spar_open', (p, t) => {
      k.tick(t);
      const c = combatNow().player;
      if (!seen && pressT === null && tEnd === null && c.act === 'none' && x0 === null) {
        k.press('dodge', t);
        x0 = 0;
        return false;
      }
      if (c.act === 'dodge') seen = true;
      if (seen && tEnd === null && c.act !== 'dodge') tEnd = t;
      if (tEnd !== null && pressT === null && t >= tEnd + 0.1 - 1e-6) {
        x0 = p.pos[0];
        st0 = p.stamina;
        k.press('attack', t);
        pressT = t;
        return false;
      }
      if (pressT !== null && !started && c.act === 'lunge') {
        started = true;
        st1 = p.stamina;
      }
      if (started && missT === null && c.act === 'recover' && c.missed) {
        missT = t;
        missX = p.pos[0];
      }
      if (missT !== null && doneT === null && c.act === 'none') {
        doneT = t;
        return true;
      }
      return false;
    }, 3.0, { camera: false });
    clearCombat();
    O.lunge_reach = missX !== null ? x0 - missX : null;
    O.lunge_stamina = st1 !== null ? st0 - st1 : null;
    O.lunge_miss_recover = missT !== null && doneT !== null ? doneT - missT : null;
    det.miss = { reach: r4(O.lunge_reach), stamina: r4(O.lunge_stamina), recover: r4(O.lunge_miss_recover) };
  }
  // The bite: the sack 0.2 m ahead takes one bite of 1 with a 0.4 s stagger.
  {
    const k = presser();
    let pressed = false;
    await stepRun('s_spar', (p, t) => {
      k.tick(t);
      if (!pressed) {
        D.region('combat', { reset: true });
        k.press('attack', t);
        pressed = true;
      }
      return false;
    }, 0.6, { camera: false });
    clearCombat();
    const d = sparDummy();
    O.bite_hit = !!(d && d.hits === 1 && d.damage === 1 && d.last && d.last.kind === 'bite' && Math.abs(d.last.stagger - 0.4) < 1e-6);
    det.bite = d ? { hits: d.hits, damage: d.damage, last: d.last } : null;
  }
  // The lunge at the sack: 1.3 m from it, the stick forward and a dodge (0.6 m toward it), attack as the roll ends.
  {
    const k = presser();
    let phase = 0;
    let seen = false;
    await stepRun('s_spar_lunge', (p, t) => {
      k.tick(t);
      const act = combatAct();
      if (phase === 0) {
        D.region('combat', { reset: true });
        D.input('move', stickToward([0, 1]));
        k.press('dodge', t);
        phase = 1;
        return false;
      }
      if (phase === 1) {
        D.input('move', [0, 0]);
        if (act === 'dodge') seen = true;
        if (seen && act !== 'dodge') {
          k.press('attack', t);
          phase = 2;
        }
        return false;
      }
      return false;
    }, 1.6, { camera: false });
    clearCombat();
    const d = sparDummy();
    O.lunge_hit = !!(d && d.hits === 1 && d.damage === 2 && d.last && d.last.kind === 'lunge' && d.last.knock > 1);
    det.lungeHit = d ? { hits: d.hits, damage: d.damage, last: d.last } : null;
  }
  // The gallop lunge: a sprint at the sack from 2.45 m, attack once over 1.9 m/s and within 0.85 m of it.
  {
    const k = presser();
    let prev = null;
    let pressAt = null;
    let act1 = null;
    let dz = null;
    await stepRun('s_spar_run', (p, t) => {
      k.tick(t);
      const d = sparDummy();
      if (prev === null) {
        D.region('combat', { reset: true });
        D.input('sprint', true);
        D.input('move', stickToward([0, 1]));
        prev = p.pos;
        return false;
      }
      const speed = Math.hypot(p.pos[0] - prev[0], p.pos[2] - prev[2]) / DT;
      prev = p.pos;
      dz = d ? d.body.pos[2] - p.pos[2] : null;
      if (pressAt === null && dz !== null && ((speed >= 1.9 && dz <= 0.85) || dz <= 0.45)) {
        k.press('attack', t);
        pressAt = { t: r4(t), speed: r4(speed), dz: r4(dz) };
        return false;
      }
      if (pressAt !== null && act1 === null && t > pressAt.t + 1e-6) {
        act1 = combatAct();
        D.input('sprint', false);
        D.input('move', [0, 0]);
      }
      return false;
    }, 2.5, { camera: false });
    clearCombat();
    const d = sparDummy();
    O.lunge_gallop = act1 === 'lunge' && pressAt !== null && pressAt.speed >= 1.9 && !!(d && d.last && d.last.kind === 'lunge');
    det.gallop = { press: pressAt, act: act1, dummy: d ? { hits: d.hits, damage: d.damage, kind: d.last ? d.last.kind : null } : null };
  }
  D.region('health', { refill: true });
}
const COMBAT_KEYS = ['dodge_distance', 'dodge_time', 'dodge_invulnerable', 'dodge_stamina', 'noise_dodge', 'bite_hit', 'lunge_window', 'lunge_reach', 'lunge_stamina', 'lunge_hit', 'lunge_gallop', 'lunge_miss_recover'];
await measure('combat', async () => {
  const det = (detail.combat = { [DEFAULT_PRESET]: {} });
  const rows = (O) => Object.fromEntries(COMBAT_KEYS.map((k) => [k, typeof O[k] === 'number' ? r4(O[k]) : O[k]]));
  try {
    await combatRows(V, det[DEFAULT_PRESET]);
    for (const name of ['weighty', 'balanced', 'snappy']) {
      if (name === DEFAULT_PRESET) continue;
      if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
      const O = {};
      det[name] = {};
      try {
        await combatRows(O, det[name]);
      } finally {
        D.region('movePreset', { name: DEFAULT_PRESET });
      }
      det[name].rows = rows(O);
    }
    det[DEFAULT_PRESET].rows = rows(V);
  } finally {
    clearCombat();
    D.region('health', { refill: true });
  }
});

// ---- Camera follow (P2-059, TECH.md "Camera (platformer follow)", Anmol 2026-10-09). No look input anywhere here but
// the look nudge: the 90 degree offset is set with the debug aim (`cameraAim keep` moves only the target yaw, never the
// move reference).
const DEG = 180 / Math.PI;
const wrap = (a) => {
  let x = (a + Math.PI) % (Math.PI * 2);
  if (x < 0) x += Math.PI * 2;
  return x - Math.PI;
};
const camYawNow = () => D.region('cameraInfo').camYaw;
const aimBy = (d) => () => D.region('cameraAim', { yaw: D.region('cameraInfo').yaw + d, keep: true });
const setFollow = (m) => D.region('cameraSettings', { follow: m });
/** Offset (deg) of the visible camera yaw from behind the rat's movement at sample s. */
const offsetDeg = (s) => (s && typeof s.heading === 'number' ? Math.abs(wrap(s.camYaw - s.heading)) * DEG : null);
/** The same for the target yaw (what the follow swings; the 90 degree aim sets it exactly). */
const targetOffsetDeg = (s) => (s && typeof s.heading === 'number' ? Math.abs(wrap(s.camTarget - s.heading)) * DEG : null);
/** Range (deg) of the rat's heading over the samples in [t0, t1] (sim seconds after the run start). */
const headingRange = (r, t0, t1) => {
  const hs = r.samples.filter((s) => s.t >= r.t0 + t0 - 1e-6 && s.t <= r.t0 + t1 + 1e-6 && typeof s.heading === 'number').map((s) => s.heading);
  if (hs.length < 2) return null;
  const d = hs.map((h) => wrap(h - hs[0]) * DEG);
  return Math.max(...d) - Math.min(...d);
};
/** Largest change of the visible camera yaw (deg) between two steps, from the first step after `from` s where the offset is under 5 degrees, up to `to` s. */
const settledJitter = (r, from, to) => {
  const xs = r.samples.filter((s) => s.t > r.t0 + from + 1e-6 && s.t <= r.t0 + to + 1e-6);
  const i0 = xs.findIndex((s) => offsetDeg(s) !== null && offsetDeg(s) < 5);
  if (i0 < 0) return null;
  let worst = 0;
  for (let i = i0 + 1; i < xs.length; i++) worst = Math.max(worst, Math.abs(wrap(xs[i].camYaw - xs[i - 1].camYaw)) * DEG);
  return worst;
};
const trace = (r) => r.samples.filter((s, i) => i % 15 === 0).map((s) => [r4(s.t - r.t0), s.heading === null || s.heading === undefined ? null : r4(s.heading * DEG), r4(s.camYaw * DEG)]);
await measure('auto follow', async () => {
  // Sprint east on the open south floor; 1.6 s in, the camera target is put 90 degrees off; time until 90% of it is closed.
  try {
    for (const mode of ['strong', 'gentle', 'off']) {
      setFollow(mode);
      const r = await run('s_follow_right', [ev(0, sprintFwd()), ev(1.6, aimBy(-Math.PI / 2))], 4.2, { rest: true, camera: false });
      const tAim = r.t0 + 1.6;
      const after = r.samples.filter((s) => s.t > tAim + 1e-6);
      // The aim lands on the step at tAim; the next steps are the follow's. Closed 90% when both the target and the visible yaw are within 9 degrees.
      const hit = after.find((s) => targetOffsetDeg(s) !== null && targetOffsetDeg(s) <= 9 && offsetDeg(s) <= 9);
      const t = hit ? hit.t - tAim : null;
      detail[`follow_${mode}`] = { firstOffset: r4(targetOffsetDeg(after[0])), close90: t === null ? null : r4(t), endOffset: r4(offsetDeg(after[after.length - 1])) };
      if (mode === 'strong') V.cam_auto_follow = t;
      if (mode === 'gentle') V.cam_follow_gentle = typeof t === 'number' && typeof V.cam_auto_follow === 'number' && V.cam_auto_follow > 0 ? t / V.cam_auto_follow : null;
      if (mode === 'off') {
        // Off: the camera eases onto the aim and stays there, it never swings back behind the rat.
        // P2-151: half a step past the 0.3 s mark, so a sample right on it is in or out the same way at any sim time.
        const ys = after.filter((s) => s.t > tAim + 0.3 + DT / 2).map((s) => s.camYaw);
        V.cam_follow_off = ys.length > 10 ? Math.max(...ys.map((y) => Math.abs(wrap(y - ys[0])) * DEG)) : null;
      }
    }
  } finally {
    setFollow('strong');
  }
});
await measure('follow waits for look input', async () => {
  // Same run with a short look nudge 0.4 s after the aim: the swing stops at once and starts again 1.5 s after the last look.
  const r = await run('s_follow_right', [ev(0, sprintFwd()), ev(1.6, aimBy(-Math.PI / 2)), ev(2.0, () => D.input('look', [0.02, 0])), ev(2.1, () => D.input('look', [0, 0]))], 4.4, { rest: true, camera: false });
  const looked = r.samples.filter((s) => typeof s.lookIdle === 'number' && s.lookIdle < 0.02);
  if (looked.length === 0) throw new Error('the look nudge never reached the rig');
  const last = looked[looked.length - 1];
  V.cam_follow_look_wins = looked.every((s) => Math.abs(s.followRate) < 1e-9);
  const resume = r.samples.find((s) => s.t > last.t + 1e-6 && Math.abs(s.followRate) > 1e-4);
  V.cam_follow_look_wait = resume ? resume.t - last.t + DT : null;
  detail.followLook = { lookSteps: looked.length, lastLook: r4(last.t - r.t0), resume: resume ? r4(resume.t - r.t0) : null };
});
await measure('follow idle', async () => {
  // Standing still with the camera 90 degrees off: it does not move.
  const r = await run('s_follow_right', [ev(0.2, aimBy(-Math.PI / 2))], 2.6, { camera: false });
  const ys = r.samples.filter((s) => s.t > r.t0 + 0.8 + DT / 2).map((s) => s.camYaw);
  V.cam_follow_idle_still = ys.length > 10 ? Math.max(...ys.map((y) => Math.abs(wrap(y - ys[0])) * DEG)) : null;
});
await measure('follow forward then right', async () => {
  // Anmol's proof (also shot as move_seq_camera_follow): walk forward 2 s, hold right 3 s, no mouse.
  const r = await run('s_follow_right', [ev(0, fwd()), ev(2.0, () => D.input('move', [1, 0])), ev(5.0, stop())], 5.2);
  const end = r.samples.filter((s) => s.t <= r.t0 + 5.0 + 1e-6).pop();
  V.cam_follow_right_end = offsetDeg(end);
  // A facing preset arcs round the right turn first (Weighty about 0.3 s): the settled window starts after it (as on 'weighty follow').
  V.cam_follow_right_jitter = settledJitter(r, presetVal('ground.facing') > 0 ? 2.5 : 2.0, 5.0);
  const legs = [headingRange(r, 0.3, 2.0), headingRange(r, 2.5, 5.0)];
  V.cam_follow_right_path = legs.every((x) => typeof x === 'number') ? Math.max(...legs) : null;
  detail.followRight = { legs: legs.map(r4), trace: trace(r) };
});
await measure('follow back', async () => {
  // Sprint holding back for 3 s (move_seq_camera_back): the rat turns round, the camera swings behind it one way.
  const r = await run('s_follow_back', [ev(0, both(() => D.input('sprint', true), back())), ev(3.0, both(stop(), () => D.input('sprint', false)))], 3.2, { rest: true });
  const end = r.samples.filter((s) => s.t <= r.t0 + 3.0 + 1e-6).pop();
  V.cam_follow_back_end = offsetDeg(end);
  V.cam_follow_back_jitter = settledJitter(r, 0.0, 3.0);
  V.cam_follow_back_path = headingRange(r, 0.6, 3.0);
  // One way: the visible yaw never turns back by more than half a degree while it swings round.
  let total = 0;
  let rev = 0;
  for (let i = 1; i < r.samples.length; i++) {
    const d = wrap(r.samples[i].camYaw - r.samples[i - 1].camYaw);
    if (Math.abs(total) > 1e-6 && Math.sign(d) !== Math.sign(total)) rev += Math.abs(d);
    total += d;
  }
  V.cam_follow_back_oneway = rev * DEG <= 0.5 && Math.abs(total * DEG) > 150;
  detail.followBack = { swing: r4(total * DEG), reversed: r4(rev * DEG), trace: trace(r) };
});

// ---- Movement presets (P2-101, P2-102; TECH.md "Movement presets": Momentum and stopping, Turning, Air). Each preset's
// rows: momentum and stops on the run lane, turns and reversals on the open follow floor (a turn rate is the body yaw rate
// averaged over 0.2 s with the stick 90 degrees off the heading at steady top speed, or until the body faces the stick if
// that is sooner; the radius is speed over that rate). Body (P2-103) and camera weight (P2-105) rows stay pending.
const VP = {};
const yawOf = (s) => (typeof s.yaw === 'number' ? s.yaw : 0);
const sampleAt = (r, t) => r.samples.find((s) => s.t >= t - 1e-6);
/** Body yaw rate (deg/s) after the input at tIn: over 0.2 s, or until the body is within 3 degrees of where it ends up. */
const turnRate = (r, tIn, yaw0) => {
  const a = r.samples.filter((s) => s.t <= tIn + 1e-6).pop() || (typeof yaw0 === 'number' ? { t: tIn, yaw: yaw0 } : null);
  const end = r.samples[r.samples.length - 1];
  if (!a || !end) return null;
  const after = r.samples.filter((s) => s.t > tIn + 1e-6 && s.t <= tIn + 0.2 + 1e-6);
  if (after.length === 0) return null;
  const done = after.find((s) => Math.abs(wrap(yawOf(s) - yawOf(end))) < 3 / DEG);
  const b = done || after[after.length - 1];
  return (Math.abs(wrap(yawOf(b) - yawOf(a))) * DEG) / (b.t - a.t);
};
async function measurePreset(name) {
  const P = (VP[name] = {});
  const pd = (detail.presets = detail.presets || {});
  const det = (pd[name] = {});
  if (D.region('movePreset', { name }).name !== name) throw new Error(`preset ${name} did not switch`);
  await measure(`${name} walk`, async () => {
    const r = await run('s_run_lane', [ev(0, fwd()), ev(1.6, stop())], 2.4, { camera: false });
    P.walk_time_to_90 = r.summary.timeTo90;
    P.walk_stop_time = r.summary.stopTime;
    P.walk_stop_dist = r.summary.stopDistance;
    const s100 = sampleAt(r, r.t0 + 0.1);
    P.walk_speed_at_100ms = s100 ? s100.speed : null;
    det.walkTop = r4(r.summary.topSpeed);
  });
  await measure(`${name} sprint`, async () => {
    const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(1.6, both(stop(), () => D.input('sprint', false)))], 2.4, { rest: true, camera: false });
    P.sprint_time_to_90 = r.summary.timeTo90;
    P.sprint_stop_time = r.summary.stopTime;
    P.sprint_skid = r.summary.stopDistance;
    det.sprintTop = r4(r.summary.topSpeed);
  });
  await measure(`${name} walk to sprint`, async () => {
    const tS = 1.2;
    const r = await run('s_run_lane', [ev(0, fwd()), ev(tS, () => D.input('sprint', true)), ev(2.6, both(stop(), () => D.input('sprint', false)))], 2.7, { rest: true, camera: false });
    const top = r.summary.topSpeed;
    const hit = r.samples.find((s) => s.t > r.t0 + tS + 1e-6 && s.speed >= 0.9 * top);
    P.walk_to_sprint_time_to_90 = hit ? hit.t - (r.t0 + tS) : null;
  });
  await measure(`${name} sneak stop`, async () => {
    const r = await run('s_run_lane', [ev(0, both(() => D.input('sneak', true), fwd())), ev(1.4, stop())], 2.0, { camera: false });
    P.sneak_stop_dist = r.summary.stopDistance;
  });
  await measure(`${name} turn standing`, async () => {
    // Stick 90 degrees off from standing: the rate. Then a 180 degree standing turn: foot lifts and planted foot drift until
    // the body is within 45 degrees of the new way (where it starts to walk). Time scale 1 there: the feet step on render
    // frames (one frame is one sim step, as in play); the yaw is sim exact at any scale.
    let y0 = null;
    const a = await run('s_follow_right', [ev(0, () => {
      y0 = player().yaw;
      D.input('move', [1, 0]);
    })], 0.9, { camera: false });
    P.turn_rate_stand = turnRate(a, a.t0, y0);
    const r = await run('s_follow_right', [ev(0, back())], 0.8, { scale: 1, camera: false });
    const end = r.samples[r.samples.length - 1];
    const i45 = r.samples.findIndex((s) => Math.abs(wrap(yawOf(s) - yawOf(end))) <= Math.PI / 4);
    const win = i45 >= 0 ? r.samples.slice(0, i45 + 1) : r.samples;
    const l0 = r.samples[0] && typeof r.samples[0].lifts === 'number' ? r.samples[0].lifts : null;
    const lw = win[win.length - 1];
    P.turn_stand_steps = l0 !== null && lw && typeof lw.lifts === 'number' ? lw.lifts - l0 : null;
    P.turn_stand_slide = win.length > 0 ? Math.max(...win.map((s) => (typeof s.slide === 'number' ? s.slide : 0))) : null;
    det.turnStand = { turned: r4(Math.abs(wrap(yawOf(end) - yawOf(r.samples[0]))) * DEG), at45: i45 >= 0 ? r4(r.samples[i45].t - r.t0) : null, kinds: [...new Set(r.samples.map((s) => s.turn))] };
  });
  const runTurn = async (sprint) => {
    const tT = sprint ? 1.3 : 1.2;
    const r = await run('s_follow_right', [ev(0, sprint ? sprintFwd() : fwd()), ev(tT, () => D.input('move', [1, 0]))], tT + 0.9, { rest: sprint, camera: false });
    const a = r.samples.filter((s) => s.t <= r.t0 + tT + 1e-6).pop();
    return { rate: turnRate(r, r.t0 + tT), speed: a ? a.speed : null, bank: bankOf(r, r.t0 + tT, r.t0 + tT + 0.7) };
  };
  await measure(`${name} turn walk`, async () => {
    const t = await runTurn(false);
    P.turn_rate_walk = t.rate;
    P.bank_walk = t.bank.peak;
    det.bankWalk = t.bank;
  });
  await measure(`${name} turn sprint`, async () => {
    const t = await runTurn(true);
    P.turn_rate_sprint = t.rate;
    P.sprint_turn_radius = t.rate && t.speed ? t.speed / (t.rate / DEG) : null;
    det.sprintTurn = { speed: r4(t.speed), rate: r4(t.rate) };
    P.bank_sprint = t.bank.peak;
    P.bank_lag = t.bank.lag;
    det.bankSprint = t.bank;
  });
  // Reversals on the open floor: sprint (skid-turn) and walk (pivot), stick straight back at steady speed.
  const reversal = async (sprint) => {
    const tR = sprint ? 1.2 : 1.0;
    const r = await run('s_follow_right', [ev(0, sprint ? sprintFwd() : fwd()), ev(tR, back())], tR + 1.2, { rest: sprint, camera: false });
    const tRev = r.t0 + tR;
    const a = r.samples.filter((s) => s.t <= tRev + 1e-6).pop();
    const v0 = Math.hypot(a.vel[0], a.vel[2]);
    const dir = [a.vel[0] / v0, a.vel[2] / v0];
    const after = r.samples.filter((s) => s.t > tRev + 1e-6 && s.t <= tRev + 1.0 + 1e-6);
    const newYaw = Math.atan2(-dir[0], -dir[1]);
    const face = after.find((s) => Math.abs(wrap(yawOf(s) - newYaw)) <= 20 / DEG);
    const half = after.find((s) => -(s.vel[0] * dir[0] + s.vel[2] * dir[1]) >= 0.5 * v0);
    const rel = (s) => [s.feet[0] - a.feet[0], s.feet[2] - a.feet[2]];
    const along = (s) => rel(s)[0] * dir[0] + rel(s)[1] * dir[1];
    const side = (s) => rel(s)[0] * dir[1] - rel(s)[1] * dir[0];
    const upToFace = face ? after.filter((s) => s.t <= face.t + 1e-6) : after;
    let maxStep = 0;
    let prev = a;
    for (const s of after.filter((x) => x.t <= tRev + 0.8 + 1e-6)) {
      maxStep = Math.max(maxStep, Math.abs(wrap(yawOf(s) - yawOf(prev))) * DEG);
      prev = s;
    }
    return {
      v0,
      face: face ? face.t - tRev : null,
      half: half ? half.t - tRev : null,
      overshoot: after.length ? Math.max(0, ...after.map(along)) : null,
      offset: after.length ? Math.max(...after.filter((s) => s.t <= tRev + 0.8 + 1e-6).map((s) => Math.abs(side(s)))) : null,
      travel: upToFace.length ? Math.max(...upToFace.map((s) => Math.hypot(...rel(s)))) : null,
      maxStep,
      kinds: [...new Set(after.map((s) => s.turn))],
    };
  };
  await measure(`${name} sprint reversal`, async () => {
    const x = await reversal(true);
    P.sprint_reverse_face = x.face;
    P.sprint_reverse_time = x.half;
    P.sprint_reverse_overshoot = x.overshoot;
    P.sprint_reverse_offset = x.offset;
    P.reverse_max_yaw_step = Math.max(P.reverse_max_yaw_step ?? 0, x.maxStep);
    det.sprintReverse = { speedBefore: r4(x.v0), kinds: x.kinds };
  });
  await measure(`${name} walk pivot`, async () => {
    const x = await reversal(false);
    P.walk_pivot_face = x.face;
    P.walk_pivot_travel = x.travel;
    P.reverse_max_yaw_step = Math.max(P.reverse_max_yaw_step ?? 0, x.maxStep);
    det.walkPivot = { speedBefore: r4(x.v0), kinds: x.kinds };
  });
  await measure(`${name} air`, async () => {
    const walk = typeof P.walk_stop_time === 'number' && det.walkTop > 0.2 ? det.walkTop : 1.1;
    const g = await run('s_run_lane', [ev(0, fwd()), ev(0.9, stop())], 1.2, { camera: false });
    const a = await run('s_run_lane', [ev(0, jump(true)), ev(0.1, fwd()), ev(0.3, jump(false)), ev(0.6, stop())], 1.0, { camera: false });
    const x = airAccelRatio(g, a, walk, 0.6);
    if (x) {
      P.air_accel_ratio = x.ratio;
      det.airAccel = x.detail;
    }
    const fw = await airReverse(false);
    P.air_reverse_walk_time = fw ? fw.t : null;
    const fs = await airReverse(true);
    P.air_reverse_sprint_time = fs ? fs.t : null;
    det.airReverse = { walk: fw, sprint: fs };
  });
  await bodyRows(name, P, det);
  await cameraWeightRows(name, P, det);
}

// ---- Camera weight (P2-105, TECH.md "Movement presets", "Camera weight"): lag, FOV ease and shake, per preset.
// Lag: on a sprint start from rest the camera pivot's horizontal speed reaches 90% of the rat's top speed this long after
// its goal (the pivot without the lag: feet plus lookahead) does; trail: the steady sprint distance from the pivot to its
// goal; overshoot: after the stop, how far the pivot passes its goal along the run. FOV ease: the lens follows its goal
// (62 + 6 x the speed pull back) with one time constant per step; the row is that ease as 90% of a step change (tau x
// ln 10), measured on every step of the sprint start where the lens is still 0.3 degrees or more short of its goal.
// Shake: the angle the shake turns the view (probe camShake, degrees) on the drop tower and at the look up station.
const hdist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const peakShake = (r, t) => Math.max(0, ...r.samples.filter((s) => s.t >= t - 1e-6 && typeof s.camShake === 'number').map((s) => s.camShake));
async function cameraWeightRows(name, P, det) {
  const cw = (det.camera = {});
  await measure(`${name} camera lag and lens`, async () => {
    const tStop = 3.4;
    const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(tStop, both(stop(), () => D.input('sprint', false)))], tStop + 1.6, { rest: true, camera: false });
    const xs = r.samples;
    if (!xs.every((s) => Array.isArray(s.pivotGoal) && typeof s.fovGoal === 'number')) throw new Error('the probe has no pivotGoal or fovGoal');
    const top = r.summary.topSpeed;
    let tg = null;
    let tc = null;
    for (let i = 1; i < xs.length && (tg === null || tc === null); i++) {
      if (tg === null && hdist2(xs[i].pivotGoal, xs[i - 1].pivotGoal) / DT >= 0.9 * top) tg = xs[i].t;
      if (tc === null && hdist2(xs[i].pivot, xs[i - 1].pivot) / DT >= 0.9 * top) tc = xs[i].t;
    }
    P.cam_lag_start = tg !== null && tc !== null ? tc - tg : null;
    const steady = xs.filter((s) => s.t > r.t0 + tStop - 0.8 + 1e-6 && s.t <= r.t0 + tStop + 1e-6);
    P.cam_trail_sprint = steady.length > 0 ? Math.max(...steady.map((s) => hdist2(s.pivot, s.pivotGoal))) : null;
    const last = steady[steady.length - 1];
    const v0 = last ? Math.hypot(last.vel[0], last.vel[2]) : 0;
    const after = xs.filter((s) => s.t > r.t0 + tStop + 1e-6);
    if (v0 > 0.5 && after.length > 0) {
      const dir = [last.vel[0] / v0, last.vel[2] / v0];
      P.cam_stop_overshoot = Math.max(0, ...after.map((s) => (s.pivot[0] - s.pivotGoal[0]) * dir[0] + (s.pivot[2] - s.pivotGoal[2]) * dir[1]));
    }
    const ease = (from, to, up) => {
      const taus = [];
      for (let i = 1; i < xs.length; i++) {
        if (xs[i].t <= from + 1e-6 || xs[i].t > to + 1e-6) continue;
        const gap = (xs[i].fovGoal - xs[i - 1].fov) * (up ? 1 : -1);
        const d = (xs[i].fov - xs[i - 1].fov) * (up ? 1 : -1);
        if (gap > 0.3 && d > 0 && d < gap) taus.push(-DT / Math.log(1 - d / gap));
      }
      taus.sort((a, b) => a - b);
      return taus.length >= 5 ? { t90: (taus[Math.floor(taus.length / 2)] ?? 0) * Math.LN10, steps: taus.length, spread: r4(((taus[taus.length - 1] ?? 0) - (taus[0] ?? 0)) * Math.LN10) } : null;
    };
    const fin = ease(r.t0, r.t0 + tStop, true);
    const fout = ease(r.t0 + tStop, r.t0 + tStop + 1.6, false);
    P.cam_fov_ease = fin ? fin.t90 : null;
    const fov0 = xs[0].fov;
    const fovTop = Math.max(...xs.map((s) => s.fov));
    const f90 = xs.find((s) => s.fov >= fov0 + 0.9 * (fovTop - fov0));
    const arm0 = xs[0].arm;
    const armTop = Math.max(...xs.map((s) => s.arm));
    const a90 = xs.find((s) => s.arm >= arm0 + 0.9 * (armTop - arm0));
    cw.lag = { goal90: tg === null ? null : r4(tg - r.t0), cam90: tc === null ? null : r4(tc - r.t0), top: r4(top), maxTrail: r4(Math.max(...xs.map((s) => hdist2(s.pivot, s.pivotGoal)))) };
    cw.lens = { easeIn: fin, easeOut: fout ? { ...fout, t90: r4(fout.t90) } : null, fovTop: r4(fovTop), fov90FromPress: f90 ? r4(f90.t - r.t0) : null, arm90FromPress: a90 ? r4(a90.t - r.t0) : null };
  });
  await measure(`${name} camera shake`, async () => {
    const landAt = async (anchor, k = 1) => {
      const r = await dropRun(anchor, k, [], { camera: false });
      const L = mainLanding(r);
      if (!L) throw new Error(`${anchor}: no landing`);
      return { r, L, tl: r.t0 + L.t };
    };
    const hard = await landAt('s_drop_300');
    P.cam_shake_hard = peakShake(hard.r, hard.tl);
    const loud = hard.r.samples.filter((s) => s.t >= hard.tl - 1e-6 && s.camShake >= 0.1);
    P.cam_shake_hard_decay = loud.length > 0 ? loud[loud.length - 1].t + DT - hard.tl : 0;
    const roll = await landAt('s_drop_250');
    P.cam_shake_roll = peakShake(roll.r, roll.tl);
    const small = [];
    for (const a of ['s_drop_050', 's_drop_100']) {
      const x = await landAt(a);
      small.push({ anchor: a, kind: x.L.kind, fall: r4(x.L.fall), peak: r4(peakShake(x.r, x.tl)) });
    }
    P.cam_shake_small = Math.max(...small.map((x) => x.peak));
    try {
      D.region('cameraSettings', { shake: false });
      const off = await landAt('s_drop_300');
      P.cam_shake_off = peakShake(off.r, off.tl);
    } finally {
      D.region('cameraSettings', { shake: true });
    }
    // An impact (a stomp's contact 0.6 m from the rat) at the guard look up station: the debug impact (setup), then the peak.
    let tImp = null;
    const imp = await run('s_look_up', [ev(0.2, () => {
      const f = D.state().player.pos;
      tImp = hold().t;
      D.region('cameraImpact', { at: [f[0] + 0.6, f[1], f[2]] });
    })], 1.0, { camera: false });
    P.cam_shake_impact = tImp === null ? null : peakShake(imp, tImp);
    cw.shake = { hard: { kind: hard.L.kind, fall: r4(hard.L.fall) }, roll: { kind: roll.L.kind, fall: r4(roll.L.fall), speed: r4(roll.L.speed) }, small };
  });
}

// ---- Body weight (P2-103, TECH.md "Movement presets", "Body weight"): bank, lean, gathers, landing recovery, tail and
// ear follow-through and the next-frame rule, read from the probe's body fields (sim step values; the tail and ears are
// the drawn pose, so their runs are at time scale 1, one sim step per rendered frame in lockstep).
const angleBetween = (a, b) => {
  const v = (y, p) => [Math.cos(p / DEG) * Math.sin(y / DEG), Math.sin(p / DEG), Math.cos(p / DEG) * Math.cos(y / DEG)];
  const x = v(a.tailYaw, a.tailPitch);
  const z = v(b.tailYaw, b.tailPitch);
  return Math.acos(Math.max(-1, Math.min(1, x[0] * z[0] + x[1] * z[1] + x[2] * z[2]))) * DEG;
};
/** Peak shoulder bank in [from, to] (deg, absolute) and the hips' lag: when each reaches 63% of its own peak. */
function bankOf(r, from, to) {
  const xs = r.samples.filter((s) => s.t > from + 1e-6 && s.t <= to + 1e-6 && typeof s.bank === 'number');
  if (xs.length === 0) return { peak: null, lag: null };
  const pS = Math.max(...xs.map((s) => Math.abs(s.bank)));
  const pH = Math.max(...xs.map((s) => Math.abs(s.bankH)));
  const tS = xs.find((s) => Math.abs(s.bank) >= 0.63 * pS);
  const tH = xs.find((s) => Math.abs(s.bankH) >= 0.63 * pH);
  // No bank (Snappy): nothing lags.
  return { peak: pS, peakH: r4(pH), lag: pS <= 0.5 ? 0 : tS && tH ? tH.t - tS.t : null };
}
/** First time (s after `t0`) from which `ok(sample)` holds to the end of `xs`, or null. */
const settledFrom = (xs, ok, t0) => {
  let i = xs.length;
  while (i > 0 && ok(xs[i - 1])) i--;
  return i < xs.length ? Math.max(0, xs[i].t - t0) : null;
};
async function bodyRows(name, P, det) {
  const B = (det.body = {});
  await measure(`${name} body sprint`, async () => {
    // Sprint start, steady sprint, release: lean forward then back, the straight bank, the tail and ears after the stop.
    const tRel = 1.8;
    const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(tRel, both(stop(), () => D.input('sprint', false)))], tRel + 1.6, { rest: true, camera: false, scale: 1 });
    const at = (a, b) => r.samples.filter((s) => s.t > r.t0 + a + 1e-6 && s.t <= r.t0 + b + 1e-6);
    P.lean_accel = Math.max(...at(0, 0.8).map((s) => s.lean));
    P.bank_straight = Math.max(...at(0.8, tRel).map((s) => Math.abs(s.bank)));
    P.ear_back_sprint = at(1.0, tRel).reduce((a, s) => a + s.ear, 0) / Math.max(1, at(1.0, tRel).length);
    const after = at(tRel, tRel + 1.6);
    P.lean_brake = -Math.min(...after.map((s) => s.lean));
    const stopS = after.find((s) => s.speed < 0.02);
    if (!stopS) throw new Error('the sprint never stopped');
    const tStop = stopS.t;
    const post = after.filter((s) => s.t >= tStop - 1e-6);
    B.stopAfter = r4(tStop - (r.t0 + tRel));
    B.leanLevel = settledFrom(post, (s) => Math.abs(s.lean) < 1, tStop);
    // The tail: its line (root to tip, body frame) against where it comes to rest 0.85 s after the stop.
    const rest = post.find((s) => s.t >= tStop + 0.85 - 1e-6) || post[post.length - 1];
    const win = post.filter((s) => s.t <= tStop + 0.85 + 1e-6);
    P.tail_swing_stop = Math.max(...win.filter((s) => s.t <= tStop + 0.5 + 1e-6).map((s) => angleBetween(s, rest)));
    P.tail_settle_stop = settledFrom(win, (s) => angleBetween(s, rest) < 3, tStop);
    const earEnd = rest.ear;
    P.ear_settle_stop = settledFrom(win, (s) => Math.abs(s.ear - earEnd) < 2, tStop);
    B.tail = post.filter((s, i) => i % 3 === 0 && s.t <= tStop + 0.9).map((s) => [r4(s.t - tStop), r4(s.tailYaw), r4(s.tailPitch), r4(s.ear), r4(s.lean)]);
    B.sprintEar = r4(P.ear_back_sprint);
  });
  await measure(`${name} body walk start`, async () => {
    // Run gather: the hips dip in the first 0.10 s of a walk start while the root already moves.
    const r = await run('s_run_lane', [ev(0, fwd()), ev(0.6, stop())], 0.8, { camera: false });
    const xs = r.samples.filter((s) => s.t <= r.t0 + 0.1 + 1e-6);
    const best = xs.reduce((m, s) => (!m || s.drop > m.drop ? s : m), null);
    P.run_gather_drop = best ? best.drop : null;
    B.runGather = best ? { drop: r4(best.drop), at: r4(best.t - r.t0), speed: r4(best.speed) } : null;
  });
  await measure(`${name} body jump gather`, async () => {
    const r = await run('s_jump_wall', [ev(0, jump(true)), ev(0.3, jump(false))], 1.0, { camera: false });
    const press = r.samples.find((s) => s.jump);
    const j = r.modes.find((m) => m.reason === 'jump');
    if (!press || !j) throw new Error('no press or no jump');
    P.jump_gather_delay = j.t - press.t;
    const before = r.samples.filter((s) => s.t < j.t - 1e-6 && s.t >= press.t - 1e-6);
    P.jump_gather_drop = before.length ? Math.max(...before.map((s) => s.drop)) : 0;
    B.jumpGather = { steps: Math.round(P.jump_gather_delay / DT), drops: before.map((s) => r4(s.drop)) };
  });
  await measure(`${name} body gather edge`, async () => {
    // Pressed on the step the rat walks off the 1.0 m pillar (still on it when the step starts): the gather is cut short by
    // the edge, a ground jump on the next step.
    const cal = await run('s_drop_100', [ev(0, fwd())], 1.4, { camera: false });
    const ia = firstAir(cal);
    if (ia < 1) throw new Error('the rat never left the 1.0 m pillar');
    const tLeave = cal.samples[ia - 1].t - cal.t0;
    const r = await run('s_drop_100', [ev(0, fwd()), ev(tLeave, jump(true)), ev(tLeave + 0.25, jump(false))], tLeave + 0.8, { camera: false });
    const press = r.samples.find((s) => s.jump);
    const j = r.modes.find((m) => m.reason === 'jump');
    const prevS = j ? r.samples.filter((s) => s.t < j.t - 1e-6).pop() : null;
    const n = activeGather();
    // Snappy (no gather) takes off on the press step: nothing to cut short.
    P.jump_gather_edge = !!j && j.from === 'ground' && !!press && (n === 0 ? j.t - press.t < DT / 2 : !!prevS && prevS.grounded === false && j.t - press.t < n * DT - 1e-6);
    B.gatherEdge = { leave: r4(tLeave), jump: j ? r4(j.t - r.t0) : null, from: j ? j.from : null, press: press ? r4(press.t - r.t0) : null, steps: n };
  });
  await measure(`${name} body landings`, async () => {
    const land = async (anchor) => {
      const r = await run(anchor, [ev(0, fwd())], 1.6, { camera: false });
      const L = mainLanding(r);
      const rec = r.samples.filter((s) => s.recover > 0);
      const top = rec.length ? Math.max(...rec.map((s) => s.speed)) : null;
      return { fall: L ? L.fall : null, recover: rec.length * DT, capSpeed: top === null ? null : r4(top), squash: r.samples[r.samples.length - 1].squash };
    };
    // A walk off the 0.2 m pillar lands inside the coyote time (no air mode, no landing at all); the 0.2 m landing is the
    // tap jump's (its apex is 0.2 m), the 0.5 m one the full jump's.
    const jumpLand = async (hold) => {
      const r = await run('s_jump_wall', [ev(0, jump(true)), ev(hold, jump(false))], 1.1, { camera: false });
      const L = mainLanding(r);
      const rec = r.samples.filter((s) => s.recover > 0);
      return { fall: L ? L.fall : null, recover: rec.length * DT, squash: r.samples[r.samples.length - 1].squash };
    };
    const l020 = await land('s_drop_020');
    const t020 = await jumpLand(0.05);
    const l040 = await land('s_drop_040');
    const t050 = await jumpLand(0.3);
    P.land_recover_020 = Math.max(l020.recover, t020.recover);
    P.land_recover_040 = l040.recover;
    P.land_squash_ratio = t020.squash > 0 ? t050.squash / t020.squash : null;
    B.landings = { l020, t020, l040, t050 };
  });
  await measure(`${name} next step`, async () => {
    const x = await nextStepRows();
    P.next_step_response = x.ok / x.n;
    B.nextStep = x.rows;
  });
}
const activeGather = () => {
  const v = D.region('movePreset', { get: true });
  const g = v && v.values ? v.values['body.gatherSteps'] : null;
  return typeof g === 'number' ? Math.round(g) : 0;
};

/**
 * Next-frame rule (TECH.md "Movement presets", Rules): 12 input changes on the open follow floor. On the first sim step
 * that reads the new input the body yaw turns toward it, or the bank, lean (0.5 degrees) or hips height (1 mm) changes,
 * and the root speed toward the stick grows (an in place turn shows its first yaw step instead; a jump press shows the
 * gather or takes off).
 */
async function nextStepRows() {
  const S30 = Math.sin(Math.PI / 6);
  const C30 = Math.cos(Math.PI / 6);
  const cases = [
    { id: 'rest_walk', pre: [], stick: [0, 1] },
    { id: 'rest_sprint', pre: [], stick: [0, 1], sprint: true },
    { id: 'rest_right90', pre: [], stick: [1, 0] },
    { id: 'rest_back', pre: [], stick: [0, -1] },
    { id: 'walk_right30', pre: [ev(0, fwd())], at: 1.0, stick: [S30, C30] },
    { id: 'walk_right90', pre: [ev(0, fwd())], at: 1.0, stick: [1, 0] },
    { id: 'sprint_left30', pre: [ev(0, sprintFwd())], at: 1.2, stick: [-S30, C30], rest: true },
    { id: 'sprint_left90', pre: [ev(0, sprintFwd())], at: 1.2, stick: [-1, 0], rest: true },
    { id: 'walk_reverse', pre: [ev(0, fwd())], at: 1.0, stick: [0, -1] },
    { id: 'sprint_reverse', pre: [ev(0, sprintFwd())], at: 1.2, stick: [0, -1], rest: true },
    { id: 'rest_jump', pre: [], jump: true },
    { id: 'walk_jump', pre: [ev(0, fwd())], at: 0.8, jump: true },
  ];
  const rows = [];
  let ok = 0;
  for (const c of cases) {
    const at = c.at ?? 0.2;
    let ref = null;
    const change = c.jump
      ? () => D.input('jump', true)
      : () => {
          if (c.sprint) D.input('sprint', true);
          D.input('move', c.stick);
        };
    const r = await run('s_follow_right', [...c.pre, ev(at, change), ev(at + DT, () => (ref = D.region('cameraYaw')))], at + 0.2, { camera: false, rest: !!c.rest });
    const tc = r.t0 + at;
    const s0 = r.samples.filter((s) => s.t <= tc + 1e-6).pop();
    const s1 = r.samples.find((s) => s.t > tc + 1e-6);
    if (!s0 || !s1) {
      rows.push({ id: c.id, ok: false, why: 'no samples' });
      continue;
    }
    const dYaw = wrap(yawOf(s1) - yawOf(s0)) * DEG;
    const dBank = Math.abs((s1.bank ?? 0) - (s0.bank ?? 0));
    const dLean = Math.abs((s1.lean ?? 0) - (s0.lean ?? 0));
    const dDrop = Math.abs((s1.drop ?? 0) - (s0.drop ?? 0));
    let pass;
    let why;
    if (c.jump) {
      const took = r.modes.some((m) => m.reason === 'jump' && Math.abs(m.t - s1.t) < 1e-6);
      pass = took || dDrop >= 1;
      why = { took, drop: r4(dDrop) };
    } else {
      const y = typeof ref === 'number' ? ref : 0;
      const dir = [Math.sin(y) * c.stick[1] - Math.cos(y) * c.stick[0], Math.cos(y) * c.stick[1] + Math.sin(y) * c.stick[0]];
      const want = Math.atan2(dir[0], dir[1]);
      const off = wrap(want - yawOf(s0));
      const yawToward = Math.abs(dYaw) >= 0.5 && (Math.abs(off) > 3.0 || Math.sign(dYaw) === Math.sign(off));
      const visible = yawToward || dBank >= 0.5 || dLean >= 0.5 || dDrop >= 1;
      const v0 = s0.vel[0] * dir[0] + s0.vel[2] * dir[1];
      const v1 = s1.vel[0] * dir[0] + s1.vel[2] * dir[1];
      const inPlace = s0.speed < 0.15 && Math.abs(off) * DEG > 60;
      pass = visible && (v1 > v0 + 1e-4 || (inPlace && yawToward));
      why = { yaw: r4(dYaw), bank: r4(dBank), lean: r4(dLean), drop: r4(dDrop), dv: r4(v1 - v0), inPlace, turn: s1.turn };
    }
    if (pass) ok++;
    rows.push({ id: c.id, ok: pass, ...why });
  }
  return { ok, n: cases.length, rows };
}

/**
 * The old jump and landing rows on Weighty (P2-103 acceptance): with the gather, the landing recovery and the deeper
 * squash, the tap and full jump heights, coyote and buffer and every landing band still hold.
 */
async function oldRowsOnWeighty(O) {
  await measure('weighty tap and full jump', async () => {
    const t = await run('s_jump_wall', [ev(0, jump(true)), ev(0.05, jump(false))], 1.0, { camera: false });
    O.tap_jump_apex = t.summary.apexAbove;
    const f = await run('s_jump_wall', [ev(0, jump(true)), ev(0.3, jump(false))], 1.0, { camera: false });
    O.full_jump_apex = f.summary.apexAbove;
    O.full_jump_time_to_apex = f.summary.timeToApex;
  });
  await measure('weighty coyote and buffer', async () => {
    const cal = await run('s_drop_100', [ev(0, fwd())], 1.4, { camera: false });
    const ia = firstAir(cal);
    if (ia < 1) throw new Error('the rat never left the 1.0 m pillar');
    const tLeave = cal.samples[ia - 1].t - cal.t0;
    for (const [key, dtj] of [['coyote_100ms_jumps', 0.1], ['coyote_160ms_ground_jump', 0.16]]) {
      const r = await run('s_drop_100', [ev(0, fwd()), ev(tLeave + dtj, jump(true)), ev(tLeave + dtj + 0.05, jump(false))], tLeave + dtj + 0.6, { camera: false });
      O[key] = groundJumpAfter(r, r.t0 + tLeave + dtj);
    }
    const seq = doubleJump(0);
    const c2 = await run('s_jump_wall', seq, 1.6, { camera: false });
    const id = c2.samples.findIndex((s) => s.t > c2.t0 + tApex() + 0.05 && s.grounded);
    if (id < 0) throw new Error('the double jump never landed');
    const tLand = c2.samples[id].t - c2.t0;
    for (const [key, early] of [['jump_buffer_120ms', 0.12], ['jump_buffer_200ms', 0.2]]) {
      const r = await run('s_jump_wall', [...seq, ev(tLand - early, jump(true)), ev(tLand - early + 0.05, jump(false))], tLand + 0.5, { camera: false });
      O[key] = groundJumpAfter(r, r.t0 + tLand - 2 * DT);
    }
  });
  await measure('weighty tail fall', async () => {
    // P2-127: the tail in the fall of a full jump from standing and from a sprint, drawn pose at time scale 1.
    const f = await run('s_jump_wall', [ev(0, jump(true)), ev(0.3, jump(false))], 1.0, { camera: false, scale: 1 });
    const g = await run('s_run_lane', [ev(0, sprintFwd()), ev(1.2, jump(true)), ev(1.5, jump(false))], 2.0, { camera: false, scale: 1, rest: true });
    const a = [tailFallAngle(f), tailFallAngle(g)];
    O.tail_fall_angle = a.every((x) => typeof x === 'number') ? Math.max(...a) : null;
    detail.weightyTailFall = a.map(r4);
  });
  // P2-104: the jump reach and long jump rows hold on Weighty (committed air control, the gather before take off).
  await measure('weighty double jump', async () => {
    // The double jump pressed at the Weighty apex (the gather puts it 3 steps after the press-timed one).
    const ta = tApex() + 3 * DT;
    const r = await run('s_jump_wall', doubleJump(0, ta), 1.4, { camera: false });
    const tPress = r.t0 + ta;
    const at = r.samples.filter((s) => s.t <= tPress + 1e-6).pop();
    const after = r.samples.filter((s) => s.t > tPress && !s.grounded);
    const top = after.reduce((m, s) => Math.max(m, s.feet[1]), at ? at.feet[1] : 0);
    O.double_jump_gain = at ? top - at.feet[1] : null;
    O.reach_double_apex = r.summary.apexAbove;
  });
  await measure('weighty reach', async () => {
    // The same walk, jump and double jump at the step boxes; the Weighty walk builds speed slower, so the jump is tried
    // at a few timings (as on 0.90 for every preset): 0.86 is reached by one of them, 0.90 by none.
    const ta = tApex() + 3 * DT;
    const grid = [[1, 0], [1.25, 0], [1.5, 0], [1.25, 0.04], [1.5, -0.015]];
    const on086 = [];
    for (const [k, late] of grid) {
      const a = await reach('s_step_086', 0.86, k, late, ta);
      on086.push(a);
      if (a.on) break;
    }
    O.reach_box_086 = on086.some((a) => a.on);
    const on090 = [];
    for (const [k, late] of grid) on090.push(await reach('s_step_090', 0.9, k, late, ta));
    O.reach_box_090 = on090.some((a) => a.on);
    detail.weightyReach = { box086: on086, box090: on090 };
  });
  const wdet = (detail.weightyJumps = {});
  // The double jumps at the Weighty apex (the gather puts it 3 steps after the press-timed one).
  await longJumpRows(O, wdet, 'weighty ', { camera: false }, tApex() + 3 * DT);
  await measure('weighty landings', async () => {
    for (const [anchor, key] of [['s_drop_050', '050'], ['s_drop_100', '100'], ['s_drop_250', '250'], ['s_drop_300', '300'], ['s_drop_650', '650']]) {
      const r = await dropRun(anchor, 1, [], { camera: false, ...(key === '050' ? { scale: 1 } : {}) });
      const L = mainLanding(r);
      if (!L) throw new Error(`${anchor}: no landing`);
      O[`land_${key}_kind`] = L.kind;
      const tl = r.t0 + L.t;
      if (key === '100') {
        O.land_100_fall_height = L.fall;
        const after = r.samples.filter((s) => s.t > tl + 0.05 && s.t <= tl + 0.3);
        O.land_roll_speed_keep = after.length > 0 && L.speed > 0.05 ? after.reduce((a, s) => a + s.speed, 0) / after.length / L.speed : null;
      }
      if (key === '050') {
        const sq = r.samples.filter((s) => s.t >= tl - 1e-6 && s.clip === 'land_squash');
        O.land_squash_time = sq.length > 0 ? sq[sq.length - 1].t - sq[0].t + DT : null;
      }
      if (key === '300') {
        const moving = r.samples.find((s) => s.t > tl + DT / 2 && s.speed > 0.1);
        O.land_hard_stun = moving ? moving.t - tl : null;
      }
    }
    const slow = await dropRun('s_drop_100', 0.4, [], { camera: false });
    const L = mainLanding(slow);
    O.land_100_slow_kind = L ? L.kind : null;
  });
}
for (const name of ['weighty', 'balanced', 'snappy']) await measurePreset(name);
D.region('movePreset', { name: 'weighty' });
// P2-103: the old jump and landing rows on Weighty (compared below with the rows' own ranges).
VP.weighty_old = {};
await oldRowsOnWeighty(VP.weighty_old);
// The knock out from 6.5 m restarts the rat; let it settle before the next run.
release();
// The camera follow rows hold on Weighty too (P2-102): the same two runs, checked against the cam_follow rows' ranges.
await measure('weighty follow', async () => {
  const W = (VP.weighty_follow = {});
  const rr = await run('s_follow_right', [ev(0, fwd()), ev(2.0, () => D.input('move', [1, 0])), ev(5.0, stop())], 5.2, { camera: false });
  const endR = rr.samples.filter((s) => s.t <= rr.t0 + 5.0 + 1e-6).pop();
  W.cam_follow_right_end = offsetDeg(endR);
  // From 2.5 s: the Weighty rat arcs round the right turn for about 0.3 s (300 deg/s), and its heading leads the camera
  // by under 5 degrees at the start of that arc, so the settled window starts once the arc is done.
  W.cam_follow_right_jitter = settledJitter(rr, 2.5, 5.0);
  const legs = [headingRange(rr, 0.6, 2.0), headingRange(rr, 2.5, 5.0)];
  W.cam_follow_right_path = legs.every((x) => typeof x === 'number') ? Math.max(...legs) : null;
  const rb = await run('s_follow_back', [ev(0, both(() => D.input('sprint', true), back())), ev(3.0, both(stop(), () => D.input('sprint', false)))], 3.2, { rest: true, camera: false });
  const endB = rb.samples.filter((s) => s.t <= rb.t0 + 3.0 + 1e-6).pop();
  W.cam_follow_back_end = offsetDeg(endB);
  W.cam_follow_back_jitter = settledJitter(rb, 0.0, 3.0);
  W.cam_follow_back_path = headingRange(rb, 1.0, 3.0);
  let total = 0;
  let rev = 0;
  for (let i = 1; i < rb.samples.length; i++) {
    const d = wrap(rb.samples[i].camYaw - rb.samples[i - 1].camYaw);
    if (Math.abs(total) > 1e-6 && Math.sign(d) !== Math.sign(total)) rev += Math.abs(d);
    total += d;
  }
  W.cam_follow_back_oneway = rev * DEG <= 0.5 && Math.abs(total * DEG) > 150;
  detail.weightyFollow = { legs: legs.map(r4), swing: r4(total * DEG), reversed: r4(rev * DEG), traceRight: trace(rr), traceBack: trace(rb) };
});
// P2-105: every other camera row holds on Weighty too (lag, slower lens ease and the apex headroom included): walk and
// sprint (arm, lens, lookahead), the full jump (deadzone, no horizon bob), auto follow and look input, collision after
// every run and framing over these runs plus a sprint jump, a double jump and two drops.
await measure('weighty camera', async () => {
  const W = (VP.weighty_cam = {});
  const sink = [];
  const clearSink = [];
  const o = { sink, clearSink };
  const w = await run('s_run_lane', [ev(0, fwd()), ev(2.5, stop())], 3.2, { ...o, scale: 1, settle: 1.0 });
  W.cam_arm_walk = w.summary.armAtTop;
  W.cam_fov_walk = w.summary.fovAtTop;
  W.cam_lookahead_walk = w.summary.lookaheadAtTop;
  const sp = await run('s_run_lane', [ev(0, sprintFwd()), ev(2.6, both(stop(), () => D.input('sprint', false)))], 3.4, { ...o, scale: 1, settle: 1.0, rest: true });
  W.cam_arm_sprint = sp.summary.armAtTop;
  W.cam_fov_sprint = sp.summary.fovAtTop;
  W.cam_lookahead_sprint = sp.summary.lookaheadAtTop;
  const j = await run('s_jump_wall', [ev(0, jump(true)), ev(0.3, jump(false))], 1.0, { ...o, scale: 1, settle: 1.0 });
  W.cam_jump_pivot_rise = j.summary.pivotRangeInAir;
  const pitches = j.samples.map((x) => x.camPitch * 57.29578);
  W.cam_jump_horizon = pitches.length > 0 ? Math.max(...pitches) - Math.min(...pitches) : null;
  const camYs = j.samples.map((x) => x.cam[1]);
  W.cam_jump_height = camYs.length > 0 ? Math.max(...camYs) - Math.min(...camYs) : null;
  await run('s_run_lane', [ev(0, sprintFwd()), ev(1.2, jump(true)), ev(1.5, jump(false)), ev(2.2, both(stop(), () => D.input('sprint', false)))], 2.6, { ...o, rest: true });
  await run('s_jump_wall', doubleJump(0, tApex() + 3 * DT), 1.6, o);
  await dropRun('s_drop_100', 1, [], o);
  await dropRun('s_drop_300', 1, [], o);
  try {
    for (const mode of ['strong', 'gentle', 'off']) {
      setFollow(mode);
      const r = await run('s_follow_right', [ev(0, sprintFwd()), ev(1.6, aimBy(-Math.PI / 2))], 4.2, { ...o, rest: true, camera: false });
      const tAim = r.t0 + 1.6;
      const after = r.samples.filter((x) => x.t > tAim + 1e-6);
      const hit = after.find((x) => targetOffsetDeg(x) !== null && targetOffsetDeg(x) <= 9 && offsetDeg(x) <= 9);
      const t = hit ? hit.t - tAim : null;
      if (mode === 'strong') W.cam_auto_follow = t;
      if (mode === 'gentle') W.cam_follow_gentle = typeof t === 'number' && typeof W.cam_auto_follow === 'number' && W.cam_auto_follow > 0 ? t / W.cam_auto_follow : null;
      if (mode === 'off') {
        const ys = after.filter((x) => x.t > tAim + 0.3 + DT / 2).map((x) => x.camYaw);
        W.cam_follow_off = ys.length > 10 ? Math.max(...ys.map((y) => Math.abs(wrap(y - ys[0])) * DEG)) : null;
      }
    }
  } finally {
    setFollow('strong');
  }
  const lw = await run('s_follow_right', [ev(0, sprintFwd()), ev(1.6, aimBy(-Math.PI / 2)), ev(2.0, () => D.input('look', [0.02, 0])), ev(2.1, () => D.input('look', [0, 0]))], 4.4, { ...o, rest: true, camera: false });
  const looked = lw.samples.filter((x) => typeof x.lookIdle === 'number' && x.lookIdle < 0.02);
  if (looked.length > 0) {
    const last = looked[looked.length - 1];
    W.cam_follow_look_wins = looked.every((x) => Math.abs(x.followRate) < 1e-9);
    const resume = lw.samples.find((x) => x.t > last.t + 1e-6 && Math.abs(x.followRate) > 1e-4);
    W.cam_follow_look_wait = resume ? resume.t - last.t + DT : null;
  }
  const idle = await run('s_follow_right', [ev(0.2, aimBy(-Math.PI / 2))], 2.6, { ...o, camera: false });
  const iy = idle.samples.filter((x) => x.t > idle.t0 + 0.8 + DT / 2).map((x) => x.camYaw);
  W.cam_follow_idle_still = iy.length > 10 ? Math.max(...iy.map((y) => Math.abs(wrap(y - iy[0])) * DEG)) : null;
  const ys = sink.filter((x) => typeof x.screenY === 'number');
  W.cam_framing = ys.length > 0 ? ys.filter((x) => x.screenY >= 0.15 && x.screenY <= 0.85).length / ys.length : null;
  W.cam_collision_clear = clearSink.length > 0 ? clearSink.every(Boolean) : null;
  detail.weightyCamera = { screenY: ys.length > 0 ? [r4(Math.min(...ys.map((x) => x.screenY))), r4(Math.max(...ys.map((x) => x.screenY)))] : null, runs: clearSink.length };
});
D.region('movePreset', { name: DEFAULT_PRESET });

// ---- Camera: framing over every station run (projected per step with that step's camera), collision after every run.
if (camSamples.length > 0) {
  const ys = camSamples.filter((s) => typeof s.screenY === 'number');
  V.cam_framing = ys.length > 0 ? ys.filter((s) => s.screenY >= 0.15 && s.screenY <= 0.85).length / ys.length : null;
  detail.screenY = ys.length > 0 ? [r4(Math.min(...ys.map((s) => s.screenY))), r4(Math.max(...ys.map((s) => s.screenY)))] : null;
  const per = {};
  for (const s of ys) {
    const p = (per[s.anchor] = per[s.anchor] || { n: 0, out: 0, min: 1, max: 0 });
    p.n++;
    if (s.screenY < 0.15 || s.screenY > 0.85) p.out++;
    p.min = Math.min(p.min, r4(s.screenY));
    p.max = Math.max(p.max, r4(s.screenY));
  }
  detail.framingByStation = per;
}
V.cam_collision_clear = camClear.length > 0 ? camClear.every(Boolean) : null;

release();
clearInput();
D.timeScale(1);

// ---- Compare with the targets.
const metrics = {};
const pending = [];
const failures = [];
const outOfRange = [];
/** Where a row's value comes from: the default preset run for 'all' rows (and the old snappy rows while Snappy is the default), else that preset's own runs. */
const valuesFor = (row) => {
  const pre = row.preset || 'all';
  if (pre === 'all') return V;
  if (!/^[wbs]_/.test(row.id) && pre === DEFAULT_PRESET) return V;
  return VP[pre] || {};
};
for (const row of T.rows) {
  const src = valuesFor(row);
  const v = row.measure ? src[row.measure] : undefined;
  const want = row.range ? { range: row.range } : 'expect' in row ? { expect: row.expect } : {};
  if (v === undefined || v === null) {
    pending.push(row.id);
    metrics[row.id] = { value: null, pending: true, preset: row.preset || 'all', enforced: row.enforced, ...want, ...(row.unit ? { unit: row.unit } : {}) };
    if (row.enforced) failures.push(`${row.id} is enforced but was not measured`);
    continue;
  }
  const ok = row.range ? typeof v === 'number' && v >= row.range[0] - 1e-9 && v <= row.range[1] + 1e-9 : v === row.expect;
  metrics[row.id] = { value: r4(v), ok, preset: row.preset || 'all', enforced: row.enforced, ...want, ...(row.unit ? { unit: row.unit } : {}) };
  if (!ok) outOfRange.push(row.id);
  if (row.enforced && !ok) failures.push(`${row.id} = ${JSON.stringify(r4(v))} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : JSON.stringify(row.expect)})`);
  // The old jump and landing rows hold on Weighty too (P2-103).
  const wo = VP.weighty_old;
  if (row.enforced && wo && row.measure in wo && DEFAULT_PRESET !== 'weighty' && (row.preset || 'all') === 'all') {
    const wv = wo[row.measure];
    const wok = row.range ? typeof wv === 'number' && wv >= row.range[0] - 1e-9 && wv <= row.range[1] + 1e-9 : wv === row.expect;
    metrics[row.id].weighty = r4(wv);
    if (!wok) failures.push(`${row.id} on Weighty = ${JSON.stringify(r4(wv))} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : JSON.stringify(row.expect)})`);
  }
  // Every other camera row holds on Weighty too (P2-105).
  const wc = VP.weighty_cam;
  if (row.enforced && wc && row.measure in wc && DEFAULT_PRESET !== 'weighty' && (row.preset || 'all') === 'all') {
    const wv = wc[row.measure];
    const wok = row.range ? typeof wv === 'number' && wv >= row.range[0] - 1e-9 && wv <= row.range[1] + 1e-9 : wv === row.expect;
    metrics[row.id].weighty = r4(wv);
    if (!wok) failures.push(`${row.id} on Weighty = ${JSON.stringify(r4(wv))} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : JSON.stringify(row.expect)})`);
  }
  // The camera follow rows hold on Weighty too (P2-102).
  const wf = VP.weighty_follow;
  if (row.enforced && wf && row.measure in wf && DEFAULT_PRESET !== 'weighty') {
    const wv = wf[row.measure];
    const wok = row.range ? typeof wv === 'number' && wv >= row.range[0] - 1e-9 && wv <= row.range[1] + 1e-9 : wv === row.expect;
    metrics[row.id].weighty = r4(wv);
    if (!wok) failures.push(`${row.id} on Weighty = ${JSON.stringify(r4(wv))} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : JSON.stringify(row.expect)})`);
  }
}
failures.push(...climbFails);
// P2-151: every run's rows stay on the page, so move_feel_twice can compare two runs in one page (move_feel_same.js).
window.__moveFeelRuns = [...(window.__moveFeelRuns || []), metrics];
window.__moveFeelStarts = [...(window.__moveFeelStarts || []), starts];
const summary = { rows: T.rows.length, measured: T.rows.length - pending.length, pending: pending.length, outOfRange, enforced: T.rows.filter((r) => r.enforced).map((r) => r.id), defaultPreset: DEFAULT_PRESET, errors, timing, detail };
note(`measured ${summary.measured} of ${summary.rows} rows, ${pending.length} pending, ${outOfRange.length} out of range (not enforced unless listed in enforced)`);
if (failures.length > 0) return { ok: false, reason: `enforced move targets out of range: ${failures.join('; ')}`, metrics, pending, summary, log };
return { ok: true, metrics, pending, summary, log };
