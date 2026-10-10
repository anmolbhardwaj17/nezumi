// Stealth lab, hide verb (P2-013). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, interact); the script reads state, events, region('aiState') and the HUD facts.
// No respawn, no teleports, no AI edits. No mission here, so nothing can end the run mid script (the results screen would pause the game).
//   A  sneak to the open end of the cloth tent (north east corner, 0.9 m from the cook's north post): the Hide prompt shows (state and HUD)
//   B  press Hide while the cook is at his south post: state().player.hidden and the HUD badge agree, the rat sits in the middle of the tent
//   C  the cook walks to his north post and looks around for 5 s, 0.9 m from the tent, with the rat in his field of view: he never sees it, the
//      meter stays under suspicious (0.3), no ai:state event at all
//   D  moving leaves the hiding place; the same rat walking about in front of the cook the next time round IS noticed (a control)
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
  const postB = anchor('cook_b');
  note(`start ${pos().map((n) => +n.toFixed(2))}, cook ${guard().state}; tent ${tent.map((n) => +n.toFixed(2))}, front ${front.map((n) => +n.toFixed(2))}, cook posts ${postA.map((n) => +n.toFixed(2))} and ${postB.map((n) => +n.toFixed(2))}`);
  if (player().hidden) return fail('the rat starts hidden');
  if (hud().hidden) return fail('the HUD shows the Hidden badge before hiding');

  // ---- A. Along the dark west wall, then the north wall, to the tent mouth (the cook is at his south post, 4 m away).
  const eA = mark();
  await goto(-2.55, 2.45, { sneak: true, tol: 0.15, timeout: 120 });
  await goto(-0.3, 2.5, { sneak: true, tol: 0.15, timeout: 120 });
  // Cross the last stretch while the cook has just reached his south post and waits there (5 s), so he is far away.
  await until('the cook waiting at his south post', () => guard().state === 'patrol' && guard().meter < 0.02 && dist2(guard().pos, postA) < 0.25, 120);
  await goto(front[0], front[2], { tol: 0.05, timeout: 60 });
  await until('the Hide prompt (state and HUD)', () => player().focus === 'hide:cloth_tent' && hud().prompt && hud().prompt.includes('Hide'), 8);
  note(`at the tent mouth: focus ${player().focus}, prompt "${hud().prompt}", cook ${guard().state} meter ${guard().meter} at ${JSON.stringify(guard().pos)}`);
  if (player().hidden) return fail('hidden before pressing Hide');
  await turnTo(0.8); // the camera looks north east, so the tent's west slope and open end show beside the rat
  await shot('hide_enter');

  // ---- B. Hide. State and HUD together.
  await until('the Hide prompt again', () => player().focus === 'hide:cloth_tent', 4);
  const eB = mark();
  await press('interact');
  await until('hidden in the state and the HUD badge', () => player().hidden === true && hud().hidden === true, 8);
  note(`hidden: mode ${player().mode}, spot ${player().hideSpot}, cook ${guard().state} meter ${guard().meter} at ${JSON.stringify(guard().pos)}`);
  if (player().mode !== 'hide' || player().hideSpot !== 'cloth_tent') return fail(`wrong mode or spot: ${player().mode} ${player().hideSpot}`);
  if (!since(eB).some((e) => e.type === 'player:hide' && e.data.hidden === true)) return fail('no player:hide event');
  await S.waitSim(0.8); // the tuck slide takes 0.3 s of sim time
  if (dist2(pos(), tent) > 0.05) return fail(`the rat did not tuck into the middle of the tent: ${pos().map((n) => +n.toFixed(2))} vs ${tent.map((n) => +n.toFixed(2))}`);
  await turnTo(0.15); // look in through the open south end, a little off the tent axis
  await shot('hide_inside');
  note(`HUD while hidden: ${JSON.stringify({ hidden: hud().hidden, eyes: hud().eyes.map((e) => e.kind) })}`);
  if (player().hidden !== true) return fail('came out of hiding on its own during the shot');

  // ---- C. The cook walks to his north post and looks around there for 5 s. The rat stays still in the tent.
  let minDist = 9;
  let maxMeter = 0;
  // Seconds of sim (summed per frame), not samples: the count must not depend on how often the script looks.
  let inCone = 0;
  let blind = 0;
  const states = new Set();
  let atPostB = 0;
  const tc = now();
  let tLast = tc;
  while (now() - tc < 120) {
    const dt = now() - tLast;
    tLast = now();
    const g = guard();
    states.add(g.state);
    const p = pos();
    minDist = Math.min(minDist, dist2(g.pos, p));
    maxMeter = Math.max(maxMeter, g.meter);
    // How often the rat is in the cook's field of view (his wide peripheral cone and range), whatever the rat does.
    const toRat = Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2]);
    const off = Math.abs(Math.atan2(Math.sin(toRat - g.yaw), Math.cos(toRat - g.yaw))) * (180 / Math.PI);
    if (off < g.cone.periphHalf && dist2(g.pos, p) < g.cone.periphRange) inCone += dt;
    if (g.blind === 'hidden') blind += dt;
    if (g.sees) return fail(`the cook saw the hidden rat (zone ${g.zone}, ${why()})`);
    if (player().hidden !== true) return fail(`the rat came out by itself (${why()})`);
    if (g.state !== 'patrol') return fail(`the cook left patrol on a hidden rat: ${g.state} (${why()})`);
    if (dist2(g.pos, postB) < 0.3) atPostB += dt;
    // Done once he has waited at the north post and walked off again.
    if (atPostB > 3.2 && dist2(g.pos, postB) > 0.6) break;
    await S.frames(1);
  }
  note(`cook at the north post for ${atPostB.toFixed(2)} s; closest ${minDist.toFixed(2)} m; rat in his field of view ${inCone.toFixed(2)} s, blind(hidden) ${blind.toFixed(2)} s; max meter ${maxMeter.toFixed(2)}; ai events ${JSON.stringify(aiEvents(eB))}`);
  if (atPostB <= 3.2) return fail(`the cook never waited at his north post (${why()})`);
  if (minDist >= 1.0) return fail(`the cook only came ${minDist.toFixed(2)} m close (needs under 1 m)`);
  if (inCone < 0.64) return fail(`the rat was in the cook's field of view only ${inCone.toFixed(2)} s: the test proves nothing`);
  if (blind < 1.6) return fail(`the cook reported the rat hidden only ${blind.toFixed(2)} s`);
  if (maxMeter >= 0.3) return fail(`meter reached ${maxMeter.toFixed(2)} (suspicious is 0.3)`);
  if (aiEvents(eB).length) return fail(`ai:state events with a hidden rat: ${aiEvents(eB)}`);

  // ---- D. Moving leaves the hiding place.
  const eD = mark();
  move(0, -1);
  await until('out of hiding (state and HUD)', () => player().hidden === false && hud().hidden === false, 6);
  stop();
  if (player().mode !== 'ground') return fail(`mode after leaving is ${player().mode}`);
  if (!since(eD).some((e) => e.type === 'player:hide' && e.data.hidden === false)) return fail('no player:hide leave event');
  note(`left the tent: hidden ${player().hidden}, mode ${player().mode}, cook ${guard().state}`);

  // ---- Control: the same rat in the open in front of the cook, the next time he stands at the north post, is noticed.
  await goto(front[0] - 0.3, front[2] - 0.3, { sneak: true, tol: 0.1, timeout: 30 });
  await until('the cook back at his north post', () => guard().state === 'patrol' && dist2(guard().pos, postB) < 0.3, 120);
  const t0 = now();
  while (guard().meter < 0.3 && now() - t0 < 24) {
    const p = pos();
    // 1.5 s of sim each way.
    const tx = front[0] - 0.3 + (Math.floor((now() - t0) / 1.5) % 2 === 0 ? 0.6 : 0);
    D.input('sneak', false);
    move(tx - p[0], front[2] - 0.3 - p[2]);
    await S.frames(1);
  }
  stop();
  note(`control: walking in the open, the cook's meter reached ${guard().meter} (state ${guard().state})`);
  if (guard().meter < 0.3) return fail(`control failed: a walking rat in the open at 1 m was not noticed (meter ${guard().meter})`);
  return { ok: true, log, minDist, inCone, blind };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
