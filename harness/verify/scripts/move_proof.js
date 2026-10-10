// Movement feel proof for Anmol (P2-107; TECH.md "Movement presets", "How it is measured"). Input only (debug.input, the
// read only moveMetrics probe, respawn and fixed review cameras as setup). For each preset (Weighty, Balanced, Snappy)
// the same four moves with the same input: a sprint slalom through the posts of the `slalom` station, a 180 degree
// reversal at full sprint, a run to stop from a sprint and a full jump beside the 0.5 m step box. Each move is shot twice
// (a fixed side view and the game's follow camera), 12 frames at timeScale 0.25 on exact sim steps (simHold):
// seq_proof_<preset>_<move>_<side|follow>_<n>.png. Then a few runs at timeScale 4 measure the rest of the table (walk
// start and stop, turn rates, the 0.4 m landing).
// Returns metrics (one row per preset and number; the Weighty ones are checked against move_targets.json), summary.tables
// (one table per preset), summary.sheets (the four contact sheets the `{sheets: true}` step draws, presets in rows, with a
// plot of the paths or speeds on top) and summary.files (move_proof_table.md). Fails when a Weighty number is out of its
// TECH.md range, when a Weighty slalom touches a post, or when the two poses of one move did not run the same sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const TARGETS = (window.__scriptData && window.__scriptData.rows) || [];
const DT = 1 / 60;
const DEG = 180 / Math.PI;
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const r2 = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : n);
const log = [];
const note = (s) => log.push(s);
const wrap = (a) => {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
};
const hold = () => D.region('simHold');
const player = () => D.state().player;
const PRESETS = [
  { id: 'weighty', name: 'Weighty', color: '#f0a040' },
  { id: 'balanced', name: 'Balanced', color: '#4cc3b5' },
  { id: 'snappy', name: 'Snappy', color: '#b48cf0' },
];
const FOLLOW0 = D.region('cameraSettings').follow || 'gentle';
const setFollow = (m) => D.region('cameraSettings', { follow: m });
const INPUTS = ['move', 'sprint', 'jump', 'sneak'];
const clearInput = () => INPUTS.forEach((n) => D.input(n, n === 'move' ? [0, 0] : false));
const course = D.region('courseInfo');
const SLALOM = course && course.numbers && course.numbers.SLALOM;
if (!SLALOM) return { ok: false, reason: 'move_course has no SLALOM (courseInfo.numbers)' };

