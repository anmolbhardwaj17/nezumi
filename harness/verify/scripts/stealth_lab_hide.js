// Stealth lab, hide verb (P2-013). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, interact); the script reads state, events, region('aiState') and the HUD facts.
// No respawn, no teleports, no AI edits. No mission here, so nothing can end the run mid script (the results screen would pause the game).
//   A  sneak to the open end of the cloth tent (north east corner, 0.9 m from the cook's north post): the Hide prompt shows (state and HUD)
//   B  press Hide while the cook is at his south post: state().player.hidden and the HUD badge agree, the rat sits in the middle of the tent
//   C  the cook walks to his north post and looks around for 5 s, 0.9 m from the tent, with the rat in his field of view: he never sees it, the
//      meter stays under suspicious (0.3), no ai:state event at all
//   D  moving leaves the hiding place; the same rat walking about in front of the cook the next time round IS noticed (a control)
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(`${(performance.now() / 1000).toFixed(1)}s ${s}`);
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

const camYaw = () => D.region('cameraYaw');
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
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let lookSign = 0;
// Turns the camera (look input only) to a world yaw; the first call measures which way a positive look turns it.
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await sleep(150);
    D.input('look', [0, 0]);
    await sleep(100);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 200; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await sleep(30);
  }
  D.input('look', [0, 0]);
  await sleep(150);
};
const stop = () => D.input('move', [0, 0]);
// A timeout says where the rat and the cook are and whether the game is paused (a paused game freezes sim time while wall time runs).
const why = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} hidden ${player().hidden} focus ${player().focus}, cook ${g ? `${g.state} meter ${g.meter} age ${g.age.toFixed(1)} at ${JSON.stringify(g.pos)}` : 'none'}, paused ${ui().paused}`;
};
const until = async (what, fn, timeoutMs = 20000, every = 25) => {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(every);
  }
  throw new Error(`timeout waiting for ${what} (${why()})`);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = performance.now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (performance.now() - t0 > (o.timeout ?? 25000)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    move(x - p[0], z - p[2]);
    await sleep(20);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await sleep(o.settle ?? 100);
};
const shot = async (name) => {
  if (typeof window.__shot !== 'function') return;
  D.timeScale(0.25);
  await sleep(150);
  await window.__shot(name);
  D.timeScale(SCALE);
};
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const press = async (action, ms = 80) => {
  D.input(action, false);
  await sleep(40);
  D.input(action, true);
  await sleep(ms);
  D.input(action, false);
  await sleep(40);
};
const anchor = (name) => D.region('anchorPos', { name });

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 8000);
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
  await goto(-2.55, 2.45, { sneak: true, tol: 0.15, timeout: 60000 });
  await goto(-0.3, 2.5, { sneak: true, tol: 0.15, timeout: 60000 });
  // Cross the last stretch while the cook has just reached his south post and waits there (5 s), so he is far away.
  await until('the cook waiting at his south post', () => guard().state === 'patrol' && guard().meter < 0.02 && dist2(guard().pos, postA) < 0.25, 60000);
  await goto(front[0], front[2], { tol: 0.05, timeout: 30000 });
  await until('the Hide prompt (state and HUD)', () => player().focus === 'hide:cloth_tent' && hud().prompt && hud().prompt.includes('Hide'), 4000);
  note(`at the tent mouth: focus ${player().focus}, prompt "${hud().prompt}", cook ${guard().state} meter ${guard().meter} at ${JSON.stringify(guard().pos)}`);
  if (player().hidden) return fail('hidden before pressing Hide');
  await turnTo(0.8); // the camera looks north east, so the tent's west slope and open end show beside the rat
  await shot('hide_enter');

  // ---- B. Hide. State and HUD together.
  await until('the Hide prompt again', () => player().focus === 'hide:cloth_tent', 2000);
  const eB = mark();
  await press('interact');
  await until('hidden in the state and the HUD badge', () => player().hidden === true && hud().hidden === true, 4000);
  note(`hidden: mode ${player().mode}, spot ${player().hideSpot}, cook ${guard().state} meter ${guard().meter} at ${JSON.stringify(guard().pos)}`);
  if (player().mode !== 'hide' || player().hideSpot !== 'cloth_tent') return fail(`wrong mode or spot: ${player().mode} ${player().hideSpot}`);
  if (!since(eB).some((e) => e.type === 'player:hide' && e.data.hidden === true)) return fail('no player:hide event');
  await sleep(400); // the tuck slide takes 0.3 s of sim time
  if (dist2(pos(), tent) > 0.05) return fail(`the rat did not tuck into the middle of the tent: ${pos().map((n) => +n.toFixed(2))} vs ${tent.map((n) => +n.toFixed(2))}`);
  await turnTo(0.15); // look in through the open south end, a little off the tent axis
  await shot('hide_inside');
  note(`HUD while hidden: ${JSON.stringify({ hidden: hud().hidden, eyes: hud().eyes.map((e) => e.kind) })}`);
  if (player().hidden !== true) return fail('came out of hiding on its own during the shot');

  // ---- C. The cook walks to his north post and looks around there for 5 s. The rat stays still in the tent.
  let minDist = 9;
  let maxMeter = 0;
  let inCone = 0;
  let blind = 0;
  const states = new Set();
  let atPostB = 0;
  const tc = performance.now();
  while (performance.now() - tc < 60000) {
    const g = guard();
    states.add(g.state);
    const p = pos();
    minDist = Math.min(minDist, dist2(g.pos, p));
    maxMeter = Math.max(maxMeter, g.meter);
    // How often the rat is in the cook's field of view (his wide peripheral cone and range), whatever the rat does.
    const toRat = Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2]);
    const off = Math.abs(Math.atan2(Math.sin(toRat - g.yaw), Math.cos(toRat - g.yaw))) * (180 / Math.PI);
    if (off < g.cone.periphHalf && dist2(g.pos, p) < g.cone.periphRange) inCone++;
    if (g.blind === 'hidden') blind++;
    if (g.sees) return fail(`the cook saw the hidden rat (zone ${g.zone}, ${why()})`);
    if (player().hidden !== true) return fail(`the rat came out by itself (${why()})`);
    if (g.state !== 'patrol') return fail(`the cook left patrol on a hidden rat: ${g.state} (${why()})`);
    if (dist2(g.pos, postB) < 0.3) atPostB++;
    // Done once he has waited at the north post and walked off again.
    if (atPostB > 40 && dist2(g.pos, postB) > 0.6) break;
    await sleep(40);
  }
  note(`cook at the north post for ${atPostB} samples; closest ${minDist.toFixed(2)} m; rat in his field of view ${inCone} samples, blind(hidden) ${blind}; max meter ${maxMeter.toFixed(2)}; ai events ${JSON.stringify(aiEvents(eB))}`);
  if (atPostB <= 40) return fail(`the cook never waited at his north post (${why()})`);
  if (minDist >= 1.0) return fail(`the cook only came ${minDist.toFixed(2)} m close (needs under 1 m)`);
  if (inCone < 8) return fail(`the rat was in the cook's field of view only ${inCone} samples: the test proves nothing`);
  if (blind < 20) return fail(`the cook reported the rat hidden only ${blind} samples`);
  if (maxMeter >= 0.3) return fail(`meter reached ${maxMeter.toFixed(2)} (suspicious is 0.3)`);
  if (aiEvents(eB).length) return fail(`ai:state events with a hidden rat: ${aiEvents(eB)}`);

  // ---- D. Moving leaves the hiding place.
  const eD = mark();
  move(0, -1);
  await until('out of hiding (state and HUD)', () => player().hidden === false && hud().hidden === false, 3000);
  stop();
  if (player().mode !== 'ground') return fail(`mode after leaving is ${player().mode}`);
  if (!since(eD).some((e) => e.type === 'player:hide' && e.data.hidden === false)) return fail('no player:hide leave event');
  note(`left the tent: hidden ${player().hidden}, mode ${player().mode}, cook ${guard().state}`);

  // ---- Control: the same rat in the open in front of the cook, the next time he stands at the north post, is noticed.
  await goto(front[0] - 0.3, front[2] - 0.3, { sneak: true, tol: 0.1, timeout: 15000 });
  await until('the cook back at his north post', () => guard().state === 'patrol' && dist2(guard().pos, postB) < 0.3, 60000);
  const t0 = performance.now();
  let k = 0;
  while (guard().meter < 0.3 && performance.now() - t0 < 12000) {
    k++;
    const p = pos();
    const tx = front[0] - 0.3 + (k % 60 < 30 ? 0.6 : 0);
    D.input('sneak', false);
    move(tx - p[0], front[2] - 0.3 - p[2]);
    await sleep(25);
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
