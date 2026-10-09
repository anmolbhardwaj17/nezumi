// Stealth lab, found (P2-013). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, interact, squeak); the script reads state, events, region('aiState') and the HUD
// facts. No respawn, no teleports, no AI edits. No mission here, so nothing can end the run mid script.
//   A  sneak to the cloth tent and hide in it (the cook is at his south post, 4 m away)
//   B  squeak from inside (that is an action: it leaves the hiding place) and tuck in again at once: the noise point IS the tent
//   C  the cook walks to the noise point, searches that exact spot and, within 0.5 m facing the rat, finds it: investigate > alert.
//      Until he is that close he does not see it (no sight, blind "hidden"); at the end the HUD eye shows alert while the rat is still hidden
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
  if (D.state().mission) return fail(`a mission (${D.state().mission}) is running: it could end the run mid script`);
  const front = anchor('cloth_front');
  const tent = anchor('hide_cloth');
  const postA = anchor('cook_a');
  note(`start ${pos().map((n) => +n.toFixed(2))}, cook ${guard().state}; tent ${tent.map((n) => +n.toFixed(2))}`);

  // ---- A. To the tent mouth and in.
  await goto(-2.55, 2.45, { sneak: true, tol: 0.15, timeout: 120 });
  await goto(-0.3, 2.5, { sneak: true, tol: 0.15, timeout: 120 });
  await until('the cook waiting at his south post', () => guard().state === 'patrol' && guard().meter < 0.02 && dist2(guard().pos, postA) < 0.25, 120);
  await goto(front[0], front[2], { tol: 0.05, timeout: 60 });
  await until('the Hide prompt (state and HUD)', () => player().focus === 'hide:cloth_tent' && hud().prompt && hud().prompt.includes('Hide'), 8);
  await press('interact');
  await until('hidden in the state and the HUD badge', () => player().hidden === true && hud().hidden === true, 8);
  await S.waitSim(0.8);
  if (dist2(pos(), tent) > 0.05) return fail(`the rat did not tuck into the middle of the tent: ${pos().map((n) => +n.toFixed(2))}`);
  note(`hidden in the tent; cook ${guard().state} meter ${guard().meter} at ${JSON.stringify(guard().pos)}`);

  // ---- B. Squeak from inside, tuck in again straight away.
  await until('the squeak to be ready', () => player().squeakCooldown <= 0, 6);
  const e0 = mark();
  const t0 = guard().age;
  await press('squeak');
  const sq = since(e0).find((e) => e.type === 'noise:emit' && e.data.kind === 'squeak');
  if (!sq) return fail('no squeak noise event');
  if (since(e0).filter((e) => e.type === 'player:hide' && e.data.hidden === false).length !== 1) return fail('the squeak did not leave the hiding place');
  if (dist2(sq.data.pos, tent) > 0.05) return fail(`the squeak was not at the tent: ${JSON.stringify(sq.data.pos)}`);
  await until('the Hide prompt again', () => player().focus === 'hide:cloth_tent', 4);
  await press('interact');
  await until('hidden again (state and HUD)', () => player().hidden === true && hud().hidden === true, 8);
  note(`squeaked at ${sq.data.pos.map((n) => +n.toFixed(2))} and hid again after ${(guard().age - t0).toFixed(2)} s; cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  if (guard().state === 'alert') return fail('the cook was already alert before he arrived');

  // ---- C. The cook comes to the spot. Hidden, the rat is not seen on the way; within 0.5 m facing it, he finds it.
  await until('the cook to investigate', () => guard().state === 'investigate', 10);
  note(`investigating after ${(guard().age - t0).toFixed(2)} s, goal ${JSON.stringify(guard().goal?.map((n) => +n.toFixed(2)))}`);
  let seesWhileHidden = 0;
  let closestUnfound = 9;
  let searchSeen = null;
  const tw = now();
  while (guard().state !== 'alert' && now() - tw < 60) {
    const g = guard();
    if (g.sees) seesWhileHidden++;
    if (g.goal && g.state === 'investigate') searchSeen = g.goal;
    closestUnfound = Math.min(closestUnfound, dist2(g.pos, pos()));
    if (player().hidden !== true) return fail(`the rat came out by itself (${why()})`);
    await S.frames(1);
  }
  const g = guard();
  if (g.state !== 'alert') return fail(`the cook never found the hidden rat (${why()})`);
  const dAlert = dist2(g.pos, pos());
  const toRat = Math.atan2(pos()[0] - g.pos[0], pos()[2] - g.pos[2]);
  const faceOff = Math.abs(Math.atan2(Math.sin(toRat - g.bodyYaw), Math.cos(toRat - g.bodyYaw))) * (180 / Math.PI);
  const seq = aiEvents(e0);
  note(`alert: cook ${dAlert.toFixed(2)} m from the rat, body ${faceOff.toFixed(0)} degrees off it; sight samples while hidden ${seesWhileHidden}; closest before ${closestUnfound.toFixed(2)}; ai ${seq.join(' | ')}; investigation goal ${JSON.stringify(searchSeen)}`);
  if (seq[0] !== 'patrol>investigate:heard' || !seq.some((s) => s === 'investigate>alert:spotted')) return fail(`wrong sequence: ${seq}`);
  if (seq.some((s) => s.includes('suspicious'))) return fail(`unexpected suspicious step: ${seq}`);
  if (dAlert > 0.6) return fail(`he found the rat from ${dAlert.toFixed(2)} m (limit 0.5 plus a step)`);
  if (faceOff > 80) return fail(`he was ${faceOff.toFixed(0)} degrees off the rat, not facing it`);
  if (!searchSeen || dist2(searchSeen, tent) > 0.6) return fail(`his investigation goal was not the tent spot: ${JSON.stringify(searchSeen)}`);
  if (seesWhileHidden > 0) return fail(`the cook SAW the hidden rat ${seesWhileHidden} samples before the search found it`);
  if (!since(e0).some((e) => e.type === 'mission:event' && e.data.type === 'detected')) return fail('no detected event');
  // The HUD draws once per render frame and can lag the state by a frame.
  await until('the HUD alert eye', () => hud().eyes[0]?.kind === 'alert', 2).catch(() => null);
  if (hud().eyes[0]?.kind !== 'alert') return fail(`the HUD eye is not alert: ${JSON.stringify(hud().eyes)}`);
  if (player().hidden !== true) return fail('the rat is not hidden at the alert');
  await shot('hide_found');
  return { ok: true, log, seq };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