// ---- The four moves. Times are sim seconds after the first input; `key` is the input the frame times are counted from.
const A35 = (35 / 180) * Math.PI;
const weave = (side) => [Math.sin(A35) * side, Math.cos(A35)]; // stick right (+x) is north with the camera looking east
const SL = { t1: 0.8, T: 0.65, n: 4 };
const slalomEvents = () => {
  const ev = [{ at: 0, input: 'sprint', value: true }, { at: 0, input: 'move', value: [0, 1] }];
  // First half segment north, then a full segment each way; straight on after the last post, let go 0.55 s later.
  let t = SL.t1;
  for (let k = 0; k < SL.n; k++) {
    ev.push({ at: t, input: 'move', value: weave(k % 2 === 0 ? 1 : -1) });
    t += k === 0 ? SL.T / 2 : SL.T;
  }
  ev.push({ at: t, input: 'move', value: [0, 1] });
  ev.push({ at: t + 0.55, input: 'move', value: [0, 0] }, { at: t + 0.55, input: 'sprint', value: false });
  return ev;
};
const frameTimes = (start, every) => Array.from({ length: 12 }, (_, i) => r3(start + i * every));
const MOVES = [
  {
    id: 'slalom',
    title: 'Slalom at a sprint',
    input: 'Sprint east 0.8 s, then the stick 35 degrees north and south of east, switched every 0.65 s (first switch after 0.33 s), straight on after the fourth post, let go 0.55 s later. Camera follow off so the stick means the same world direction for every preset.',
    anchor: 's_slalom',
    follow: 'off',
    // Side: a camera that keeps the rat's x and stays fixed in height and z, so the sideways swing and the bank show
    // against the post line (the posts slide past).
    poses: { side: null, follow: null },
    track: (p) => ({ pos: [p[0], 0.75, SLALOM.z - 1.25], target: [p[0], 0, SLALOM.z - 0.2] }),
    sideName: 'side view (follows the rat along x)',
    crop: { side: [0.25, 0.2, 0.5, 0.5], follow: [0.2, 0.3, 0.6, 0.6] },
    events: slalomEvents(),
    key: 0,
    frames: frameTimes(0.85, 0.25),
    end: 4.4,
  },
  {
    id: 'reversal',
    title: '180 degree reversal at full sprint',
    input: 'Sprint east for 1.2 s (full speed), then the stick straight back (west) and held.',
    anchor: 's_follow_right',
    poses: { side: 'follow_right_reverse_side', follow: null },
    crop: { side: [0.2, 0.24, 0.6, 0.6], follow: [0.2, 0.3, 0.6, 0.6] },
    events: [{ at: 0, input: 'sprint', value: true }, { at: 0, input: 'move', value: [0, 1] }, { at: 1.2, input: 'move', value: [0, -1] }],
    key: 1.2,
    frames: frameTimes(1.23, 0.065),
    end: 2.4,
  },
  {
    id: 'stop',
    title: 'Run to stop from a sprint',
    input: 'Sprint up the run lane for 1.2 s (full speed), then let go of the stick and sprint.',
    anchor: 's_run_lane',
    poses: { side: 'run_lane_stop_side', follow: null },
    crop: { side: [0.18, 0.32, 0.5, 0.5], follow: [0.2, 0.3, 0.6, 0.6] },
    events: [{ at: 0, input: 'sprint', value: true }, { at: 0, input: 'move', value: [0, 1] }, { at: 1.2, input: 'move', value: [0, 0] }, { at: 1.2, input: 'sprint', value: false }],
    key: 1.2,
    frames: frameTimes(1.22, 0.05),
    end: 2.3,
  },
  {
    id: 'jump',
    title: 'Full jump and landing',
    input: 'Standing beside the 0.5 m step box: jump held 0.3 s (a full jump, apex about 0.5 m), no stick.',
    anchor: 's_step_050_beside',
    poses: { side: 'step_050_beside_side', follow: null },
    events: [{ at: 0, input: 'jump', value: true }, { at: 0.3, input: 'jump', value: false }],
    key: 0,
    frames: [1, 2, 3, 6, 12, 18, 24, 28, 31, 33, 36, 42].map((n) => r3(n * DT)),
    end: 1.1,
  },
];

// ---- Runs.
async function rested() {
  if ((player()?.stamina ?? 1) >= 0.99) return;
  await S.until('stamina to refill', () => (player()?.stamina ?? 0) >= 0.99, 60);
}
/**
 * One run of a move: respawn (twice, on a held step, so the step count to the start is exact), the pose's camera, half a
 * second to settle, then the inputs and frames on exact sim steps. Returns the probe recording.
 */
async function run(m, o = {}) {
  S.release();
  clearInput();
  D.timeScale(4);
  setFollow(m.follow || FOLLOW0);
  if (!D.respawn(m.anchor)) throw new Error(`no anchor ${m.anchor}`);
  await rested();
  await S.holdAt(hold().t + DT);
  if (!D.respawn(m.anchor)) throw new Error(`no anchor ${m.anchor}`);
  if (o.camera) D.setCamera(o.camera);
  await S.holdAt(hold().t + 0.5);
  D.timeScale(o.shots ? 0.25 : 4);
  const t0 = hold().t;
  D.region('moveMetrics', { start: true });
  const evs = [
    ...m.events.map((e) => ({ t: t0 + e.at, order: 0, e })),
    ...(o.shots ? m.frames.map((f, i) => ({ t: t0 + f, order: 1, n: i + 1 })) : []),
  ].sort((a, b) => a.t - b.t || a.order - b.order);
  for (const x of evs) {
    await S.holdAt(x.t);
    if (x.e) D.input(x.e.input, x.e.value);
    else {
      if (o.track) D.setCamera(o.track(player().pos));
      await S.frames(2); // the held step drawn
      await window.__shot(`${o.shots}_${x.n}`);
    }
  }
  await S.holdAt(t0 + m.end);
  const r = D.region('moveMetrics', { stop: true });
  clearInput();
  S.release();
  D.timeScale(4);
  return r;
}

