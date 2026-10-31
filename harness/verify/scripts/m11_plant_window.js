// M11 "Golden Dragon" (P5-074), the bagman's counting window. Page-side: the body of an async function. The scenario starts
// M11 at cp_duct (in the tin duct over the staff corridor, the capsule back in the mouth). Rules (VERIFY.md autopilot): the
// rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events, the HUD and region('aiState').
//   A  From the duct onto the steel cabinet at a sneak (the cover spot over his desk): no look up from the arrival. Turned to
//      face him: a shot while he glances up (HUD watch meter "Looking up", amber) and one while he counts (green, "Head
//      down, counting"). As a window starts, two walking steps on the steel: he looks up at once (ai:glance why heard) and
//      the meter says "He heard you" (red). Still until he calms and counts again.
//   B  As the next counting window starts, at a sneak: off the cabinet onto the desk, to the cigarette box, Drop it in. The
//      capsule goes in before the window ends; no glance up while Haru sneaks; the window is at least 1.5x the sneak.
//   Shots m11_plant_up, m11_plant_count, m11_plant_heard, m11_plant_box. The times are quoted in the summary.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const CAPSULE = 'm04_capsule_prop';
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const watch = () => D.ui('state').hud.watch;
const bagman = () => {
  const g = D.region('aiState', { id: 'bagman' });
  return Array.isArray(g) ? g[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const ctx = () => {
  const b = bagman();
  const w = watch();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} carrying ${player().carrying} focus ${player().focus}, bagman ${b ? `${b.state} meter ${b.meter.toFixed(2)} seated ${b.seated} counting ${JSON.stringify(b.counting)} age ${b.age.toFixed(1)}` : 'none'}, watch ${JSON.stringify(w)}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const goto = async (x, z, tol = 0.06, simSec = 20, sneak = true) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    D.input('sneak', sneak);
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    move(x - p[0], z - p[2]);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
};
const onTop = (h) => () => player().mode === 'ground' && Math.abs(pos()[1] - h) < 0.04;
const calmCounting = () => {
  const b = bagman();
  const c = b?.counting;
  return !!b && b.seated && (b.state === 'idle' || b.state === 'patrol') && b.meter < 0.05 && !!c && c.eyesDown && c.why === null;
};
const glancesSince = (t) => D.events().filter((e) => e.t >= t && e.type === 'ai:glance' && e.data?.id === 'bagman');
const r2 = (n) => Math.round(n * 100) / 100;
// The bagman's head over his chair (seated eye height about 1.2 m): the camera turns toward it.
const HEAD = [18.55, 1.2, 9.85];
const headSeen = () => {
  const c = D.region('cameraSees', { point: HEAD });
  const sp = D.region('screenOf', { points: [HEAD] });
  const pt = sp && sp.pts ? sp.pts[0] : null;
  return { c, pt, h: sp ? sp.h : 720 };
};
/** His head's screen point is clear of the rat's drawn body box (by 30 px). */
const clearOfRat = (pt) => {
  const r = D.region('ratBox');
  if (!r || !pt) return true;
  return pt.x < r.x0 - 30 || pt.x > r.x1 + 30 || pt.y < r.y0 - 30 || pt.y > r.y1 + 30;
};
/** Tilted (look input only) until his head is in view, unblocked, in the frame's middle band. */
const tilt = async () => {
  for (let i = 0; i < 240; i++) {
    const { c, pt, h } = headSeen();
    if (c && !c.blocked && pt && pt.on && pt.y > 0.3 * h && pt.y < 0.7 * h) break;
    // Head low in the frame or hidden under the edge: look down (screen y down is look y +); high: look up.
    const want = !pt ? 1 : pt.y > 0.5 * h || (c && c.blocked) ? 1 : -1;
    D.input('look', [0, 0.8 * want]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(10);
};
/** The camera turned toward his head (the rat a little off the line so it does not cover him), then tilted to show him. */
const faceHim = async () => {
  const p = pos();
  const yaw = Math.atan2(HEAD[0] - p[0], HEAD[2] - p[2]);
  for (const off of [0.32, -0.32, 0.5, -0.5, 0]) {
    await turnTo(yaw + off);
    await tilt();
    const { c, pt } = headSeen();
    if (c && !c.blocked && pt && pt.on && clearOfRat(pt)) break;
  }
  const { c, pt } = headSeen();
  note(`faced him: camera ${JSON.stringify(D.region('cameraInfo'))?.slice(0, 200)} head ${JSON.stringify(pt)} sees ${JSON.stringify(c)}`);
  return { c, pt };
};
/** Waits for his head to go down (a glance just ended): the start of a counting window. */
const windowStart = async (what) => {
  await until(`${what}: a glance up`, () => {
    const c = bagman()?.counting;
    return !!c && c.up && c.why === 'glance';
  }, 20);
  await until(`${what}: his head down again`, calmCounting, 8);
};

try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M11' || m0.checkpoint !== 'cp_duct') return fail(`not M11 at cp_duct: ${m0.id} ${m0.checkpoint}`);
  await until('the capsule in the mouth', () => player().carrying === CAPSULE, 5);
  await until('the bagman at his desk', () => bagman()?.seated === true, 10);
  note(`at cp_duct: ${ctx()}`);

  // ---- A: to the cover spot at a sneak (no look up from the arrival).
  const tA = S.clock().t;
  await goto(19.23, 8.3, 0.06, 30);
  await goto(19.5, 8.3, 0.08, 8);
  await until('on the cabinet', onTop(1.8), 4);
  await goto(19.32, 8.45, 0.05, 6);
  await S.waitSim(0.6);
  const heardOnWay = glancesSince(tA).filter((e) => e.data.up && e.data.why === 'heard');
  if (heardOnWay.length) return fail(`a sneak from the duct onto the cabinet made him look up: ${JSON.stringify(heardOnWay)}`);
  note(`at the cover spot: ${ctx()}`);
  const f0 = await faceHim();
  if (!f0.c || f0.c.blocked || !f0.pt || !f0.pt.on) return fail(`his head is not in view from the cover spot: ${JSON.stringify(f0)}`);
  const w0 = watch();
  if (!w0 || !w0.shown || w0.id !== 'bagman') return fail(`no watch meter at the cover spot (1.6 m from him): ${JSON.stringify(w0)}`);

  // His own glance up: shot, the meter amber "Looking up".
  await until('a glance up', () => {
    const b = bagman();
    return !!b?.counting && b.counting.why === 'glance' && b.counting.lift > 0.95;
  }, 20);
  const wUp = watch();
  const hsUp = headSeen().pt;
  await S.shot('m11_plant_up');
  note(`glance up: watch ${JSON.stringify(wUp)}, head on screen ${JSON.stringify(hsUp)}`);
  if (wUp.phase !== 'up' || wUp.why !== 'glance' || wUp.label !== 'Looking up' || wUp.band !== 'amber') return fail(`the meter during a glance: ${JSON.stringify(wUp)}`);
  if (!hsUp || !hsUp.on) return fail(`his head is off screen in the glance shot: ${JSON.stringify(hsUp)}`);

  // Counting: shot, the meter green "Head down, counting".
  await until('his head down', calmCounting, 8);
  await S.waitSim(0.8);
  const wDown = watch();
  await S.shot('m11_plant_count');
  note(`counting: watch ${JSON.stringify(wDown)}`);
  if (wDown.phase !== 'down' || wDown.label !== 'Head down, counting' || wDown.band !== 'green') return fail(`the meter while he counts: ${JSON.stringify(wDown)}`);

  // A loud step: at the next window start, two walking steps on the steel.
  await windowStart('loud');
  const tLoud = S.clock().t;
  const loudLeft = bagman().counting.left;
  // East along the cabinet top at a walk (0.35 m: two or three steps on the steel), then still.
  await goto(19.67, 8.35, 0.05, 3, false);
  D.input('sneak', true);
  await S.waitSim(0.4);
  const heardAt = glancesSince(tLoud).find((x) => x.data.up) ?? null;
  // The first walking step on the steel (a step noise of a walk: 1.4 m x metal 1.4).
  const step1 = D.events().find((e) => e.t >= tLoud && e.type === 'noise:emit' && e.data?.kind === 'step' && e.data.surface === 'metal' && Math.abs(e.data.pos[1] - 1.8) < 0.05 && e.data.radius > 1.0) ?? null;
  const wHeard = watch();
  await S.shot('m11_plant_heard');
  note(`loud: window had ${r2(loudLeft)} s left; first walking step ${JSON.stringify(step1)}; glance ${JSON.stringify(heardAt)}; watch ${JSON.stringify(wHeard)}; ${ctx()}`);
  if (!heardAt || heardAt.data.why !== 'heard') return fail(`walking steps on the steel did not make him look up (heard): ${JSON.stringify(heardAt)}`);
  if (!step1) return fail('no walking step noise on the steel');
  if (heardAt.t - step1.t > 0.2) return fail(`he looked up ${r2(heardAt.t - step1.t)} s after the first loud step (not at once)`);
  if (heardAt.t - tLoud > loudLeft - 0.5) return fail('the loud check ran into his own glance: not a test of the noise');
  if (wHeard.phase !== 'up' || !['heard'].includes(wHeard.why) || wHeard.label !== 'He heard you' || wHeard.band !== 'red') return fail(`the meter after a loud step: ${JSON.stringify(wHeard)}`);
  // Back to the cover spot at a sneak, still until he calms down and counts again.
  await goto(19.32, 8.45, 0.05, 6);
  if (M().checkpoint !== 'cp_duct' || M().status !== 'running') return fail(`the run changed after the loud step: ${JSON.stringify(M())}`);
  await until('him calm and counting again', calmCounting, 30);
  note(`calm again: ${ctx()}`);

  // ---- B: from the cover spot at the start of a window, at a sneak, to the box.
  await windowStart('plant');
  const t0 = S.clock().t;
  const c0 = bagman().counting;
  const winEnd = t0 + c0.left;
  note(`window start: ${r2(c0.left)} s of counting (${ctx()})`);
  await goto(19.3, 8.82, 0.08, 6);
  await until('on the desk', onTop(0.72), 4);
  await goto(18.69, 8.99, 0.04, 8);
  await until('the Drop it in prompt', () => player().focus === 'm11_cig_box', 3);
  const tBox = S.clock().t;
  await faceHim();
  const wBox = watch();
  await S.shot('m11_plant_box');
  D.input('interact', true);
  await S.frames(2);
  D.input('interact', false);
  const del = await until('the capsule in the box', () => D.events().find((e) => e.t >= t0 && e.type === 'capsule_delivered'), 3);
  const tPlant = del.t;
  const ups = glancesSince(t0).filter((e) => e.data.up && e.t <= tPlant);
  const seen = D.events().find((e) => e.t >= t0 && (e.type === 'capsule_seen' || e.type === 'bagman_saw_drop'));
  const sneakTime = tBox - t0;
  const summary = { window: r2(c0.left), sneakToBox: r2(sneakTime), plantedAfter: r2(tPlant - t0), leftAtPlant: r2(winEnd - tPlant), ratio: r2(c0.left / sneakTime), loudStepToLookUp: r2(heardAt.t - step1.t) };
  note(`planted: ${JSON.stringify(summary)}; watch at the box ${JSON.stringify(wBox)}; ups ${JSON.stringify(ups)}`);
  if (seen) return fail(`the drop was seen: ${JSON.stringify(seen)}`);
  if (ups.length) return fail(`he looked up while Haru sneaked to the box: ${JSON.stringify(ups)}`);
  if (wBox.phase !== 'down') return fail(`the meter at the box: ${JSON.stringify(wBox)}`);
  if (winEnd - tPlant < 0.5) return fail(`planted with only ${r2(winEnd - tPlant)} s of the window left`);
  if (c0.left < 1.5 * sneakTime) return fail(`the window (${r2(c0.left)} s) is under 1.5x the sneak to the box (${r2(sneakTime)} s)`);
  if (!M().done.includes('m11_box')) return fail('the box objective is not done');
  return { ok: true, log, summary };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('interact', false);
  D.timeScale(1);
}
