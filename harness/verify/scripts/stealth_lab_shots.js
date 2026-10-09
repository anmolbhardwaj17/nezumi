// Stealth lab, review shots (P2-012). Page-side: the body of an async function. SHOT SCRIPT: it places the camera with
// debug.setCamera (the follow camera sits at rat height and shows the cook only as legs), so it is not a proof of play
// (stealth_lab_sight and stealth_lab_lure are the input only proofs, without these two shots).
//   stealth_lab_unaware       the cook on patrol, unaware, fully in frame (camera 3 m from him at 0.8 m)
//   stealth_lab_lure_heading  the cook walking toward a squeak (the rat squeaked in its dark corner), fully in frame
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
  D.timeScale(1);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 8);
  if (!guard()) return fail('the lab has no guard named cook');
  // The cook starts at his north post, unaware.
  await until('the cook patrolling, calm', () => guard().state === 'patrol' && guard().meter < 0.02, 8);
  const g0 = guard();
  D.setCamera({ pos: [g0.pos[0] - 3.0, 0.8, g0.pos[2] + 0.2], target: [g0.pos[0], 0.85, g0.pos[2]] });
  await S.waitSim(0.5);
  const g1 = guard();
  note(`unaware shot: cook ${g1.state} at ${JSON.stringify(g1.pos)}, meter ${g1.meter}`);
  await shot('stealth_lab_unaware');

  // The rat squeaks in the start corner (the dark strip): the cook walks toward the squeak.
  const spot = pos();
  await until('the cook at his south post', () => guard().state === 'patrol' && guard().pos[2] < -0.9 && guard().meter < 0.02, 40);
  await press('squeak');
  await until('the cook investigating', () => guard().state === 'investigate', 5);
  await until('the cook walking mid way', () => guard().legs === 'walk' && dist2(guard().pos, spot) < 4.2 && dist2(guard().pos, spot) > 2.6, 8);
  const g2 = guard();
  D.setCamera({ pos: [spot[0] + 0.35, 0.95, spot[2] + 0.35], target: [g2.pos[0], 0.9, g2.pos[2]] });
  await S.waitSim(0.12);
  note(`heading shot: cook ${g2.state}/${g2.legs} at ${JSON.stringify(g2.pos)}, ${dist2(g2.pos, spot).toFixed(2)} m from the squeak`);
  await shot('stealth_lab_lure_heading');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.timeScale(1);
}