// ---- Readings.
const yawOf = (s) => (typeof s.yaw === 'number' ? s.yaw : 0);
const after = (r, t) => r.samples.filter((s) => s.t > r.t0 + t + 1e-6);
const sampleAt = (r, t) => r.samples.find((s) => s.t >= r.t0 + t - 1e-6);
/** Body yaw rate (deg/s) after the input at tIn: over 0.2 s, or until the body is within 3 degrees of where it ends up (as move_feel). */
const turnRate = (r, tIn) => {
  const a = r.samples.filter((s) => s.t <= tIn + 1e-6).pop();
  const end = r.samples[r.samples.length - 1];
  const win = r.samples.filter((s) => s.t > tIn + 1e-6 && s.t <= tIn + 0.2 + 1e-6);
  if (!a || !end || win.length === 0) return null;
  const done = win.find((s) => Math.abs(wrap(yawOf(s) - yawOf(end))) < 3 / DEG);
  const b = done || win[win.length - 1];
  return (Math.abs(wrap(yawOf(b) - yawOf(a))) * DEG) / (b.t - a.t);
};
function reversalOf(r, tR) {
  const tRev = r.t0 + tR;
  const a = r.samples.filter((s) => s.t <= tRev + 1e-6).pop();
  const v0 = Math.hypot(a.vel[0], a.vel[2]);
  const dir = [a.vel[0] / v0, a.vel[2] / v0];
  const xs = r.samples.filter((s) => s.t > tRev + 1e-6 && s.t <= tRev + 1.0 + 1e-6);
  const newYaw = Math.atan2(-dir[0], -dir[1]);
  const face = xs.find((s) => Math.abs(wrap(yawOf(s) - newYaw)) <= 20 / DEG);
  const half = xs.find((s) => -(s.vel[0] * dir[0] + s.vel[2] * dir[1]) >= 0.5 * v0);
  const rel = (s) => [s.feet[0] - a.feet[0], s.feet[2] - a.feet[2]];
  const along = (s) => rel(s)[0] * dir[0] + rel(s)[1] * dir[1];
  const side = (s) => rel(s)[0] * dir[1] - rel(s)[1] * dir[0];
  let maxStep = 0;
  let prev = a;
  for (const s of xs.filter((x) => x.t <= tRev + 0.8 + 1e-6)) {
    maxStep = Math.max(maxStep, Math.abs(wrap(yawOf(s) - yawOf(prev))) * DEG);
    prev = s;
  }
  return {
    speed: v0,
    face: face ? face.t - tRev : null,
    half: half ? half.t - tRev : null,
    overshoot: xs.length ? Math.max(0, ...xs.map(along)) : null,
    offset: xs.length ? Math.max(...xs.filter((s) => s.t <= tRev + 0.8 + 1e-6).map((s) => Math.abs(side(s)))) : null,
    maxStep,
    curve: r.samples.filter((s) => s.t >= tRev - 0.2 - 1e-6 && s.t <= tRev + 1.0 + 1e-6).map((s) => [r3(s.t - tRev), r3(s.vel[0] * dir[0] + s.vel[2] * dir[1])]),
  };
}
/**
 * P2-140: the game camera through the slalom (follow run): the largest change of the arm in 50 ms (3 sim steps) and the
 * largest move of the camera against the pivot in one step (the offset pivot to camera), with the step it happened on.
 * A post that cut the arm used to snap it in (0.28 m in one step on Balanced).
 */
function camJumpOf(r) {
  const sm = r.samples.filter((s) => s.cam && s.pivot && typeof s.arm === 'number');
  let arm = 0;
  let armAt = null;
  let step = 0;
  let stepAt = null;
  for (let i = 1; i < sm.length; i++) {
    const a = sm[i];
    const b = sm[i - 1];
    const k = sm[Math.max(0, i - 3)];
    const da = Math.max(Math.abs(a.arm - k.arm), Math.abs(a.arm - b.arm));
    if (da > arm) { arm = da; armAt = a.t - r.t0; }
    const d = Math.hypot(a.cam[0] - a.pivot[0] - (b.cam[0] - b.pivot[0]), a.cam[1] - a.pivot[1] - (b.cam[1] - b.pivot[1]), a.cam[2] - a.pivot[2] - (b.cam[2] - b.pivot[2]));
    if (d > step) { step = d; stepAt = a.t - r.t0; }
  }
  return { arm, armAt: r3(armAt), step, stepAt: r3(stepAt) };
}
const CAM_JUMP = { arm: 0.1, step: 0.08 };

