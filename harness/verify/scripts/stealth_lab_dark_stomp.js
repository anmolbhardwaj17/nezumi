// Stealth lab, stomp in the dark (P2-012). Page-side: the body of an async function. SHOT SCRIPT: it stages the alert with the
// debug command region('aiAlert') (the cook spots the rat as if it had been seen), so it is a look at the stomp warning on a
// black night floor, not a proof of play (stealth_lab_alert and stealth_lab_escape are the input only proofs).
// The rat stands still in the dark strip at the west wall (light under 0.25). Shot stealth_lab_stomp_dark at the wind-up.
// Timing (P2-122): the scenario runs in lockstep, the script steers once per render frame and every wait is a game
// condition or sim time with a timeout in sim seconds (window.__sim, harness/verify/scripts/lib/sim.js). Shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
// P2B-116: a still after a staged catch must never land in the caught flow's wall clock fade to black (P2B-115): every
// such still goes through clearShot, which waits for #fade-overlay to be clear (wall capped, so a held sim is fine).
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name, take = S.shot) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return take(name);
};
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
// The event log keeps only the last 600 entries, so index slices go stale: mark a moment with `mark()` and read with `since(t)`.
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const ui = () => D.ui('state');
const hud = () => ui().hud;
const missionState = () => D.mission('state');
const now = () => S.clock().t;

const camYaw = () => D.region('cameraYaw');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
// Turns the camera (look input only) to a world yaw; the first call measures which way a positive look turns it.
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
const stop = () => D.input('move', [0, 0]);
// A timeout says where the rat and the cook are and whether the game is paused (a paused game freezes sim time).
const why = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} hidden ${player().hidden} focus ${player().focus}, cook ${g ? `${g.state} meter ${g.meter} age ${g.age.toFixed(1)} at ${JSON.stringify(g.pos)}` : 'none'}, paused ${ui().paused}`;
};
/** Waits on a condition polled per frame; `simSec` of sim (o.paused: the sim stands still, only the wall cap counts). */
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
/** Steers once per render frame; `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 50)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 50} s of sim (${why()})`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await S.waitSim(o.settle ?? 0.2);
};
const shot = S.shot;
// Turn the camera toward the cook (the follow camera then shows him in the frame).
const lookAtCook = async () => {
  stop();
  const g = guard();
  const p = pos();
  await turnTo(Math.atan2(g.pos[0] - p[0], g.pos[2] - p[2]));
};
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** A press held for whole render frames (each frame is polled once). */
const press = (action, frameCount = 5) => S.press(action, frameCount);
const anchor = (name) => D.region('anchorPos', { name });
// Sim exact holds (P2-057): the jump height depends on how long jump is held.
const simPress = S.simPress;
const simRelease = S.release;

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().mission !== 'LAB') return fail(`mission is ${D.state().mission}, not LAB`);
  const e0 = mark();
  await goto(-2.5, 0.0, { sneak: true, tol: 0.08, timeout: 40 });
  await until('the cook calm and patrolling', () => guard().state === 'patrol' && guard().meter < 0.02, 60);
  note(`rat at ${pos().map((n) => +n.toFixed(2))}, light ${player().light.toFixed(2)}; cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  if (player().light >= 0.25) return fail(`the wall strip is not dark (light ${player().light})`);
  // Wait until the cook is within 4.6 m, then stage the alert (he runs the rest).
  await until('the cook near', () => dist2(guard().pos, pos()) < 4.6, 80);
  D.region('aiAlert', { id: 'cook' });
  D.timeScale(0.25);
  let shotDone = false;
  let failed = null;
  const t0 = now();
  while (now() - t0 < 15 && !failed) {
    const g = guard();
    if (g.attack === 'windup' && !shotDone) {
      shotDone = true;
      note(`wind-up in the dark: cook ${JSON.stringify(g.pos)}, spot ${JSON.stringify(g.stompSpot)}, rat ${pos().map((n) => +n.toFixed(2))}, light ${player().light.toFixed(2)}`);
      // Hold the sim 0.4 s into the wind-up (foot raised) for the shot, so a slow frame cannot step past it (P2-070).
      if (g.attackT <= 0.4) {
        await S.holdAt(S.hold().t + (0.4 - g.attackT));
        await clearShot('stealth_lab_stomp_dark', window.__shot);
        simRelease();
      } else note(`wind-up shot missed (polled at ${g.attackT})`);
    }
    failed = since(e0).find((e) => e.type === 'fail');
    await S.frames(1);
  }
  D.timeScale(SCALE);
  // The wind-up is asserted from the recorded ai:attack events, not the sampled frame (P2-070).
  const windups = since(e0).filter((e) => e.type === 'ai:attack' && e.data.id === 'cook' && e.data.phase === 'windup');
  if (windups.length === 0) return fail(`no stomp wind-up event in the dark (cook ${guard().state}, attack ${guard().attack}, polled ${shotDone})`);
  note(`wind-up events ${windups.length}, polled ${shotDone}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.region('simHold', { cancel: true, release: true });
  D.timeScale(1);
}
