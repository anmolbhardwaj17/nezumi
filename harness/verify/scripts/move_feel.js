// move_feel (TECH.md "Movement feel", "How it is measured"). Page side: the body of an async function.
// Plays every measurable row of harness/verify/move_targets.json on the move_course region and writes what it measured.
// Rules: every move is driven through window.__nezumi.debug.input only; numbers come from the read only probe
// region('moveMetrics'). Between measurements the rat is put back on a station anchor with debug.respawn (setup, not a
// move), and region('simHold') pauses the loop on the exact step an input changes, so every number is the same at any
// frame rate or time scale (camera numbers run at timeScale 1, because the camera eases in wall time).
// Returns { ok, reason?, metrics: {rowId: {value, ok, ...}}, pending: [rowId], summary, log }. FAILS only on rows with
// `enforced: true` that are out of range (or could not be measured).
const D = window.__nezumi.debug;
const T = window.__scriptData;
if (!T || !Array.isArray(T.rows)) return { ok: false, reason: 'no targets: the scenario step needs data: harness/verify/move_targets.json' };
const log = [];
const note = (s) => log.push(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DT = 1 / 60;
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);

const hold = () => D.region('simHold');
const waitFor = async (what, fn, ms = 20000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (fn()) return;
    await sleep(4);
  }
  throw new Error(`timeout waiting for ${what}`);
};
/** Pauses the loop at the end of the first step at or after sim time t (no-op when already paused there). */
const holdAt = async (t) => {
  const h = hold();
  if (h.paused && t <= h.t + 1e-6) return;
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  await waitFor(`sim ${t.toFixed(3)}`, () => {
    const x = hold();
    return x.paused && x.t >= t - 1e-6;
  });
};
/** Disarms any hold and lets the loop run. */
const release = () => D.region('simHold', { cancel: true, release: true });
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const b of ['jump', 'sprint', 'sneak']) D.input(b, false);
};
const player = () => D.state().player;
const rested = () => waitFor('stamina to refill', () => (player()?.stamina ?? 0) >= 0.99, 30000);

const ev = (at, fn) => ({ at, fn });
const fwd = (k = 1) => () => D.input('move', [0, k]);
const back = () => () => D.input('move', [0, -1]);
const stop = () => () => D.input('move', [0, 0]);
const jump = (v) => () => D.input('jump', v);
const both = (...fns) => () => fns.forEach((f) => f());
const sprintFwd = () => both(() => D.input('sprint', true), fwd());

const camClear = [];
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
  await holdAt(hold().t + (o.settle ?? 0.5));
  const t0 = hold().t;
  D.region('moveMetrics', { start: true });
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    await holdAt(t0 + e.at);
    e.fn();
  }
  await holdAt(t0 + end);
  const cam = D.region('cameraInfo');
  if (cam) camClear.push(cam.clear !== false);
  const r = D.region('moveMetrics', { stop: true });
  clearInput();
  release();
  if (o.camera) camSamples.push(...r.samples);
  return r;
}

const V = {};
const detail = {};
const errors = [];
async function measure(name, fn) {
  try {
    await fn();
  } catch (e) {
    errors.push(`${name}: ${String(e && e.message ? e.message : e)}`);
    note(`ERROR ${name}: ${String(e && e.message ? e.message : e)}`);
  }
}
const firstAir = (r) => r.samples.findIndex((s, i) => i > 0 && r.samples[i - 1].grounded && !s.grounded);
const firstLandAfter = (r, i0) => r.samples.findIndex((s, i) => i > i0 && s.grounded);
/** The real landing of a drop: the biggest fall (a sneak over an edge first records a 2 cm bump). */
const mainLanding = (r) => r.summary.landings.reduce((m, l) => (!m || l.fall > m.fall ? l : m), null);
const groundJumpAfter = (r, t) => r.modes.some((m) => m.reason === 'jump' && m.from !== 'air' && m.t >= t - 1e-6);