/** The slalom: post clearance (rat centre to post surface), sideways swing, tightest arc radius, peak bank. */
function slalomOf(r) {
  const posts = SLALOM.posts.map((x) => [x, SLALOM.z]);
  let clear = Infinity;
  const perPost = posts.map(() => Infinity);
  for (const s of r.samples) posts.forEach((p, i) => {
    const d = Math.hypot(s.feet[0] - p[0], s.feet[2] - p[1]) - SLALOM.r;
    perPost[i] = Math.min(perPost[i], d);
    clear = Math.min(clear, d);
  });
  const run = r.samples.filter((s) => s.feet[0] > SLALOM.posts[0] - 1.0 && s.feet[0] < SLALOM.posts[SLALOM.posts.length - 1] + 0.3);
  const lat = run.map((s) => s.feet[2] - SLALOM.z);
  // Arc radius: speed over the body's yaw rate over 6 steps (0.1 s), the smallest in the weave.
  let tight = Infinity;
  for (let i = 6; i < run.length; i++) {
    const rate = Math.abs(wrap(yawOf(run[i]) - yawOf(run[i - 6]))) / (run[i].t - run[i - 6].t);
    if (rate > 0.3) tight = Math.min(tight, run[i].speed / rate);
  }
  const bank = run.length ? Math.max(...run.map((s) => Math.abs(s.bank || 0))) : null;
  return {
    clear,
    perPost: perPost.map(r3),
    swing: lat.length ? Math.max(...lat) - Math.min(...lat) : null,
    tight: Number.isFinite(tight) ? tight : null,
    bank,
    path: r.samples.filter((s, i) => i % 2 === 0).map((s) => [r3(s.feet[0]), r3(s.feet[2])]),
  };
}
function jumpOf(r) {
  const press = r.samples.find((s) => s.jump);
  const j = r.modes.find((m) => m.reason === 'jump');
  const land = r.summary.landings.reduce((m, l) => (!m || l.fall > m.fall ? l : m), null);
  const rec = r.samples.filter((s) => (s.recover || 0) > 0);
  const y0 = r.samples[0].support;
  return {
    gather: press && j ? j.t - press.t : null,
    gatherDrop: press && j ? Math.max(0, ...r.samples.filter((s) => s.t >= press.t - 1e-6 && s.t < j.t - 1e-6).map((s) => s.drop || 0)) : null,
    apex: Math.max(...r.samples.map((s) => s.feet[1])) - y0,
    fall: land ? land.fall : null,
    landAt: land ? land.t : null,
    recover: rec.length * DT,
    squash: Math.max(0, ...r.samples.map((s) => s.squash || 0)),
    curve: r.samples.map((s) => [r3(s.t - r.t0), r3(s.feet[1] - y0)]),
  };
}
const samePath = (a, b) => {
  const n = Math.min(a.samples.length, b.samples.length);
  let d = 0;
  for (let i = 0; i < n; i++) d = Math.max(d, Math.hypot(a.samples[i].feet[0] - b.samples[i].feet[0], a.samples[i].feet[2] - b.samples[i].feet[2]));
  return { d, n, lens: [a.samples.length, b.samples.length] };
};

// ---- Measure and shoot.
const P = {}; // preset -> number key -> value
const extra = {}; // preset -> plots and notes
const errors = [];
const determinism = {};
const timing = {};
async function step(name, fn) {
  const w0 = performance.now();
  try {
    await fn();
  } catch (e) {
    errors.push(`${name}: ${String(e && e.message ? e.message : e)}`);
    note(`ERROR ${name}: ${String(e && e.message ? e.message : e)}`);
  }
  timing[name] = Math.round(performance.now() - w0);
}

