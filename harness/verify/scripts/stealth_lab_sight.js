// Stealth lab, sight (P2-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, look); the script reads state, events and region('aiState'). No respawn,
// no camera placement, no teleports, no AI edits.
//   A  sneak along the dark west wall from the start corner to the far corner: the cook never leaves patrol, meter stays low
//   B  walk into the lamp A pool in front of the cook and keep moving: he turns suspicious, then investigates (then alert)
// Timing (P2-122): the scenario runs in lockstep, the script steers once per render frame and every wait is a game
// condition or sim time with a timeout in sim seconds (window.__sim, harness/verify/scripts/lib/sim.js). Shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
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
  if (D.state().region !== 'stealth_lab') return fail('region is not stealth_lab');
  if (!guard()) return fail('the lab has no guard named cook');
  const e0 = mark();
  note(`start at ${pos().map((n) => +n.toFixed(2))}, cook ${guard().state}`);

  // ---- A. The dark wall: sneak from the south west corner to the north west corner.
  let maxMeter = 0;
  let bad = null;
  let minLight = 1;
  let maxLight = 0;
  const watch = () => {
    const g = guard();
    maxMeter = Math.max(maxMeter, g.meter);
    if (g.state !== 'patrol' && !bad) bad = `cook became ${g.state} at meter ${g.meter}, rat at ${pos().map((n) => +n.toFixed(2))}`;
    const l = player().light;
    minLight = Math.min(minLight, l);
    maxLight = Math.max(maxLight, l);
  };
  await goto(-2.5, 0, { sneak: true, tol: 0.12, watch });
  await goto(-2.5, 2.5, { sneak: true, tol: 0.12, watch });
  note(`far corner reached: cook ${guard().state}, max meter ${maxMeter.toFixed(3)}, light ${minLight.toFixed(3)}..${maxLight.toFixed(3)}`);
  if (bad) return fail(`sneaking along the dark wall was noticed: ${bad}`);
  if (maxLight > 0.25) return fail(`the dark wall is not Hidden for the light gem (max light ${maxLight.toFixed(3)} over 0.25)`);
  if (maxMeter >= 0.3) return fail(`the meter reached ${maxMeter.toFixed(3)} on the dark wall`);
  if (aiEvents(e0).length !== 0) return fail(`unexpected ai:state events on the dark wall: ${aiEvents(e0)}`);

  // ---- B. The lamp pool: walk in and move about until he notices.
  const pool = D.region('anchorPos', { name: 'pool_a' });
  const e1 = mark();
  await goto(pool[0] - 0.9, pool[2] + 0.2, { tol: 0.15, timeout: 30 });
  note(`in the pool, light ${player().light.toFixed(3)}, cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  await lookAtCook();
  // Pace in a small square beside the lamp pole (the pole would hide the rat in the shots).
  const pace = [[-0.3, -0.5], [-0.8, -0.5], [-0.8, -0.1], [-0.3, -0.1]];
  let pi = 0;
  const sawStates = new Set();
  let shotSusp = false;
  let shotInv = false;
  let shotAlert = false;
  const t0 = now();
  while (now() - t0 < 120) {
    const g = guard();
    sawStates.add(g.state);
    if (g.state === 'suspicious' && !shotSusp) {
      shotSusp = true;
      note(`suspicious: meter ${g.meter}, light ${player().light.toFixed(3)}`);
      await lookAtCook();
      await shot('stealth_lab_suspicious');
    }
    if (g.state === 'investigate' && !shotInv) {
      shotInv = true;
      note(`investigate: meter ${g.meter}, goal ${JSON.stringify(g.goal)}`);
      await lookAtCook();
      await shot('stealth_lab_investigate');
    }
    if (g.state === 'alert' && !shotAlert) {
      shotAlert = true;
      note(`alert: meter ${g.meter}`);
      await lookAtCook();
      await shot('stealth_lab_alert');
      break;
    }
    // Keep moving inside the pool (a walking rat is what a guard notices) until he is on his way.
    const t = pace[pi % pace.length];
    const target = [pool[0] + t[0], pool[2] + t[1]];
    const p = pos();
    if (Math.hypot(target[0] - p[0], target[1] - p[2]) < 0.1) pi++;
    move(target[0] - p[0], target[1] - p[2]);
    await S.frames(1);
  }
  stop();
  const seq = aiEvents(e1);
  note(`ai:state events in the pool: ${seq.join(' | ')}`);
  const iS = seq.findIndex((s) => s.startsWith('patrol>suspicious'));
  const iI = seq.findIndex((s) => s.includes('>investigate'));
  if (iS < 0) return fail(`the cook never turned suspicious (events: ${seq})`);
  if (iI < 0) return fail(`the cook never investigated (events: ${seq})`);
  if (iS > iI) return fail(`investigate came before suspicious (events: ${seq})`);
  return { ok: true, log, events: seq };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