D.timeScale(4);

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
  const a1 = a.samples.find((s) => s.t > a.t0 + 0.1 + 1e-6 && !s.grounded && s.speed >= 0.5 * walk);
  if (!g0 || !g1 || !a1) throw new Error('no half walk speed reached');
  const tg = g1.t - (g0.t - DT);
  const ta = a1.t - (a.t0 + 0.1);
  V.air_accel_ratio = tg / ta;
  detail.halfWalk = { ground: r4(tg), air: r4(ta) };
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
});
const tApex = () => (typeof V.full_jump_time_to_apex === 'number' && V.full_jump_time_to_apex > 0.08 ? V.full_jump_time_to_apex : 0.2);
/** Full jump pressed at `t`, held up to 0.25 s (released before the apex), and a second press at its apex. */
const doubleJump = (t) => {
  const ta = tApex();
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
  const tPress = r.t0 + tApex();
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
  const ta = tApex();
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
const reach = async (anchor, h, k = 1, dLate = 0) => {
  const walk = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? V.walk_top_speed : 0.9;
  const tj = Math.max(0.05, ((0.55 - 0.25) / walk) * k);
  const ta = tApex();
  const up = Math.min(0.25, ta - 2 * DT);
  const r = await run(anchor, [ev(0, fwd()), ev(tj, jump(true)), ev(tj + up, jump(false)), ev(tj + ta + dLate, jump(true)), ev(tj + ta + dLate + 0.1, jump(false))], 3.0);
  return { on: r.samples.some((s) => s.grounded && s.feet[1] >= h - 0.01), grab: r.modes.some((m) => m.to === 'hang'), top: r4(Math.max(...r.samples.map((s) => s.feet[1]))) };
};
await measure('reach 0.86', async () => {
  const a = await reach('s_step_086', 0.86);
  V.reach_box_086 = a.on;
  detail.box086 = a;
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
const airReverse = async (sprint) => {
  const tj = 0.8;
  const tr = tj + 0.08;
  const r = await run('s_run_lane', [ev(0, sprint ? sprintFwd() : fwd()), ev(tj, jump(true)), ev(tj + 0.2, jump(false)), ev(tr, back())], 2.0, { rest: sprint });
  const tRev = r.t0 + tr;
  const last = r.samples.filter((s) => s.t <= tRev + 1e-6).pop();
  const sign = Math.sign(last.vel[2]);
  const flip = r.samples.find((s) => s.t > tRev && Math.sign(s.vel[2]) === -sign && Math.abs(s.vel[2]) > 0.02);
  return flip ? { t: flip.t - tRev, air: !flip.grounded } : null;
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
await measure('long jump', async () => {
  const tj = 1.2;
  const r = await run('s_run_lane', [ev(0, sprintFwd()), ev(tj, jump(true)), ev(tj + 0.3, jump(false))], 2.8, { rest: true });
  const L = r.summary.landings[0];
  V.long_jump_sprint = L ? L.distance : null;
  const ia = firstAir(r);
  const il = firstLandAfter(r, ia);
  if (ia > 0 && il > ia) {
    const take = r.samples[ia - 1].speed;
    const air = r.samples.slice(ia, il).reduce((m, s) => Math.max(m, s.speed), 0);
    const walk = typeof V.walk_top_speed === 'number' ? V.walk_top_speed : take;
    V.air_top_speed_ratio = air / Math.max(walk, take);
    detail.longJump = { takeoffSpeed: r4(take), airTop: r4(air), takeoffAt: r4(r.samples[ia].t - r.t0) };
  }
  const r2 = await run('s_run_lane', [ev(0, sprintFwd()), ...doubleJump(tj)], 3.0, { rest: true });
  const L2 = r2.summary.landings[0];
  V.long_jump_double = L2 ? L2.distance : null;
  detail.longJumpDouble = { landing: L2 || null, modes: r2.modes.map((m) => [r4(m.t - r2.t0), m.reason]), air: r2.samples.filter((x, i) => !x.grounded && i % 3 === 0).map((x) => [r4(x.t - r2.t0), r4(x.speed), r4(x.move), x.sprint]) };
});
await measure('gap 1.0', async () => {
  // A sprint and a full jump from the deck edge clear the 1.0 m gap.
  const cal = await run('s_gap_100', [ev(0, sprintFwd())], 2.6, { rest: true });
  const ia = firstAir(cal);
  if (ia < 1) throw new Error('the rat never left the gap deck');
  const tEdge = cal.samples[ia - 1].t - cal.t0;
  const r = await run('s_gap_100', [ev(0, sprintFwd()), ev(Math.max(0.05, tEdge - 2 * DT), jump(true)), ev(tEdge + 0.3, jump(false))], tEdge + 1.6, { rest: true });
  const farZ = 3.0 + 1.0;
  V.gap_100_cleared = r.samples.some((s) => s.grounded && s.feet[1] >= 0.29 && s.feet[2] >= farZ - 0.02);
  detail.gap100 = { edgeAt: r4(tEdge), maxZ: r4(Math.max(...r.samples.map((s) => s.feet[2]))) };
});
await measure('gap 2.2', async () => {
  const cal = await run('s_gap_220', [ev(0, sprintFwd())], 2.6, { rest: true });
  const ia = firstAir(cal);
  if (ia < 1) throw new Error('the rat never left the gap deck');
  const tEdge = cal.samples[ia - 1].t - cal.t0;
  const r = await run('s_gap_220', [ev(0, sprintFwd()), ...doubleJump(Math.max(0.05, tEdge - 0.05))], tEdge + 2.0, { rest: true });
  const farZ = 3.0 + 2.2;
  V.gap_220_cleared = r.samples.some((s) => s.grounded && s.feet[1] >= 0.29 && s.feet[2] >= farZ - 0.02);
  detail.gap220 = { edgeAt: r4(tEdge), maxZ: r4(Math.max(...r.samples.map((s) => s.feet[2]))) };
});

// ---- Drop tower: falls, landing kinds and noise, terminal speed.
const dropRun = async (anchor, k = 1, extra = [], o = {}) => run(anchor, [ev(0, fwd(k)), ...extra], 2.4, o);
await measure('drops', async () => {
  for (const [anchor, key] of [['s_drop_020', '020'], ['s_drop_050', '050'], ['s_drop_100', '100'], ['s_drop_250', '250'], ['s_drop_300', '300']]) {
    // The 0.5 m drop runs at time scale 1 (it did when the squash clip ran on rendered frames; clips run on sim steps now).
    const r = await dropRun(anchor, 1, [], key === '050' ? { scale: 1 } : {});
    const L = mainLanding(r);
    if (!L) throw new Error(`${anchor}: no landing`);
    V[`land_${key}_kind`] = L.kind;
    V[`land_noise_${key}`] = L.noise;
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
  detail.drop_100_slow = L ? { speed: L.speed, kind: L.kind } : null;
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

// ---- Ledges 0.10, 0.14, 0.18 m above the full jump apex: grab or not, and the pull up time.
await measure('ledges', async () => {
  const walk = typeof V.walk_top_speed === 'number' && V.walk_top_speed > 0.2 ? V.walk_top_speed : 0.9;
  const tj = Math.max(0.05, (0.45 - 0.2) / walk);
  for (const id of ['010', '014', '018']) {
    const r = await run(`s_ledge_${id}`, [ev(0, fwd()), ev(tj, jump(true)), ev(tj + 0.28, jump(false))], 2.5);
    V[`ledge_grab_${id}`] = r.modes.some((m) => m.to === 'hang');
    const grab = r.modes.find((m) => m.to === 'hang');
    if (grab && V.reach_stretch === undefined) {
      // The back stretches as the paws catch the edge: the most extended summed spine pitch just after the grab (deg).
      const sp = r.samples.filter((s) => s.t >= grab.t - 1e-6 && s.t <= grab.t + 0.2 && typeof s.spine === 'number').map((s) => s.spine);
      if (sp.length > 0) V.reach_stretch = -Math.min(...sp);
      detail.spine = detail.spine || {};
      detail.spine.reachStretch = V.reach_stretch;
    }
    const up = r.modes.find((m) => m.reason === 'pull_up');
    const done = up ? r.modes.find((m) => m.reason === 'mantle_done' && m.t > up.t) : null;
    if (up && done && V.pull_up_time === undefined) V.pull_up_time = done.t - up.t;
  }
});

// ---- Sniff: standing still, the rat sniffs now and then with its back arched.
await measure('sniff', async () => {
  const r = await run('s_run_lane', [], 4.5, { scale: 2 });
  const sp = r.samples.filter((s) => typeof s.spine === 'number').map((s) => s.spine);
  detail.spine = detail.spine || {};
  detail.spine.sniffArch = sp.length > 0 ? r4(Math.max(...sp) - sp[0]) : null;
  detail.sniff = sp.length > 0 ? { still: sp[0], max: Math.max(...sp) } : null;
});

// ---- Towel: floor to the counter top.
await measure('towel', async () => {
  const r = await run('s_towel', [ev(0, fwd())], 6.0);
  const start = r.modes.find((m) => m.to === 'climb');
  const top = r.samples.find((s) => s.grounded && s.feet[1] >= 0.89);
  V.towel_climb_time = start && top ? top.t - start.t : null;
  detail.towel = { climbed: !!start, onTop: !!top };
});

// ---- Camera: framing over the timeScale 1 runs, collision after every run.
if (camSamples.length > 0) {
  const ys = camSamples.map((s) => s.screenY).filter((y) => typeof y === 'number');
  V.cam_framing = ys.length > 0 ? ys.filter((y) => y >= 0.15 && y <= 0.85).length / ys.length : null;
  detail.screenY = ys.length > 0 ? [r4(Math.min(...ys)), r4(Math.max(...ys))] : null;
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
for (const row of T.rows) {
  const v = row.measure ? V[row.measure] : undefined;
  const want = row.range ? { range: row.range } : 'expect' in row ? { expect: row.expect } : {};
  if (v === undefined || v === null) {
    pending.push(row.id);
    metrics[row.id] = { value: null, pending: true, enforced: row.enforced, ...want, ...(row.unit ? { unit: row.unit } : {}) };
    if (row.enforced) failures.push(`${row.id} is enforced but was not measured`);
    continue;
  }
  const ok = row.range ? typeof v === 'number' && v >= row.range[0] - 1e-9 && v <= row.range[1] + 1e-9 : v === row.expect;
  metrics[row.id] = { value: r4(v), ok, enforced: row.enforced, ...want, ...(row.unit ? { unit: row.unit } : {}) };
  if (!ok) outOfRange.push(row.id);
  if (row.enforced && !ok) failures.push(`${row.id} = ${JSON.stringify(r4(v))} (target ${row.range ? `${row.range[0]} to ${row.range[1]}` : JSON.stringify(row.expect)})`);
}
const summary = { rows: T.rows.length, measured: T.rows.length - pending.length, pending: pending.length, outOfRange, enforced: T.rows.filter((r) => r.enforced).map((r) => r.id), errors, detail };
note(`measured ${summary.measured} of ${summary.rows} rows, ${pending.length} pending, ${outOfRange.length} out of range (not enforced unless listed in enforced)`);
if (failures.length > 0) return { ok: false, reason: `enforced move targets out of range: ${failures.join('; ')}`, metrics, pending, summary, log };
return { ok: true, metrics, pending, summary, log };