D.hud(false);
try {
  for (const pr of PRESETS) {
    if (D.region('movePreset', { name: pr.id }).name !== pr.id) throw new Error(`preset ${pr.id} did not switch`);
    const V = (P[pr.id] = {});
    const X = (extra[pr.id] = {});
    for (const m of MOVES) {
      await step(`${pr.id} ${m.id}`, async () => {
        const runs = {};
        for (const [pose, camera] of Object.entries(m.poses)) runs[pose] = await run(m, { camera, track: pose === 'side' ? m.track : null, shots: `seq_proof_${pr.id}_${m.id}_${pose}` });
        const same = samePath(runs.side, runs.follow);
        determinism[`${pr.id}_${m.id}`] = { maxFeetDiff: r3(same.d * 1000) / 1000, samples: same.lens };
        if (same.d > 0.002 || same.lens[0] !== same.lens[1]) throw new Error(`the side and follow runs differ (feet ${r3(same.d)} m, samples ${same.lens.join(' vs ')})`);
        const r = runs.side;
        if (m.id === 'slalom') {
          const x = slalomOf(r);
          V.slalom_post_clearance = x.clear;
          V.slalom_swing = x.swing;
          V.slalom_tightest_arc = x.tight;
          V.slalom_bank_peak = x.bank;
          X.slalom = x;
          const cj = camJumpOf(runs.follow);
          V.slalom_cam_arm = cj.arm;
          V.slalom_cam_step = cj.step;
          X.slalomCam = cj;
          note(`${pr.id} slalom camera: arm change ${r3(cj.arm)} m in 50 ms at ${cj.armAt} s, camera step ${r3(cj.step)} m at ${cj.stepAt} s`);
        } else if (m.id === 'reversal') {
          const x = reversalOf(r, m.key);
          V.sprint_reverse_time = x.half;
          V.sprint_reverse_face = x.face;
          V.sprint_reverse_overshoot = x.overshoot;
          V.sprint_reverse_offset = x.offset;
          V.reverse_max_yaw_step = x.maxStep;
          X.reversal = x;
        } else if (m.id === 'stop') {
          V.sprint_time_to_90 = r.summary.timeTo90;
          V.sprint_stop_time = r.summary.stopTime;
          V.sprint_stop_dist = r.summary.stopDistance;
          X.stopTop = r.summary.topSpeed;
          const tRel = r.t0 + m.key;
          X.stopCurve = r.samples.filter((s) => s.t >= tRel - 0.2 - 1e-6 && s.t <= tRel + 0.8 + 1e-6).map((s) => [r3(s.t - tRel), r3(s.speed)]);
          X.stopLean = Math.max(0, ...after(r, m.key).map((s) => -(s.lean || 0)));
        } else if (m.id === 'jump') {
          const x = jumpOf(r);
          V.jump_gather_delay = x.gather;
          V.jump_gather_drop = x.gatherDrop;
          V.land_recover_full = x.recover;
          V.land_squash_full = x.squash;
          X.jump = x;
        }
      });
    }
    // The rest of the table at timeScale 4, no shots (as move_feel measures them).
    await step(`${pr.id} walk`, async () => {
      const r = await run({ anchor: 's_run_lane', events: [{ at: 0, input: 'move', value: [0, 1] }, { at: 1.6, input: 'move', value: [0, 0] }], end: 2.4 });
      V.walk_time_to_90 = r.summary.timeTo90;
      V.walk_stop_time = r.summary.stopTime;
      V.walk_stop_dist = r.summary.stopDistance;
    });
    for (const sprint of [false, true]) {
      await step(`${pr.id} turn ${sprint ? 'sprint' : 'walk'}`, async () => {
        const tT = sprint ? 1.3 : 1.2;
        const evs = [{ at: 0, input: 'move', value: [0, 1] }, { at: tT, input: 'move', value: [1, 0] }];
        if (sprint) evs.push({ at: 0, input: 'sprint', value: true });
        const r = await run({ anchor: 's_follow_right', events: evs, end: tT + 0.9 });
        const a = r.samples.filter((s) => s.t <= r.t0 + tT + 1e-6).pop();
        const rate = turnRate(r, r.t0 + tT);
        if (sprint) {
          V.turn_rate_sprint = rate;
          V.sprint_turn_radius = rate && a ? a.speed / (rate / DEG) : null;
        } else V.turn_rate_walk = rate;
      });
    }
    await step(`${pr.id} landing 0.4 m`, async () => {
      const r = await run({ anchor: 's_drop_040', events: [{ at: 0, input: 'move', value: [0, 1] }], end: 1.6 });
      V.land_recover_040 = r.samples.filter((s) => (s.recover || 0) > 0).length * DT;
    });
  }
} finally {
  clearInput();
  S.release();
  D.timeScale(1);
  setFollow(FOLLOW0);
  D.region('movePreset', { name: D.region('movePreset').default });
}

// ---- The table: every number with its TECH.md target (move_targets.json rows) per preset.
const ROWS = [
  { key: 'walk_time_to_90', label: 'Time to 90% of walk speed from standing', unit: 's' },
  { key: 'sprint_time_to_90', label: 'Time to 90% of sprint speed from standing', unit: 's' },
  { key: 'walk_stop_time', label: 'Stop from walk: time', unit: 's' },
  { key: 'walk_stop_dist', label: 'Stop from walk: distance', unit: 'm' },
  { key: 'sprint_stop_time', label: 'Stop from sprint: time', unit: 's' },
  { key: 'sprint_stop_dist', label: 'Stop from sprint: distance (skid)', unit: 'm', target: 'sprint_skid' },
  { key: 'turn_rate_walk', label: 'Turn rate at walk', unit: 'deg/s' },
  { key: 'turn_rate_sprint', label: 'Turn rate at sprint', unit: 'deg/s' },
  { key: 'sprint_turn_radius', label: 'Sprint turn radius', unit: 'm' },
  { key: 'sprint_reverse_time', label: 'Reversal at sprint: time to 50% speed the new way', unit: 's' },
  { key: 'sprint_reverse_face', label: 'Reversal at sprint: time to face the new way', unit: 's' },
  { key: 'jump_gather_delay', label: 'Jump gather: press to take off', unit: 's' },
  { key: 'land_recover_full', label: 'Landing recovery after the full jump (0.5 m fall)', unit: 's' },
  { key: 'land_recover_040', label: 'Landing recovery after a 0.4 m drop', unit: 's' },
  { key: 'slalom_post_clearance', label: 'Slalom: closest pass, rat centre to post', unit: 'm' },
  { key: 'slalom_tightest_arc', label: 'Slalom: tightest arc radius', unit: 'm' },
  { key: 'slalom_bank_peak', label: 'Slalom: peak bank', unit: 'deg' },
  { key: 'slalom_cam_arm', label: 'Slalom game camera: largest arm change in 50 ms', unit: 'm' },
  { key: 'slalom_cam_step', label: 'Slalom game camera: largest jump against the pivot in one step', unit: 'm' },
];
const PREFIX = { weighty: 'w', balanced: 'b', snappy: 's' };
/** The move_targets.json row for a preset and number: `<p>_<key>`, or (Snappy) the old preset 'all' row of that measure. */
function targetRow(preset, row) {
  const measure = row.target || row.key;
  const own = TARGETS.find((t) => t.id === `${PREFIX[preset]}_${row.key}` || (t.preset === preset && t.measure === measure));
  if (own) return own;
  if (preset === 'snappy') return TARGETS.find((t) => t.measure === measure && (!t.preset || t.preset === 'all' || t.preset === 'snappy') && !/^[wb]_/.test(t.id)) || null;
  return null;
}
const fmt = (v, unit) => {
  if (typeof v !== 'number') return 'none';
  if (unit === 'deg/s' || unit === 'deg') return `${Math.round(v)} ${unit}`;
  if (unit === 'mm') return `${v.toFixed(1)} mm`;
  return `${v.toFixed(unit === 's' && v < 0.1 ? 3 : 2)} ${unit}`;
};
const metrics = {};
const tables = {};
const outOfRange = [];
for (const pr of PRESETS) {
  tables[pr.id] = ROWS.map((row) => {
    const v = P[pr.id] ? P[pr.id][row.key] : undefined;
    const t = targetRow(pr.id, row);
    const range = t && Array.isArray(t.range) ? t.range : null;
    const ok = range ? typeof v === 'number' && v >= range[0] - 1e-9 && v <= range[1] + 1e-9 : typeof v === 'number';
    const id = `proof_${PREFIX[pr.id]}_${row.key}`;
    // Weighty is the default and its rows are enforced (P2-106): out of range fails here too. The others are reported.
    const enforced = pr.id === 'weighty' && !!range;
    metrics[id] = { value: r3(v ?? null), unit: row.unit, range, target: t ? t.target : null, ok, enforced, preset: pr.id, label: row.label };
    if (enforced && !ok) outOfRange.push(`${id} ${r3(v)} not in ${range.join('..')}`);
    return { measure: row.label, value: r3(v ?? null), unit: row.unit, target: t ? t.target : null, ok: range ? ok : null };
  });
}
const wClear = P.weighty ? P.weighty.slalom_post_clearance : null;
// The capsule is 3 cm round: anything over 4 cm from the post surface never touched it.
if (!(typeof wClear === 'number' && wClear > 0.04)) outOfRange.push(`Weighty slalom passes ${r3(wClear)} m from a post (needs over 0.04 m)`);
// P2-140: no camera jump in the slalom on any preset (a post cutting the arm is held, eased or ridden over, never a snap).
for (const pr of PRESETS) {
  const c = extra[pr.id] && extra[pr.id].slalomCam;
  if (!c) continue;
  if (c.arm > CAM_JUMP.arm) outOfRange.push(`${pr.name} slalom: the camera arm changed ${r3(c.arm)} m in 50 ms at ${c.armAt} s (limit ${CAM_JUMP.arm})`);
  if (c.step > CAM_JUMP.step) outOfRange.push(`${pr.name} slalom: the camera jumped ${r3(c.step)} m against the pivot in one step at ${c.stepAt} s (limit ${CAM_JUMP.step})`);
}

// ---- Contact sheets: per move, the side view rows then the game camera rows, presets in the same order in each.
const val = (p, k, unit) => fmt(P[p] ? P[p][k] : null, unit);
const notesFor = {
  slalom: (p) => [`closest pass ${val(p, 'slalom_post_clearance', 'm')}`, `tightest arc ${val(p, 'slalom_tightest_arc', 'm')}`, `peak bank ${val(p, 'slalom_bank_peak', 'deg')}`],
  reversal: (p) => [`faces back in ${val(p, 'sprint_reverse_face', 's')}`, `50% speed back in ${val(p, 'sprint_reverse_time', 's')}`, `slides on ${val(p, 'sprint_reverse_overshoot', 'm')}, U ${val(p, 'sprint_reverse_offset', 'm')}`],
  stop: (p) => [`stops in ${val(p, 'sprint_stop_time', 's')}`, `skids ${val(p, 'sprint_stop_dist', 'm')}`, `leans back ${fmt(extra[p] && extra[p].stopLean, 'deg')}`],
  jump: (p) => [`take off after ${val(p, 'jump_gather_delay', 's')}`, `crouch ${fmt(P[p] && P[p].jump_gather_drop, 'mm')}, squash ${fmt(P[p] && P[p].land_squash_full, 'mm')}`, `recovery ${val(p, 'land_recover_full', 's')}`],
};
const timeLabel = (m) => m.frames.map((f) => {
  const d = f - m.key;
  return m.key === 0 && m.id === 'slalom' ? `${d.toFixed(2)} s` : d < 0.1 ? `+${Math.round(d * 1000)} ms` : `+${d.toFixed(2)} s`;
});
const plots = {
  slalom: () => ({
    kind: 'path',
    title: 'Paths from above (north up)',
    xLabel: 'x (m, east)',
    yLabel: 'z (m, north)',
    height: 420,
    marks: SLALOM.posts.map((x, i) => ({ x, y: SLALOM.z, label: `post ${i + 1}` })),
    series: PRESETS.map((pr) => ({ label: pr.name, color: pr.color, pts: (extra[pr.id].slalom || { path: [] }).path.map((p) => [p[0], p[1]]) })),
  }),
  reversal: () => ({
    kind: 'xy',
    title: 'Speed along the sprint, stick back at 0',
    xLabel: 's after the stick back',
    yLabel: 'speed along the old way (m/s), below 0 is the new way',
    height: 340,
    zeroY: true,
    series: PRESETS.map((pr) => ({ label: pr.name, color: pr.color, pts: (extra[pr.id].reversal || { curve: [] }).curve })),
  }),
  stop: () => ({
    kind: 'xy',
    title: 'Speed over time, let go at 0',
    xLabel: 's after letting go',
    yLabel: 'speed (m/s)',
    height: 320,
    series: PRESETS.map((pr) => ({ label: pr.name, color: pr.color, pts: extra[pr.id].stopCurve || [] })),
  }),
  jump: () => ({
    kind: 'xy',
    title: 'Feet height over time, press at 0',
    xLabel: 's after the press',
    yLabel: 'feet height (m)',
    height: 320,
    series: PRESETS.map((pr) => ({ label: pr.name, color: pr.color, pts: (extra[pr.id].jump || { curve: [] }).curve })),
  }),
};
const POSE_NAME = { side: 'side view', follow: 'game camera' };
const sheets = MOVES.map((m) => ({
  name: `proof_${m.id}`,
  tile: [320, 180],
  title: `${m.title}: Weighty, Balanced and Snappy, the same input`,
  subtitle: m.input,
  times: timeLabel(m),
  timesLabel: m.id === 'slalom' ? 'time after the sprint start' : m.id === 'jump' ? 'time after the press' : m.id === 'reversal' ? 'time after the stick back' : 'time after letting go',
  plot: plots[m.id](),
  rows: Object.keys(m.poses).flatMap((pose, gi) => PRESETS.map((pr, i) => ({
    label: pr.name,
    color: pr.color,
    sub: pose === 'side' && m.sideName ? m.sideName : POSE_NAME[pose],
    crop: m.crop ? m.crop[pose] : undefined,
    note: notesFor[m.id](pr.id),
    gap: gi > 0 && i === 0,
    shots: m.frames.map((_, k) => `seq_proof_${pr.id}_${m.id}_${pose}_${k + 1}`),
  }))),
}));

// ---- The markdown table for Anmol (plain English, no em dashes).
const md = [];
md.push('# Movement feel proof (P2-107)', '');
md.push('Measured in the game on the movement test course with the same input for each preset. Weighty is the default. Targets are the TECH.md "Movement presets" ranges (Snappy shows its old rows where one exists).', '');
md.push('## At a glance', '', '| Measure | Weighty | Balanced | Snappy |', '|---|---|---|---|');
for (const row of ROWS) md.push(`| ${row.label} | ${PRESETS.map((pr) => val(pr.id, row.key, row.unit)).join(' | ')} |`);
for (const pr of PRESETS) {
  md.push('', `## ${pr.name}`, '', '| Measure | Measured | Target | In range |', '|---|---|---|---|');
  for (const t of tables[pr.id]) md.push(`| ${t.measure} | ${fmt(t.value, t.unit)} | ${t.target || 'no target'} | ${t.ok === null ? 'not judged' : t.ok ? 'yes' : 'NO'} |`);
}
md.push('', '## Contact sheets', '', ...MOVES.map((m) => `- proof_${m.id}.png: ${m.title.toLowerCase()}. ${m.input}`), '');
md.push('Each sheet has the side view rows first, then the game camera rows, in the order Weighty, Balanced, Snappy. The plot on top compares the three presets.', '');

const ok = errors.length === 0 && outOfRange.length === 0;
return {
  ok,
  reason: ok ? null : [...errors, ...outOfRange].join('; '),
  log,
  metrics,
  pending: [],
  summary: {
    tables,
    determinism,
    timing,
    errors,
    outOfRange,
    detail: Object.fromEntries(PRESETS.map((pr) => [pr.id, {
      slalom: extra[pr.id].slalom ? { perPost: extra[pr.id].slalom.perPost, swing: r3(extra[pr.id].slalom.swing) } : null,
      reversal: extra[pr.id].reversal ? { speed: r3(extra[pr.id].reversal.speed), overshoot: r3(extra[pr.id].reversal.overshoot), offset: r3(extra[pr.id].reversal.offset), maxYawStep: r3(extra[pr.id].reversal.maxStep) } : null,
      stop: { top: r3(extra[pr.id].stopTop), leanBack: r3(extra[pr.id].stopLean) },
      jump: extra[pr.id].jump ? { apex: r3(extra[pr.id].jump.apex), fall: r3(extra[pr.id].jump.fall), landAt: r3(extra[pr.id].jump.landAt), squash: r3(extra[pr.id].jump.squash), gatherDrop: r3(extra[pr.id].jump.gatherDrop) } : null,
    }])),
    sheets,
    files: [{ name: 'move_proof_table.md', text: md.join('\n') }],
  },
};
