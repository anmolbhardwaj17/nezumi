// Stealth lab, found (P2-013). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, interact, squeak); the script reads state, events, region('aiState') and the HUD
// facts. No respawn, no teleports, no AI edits. No mission here, so nothing can end the run mid script.
//   A  sneak to the cloth tent and hide in it (the cook is at his south post, 4 m away)
//   B  squeak from inside (that is an action: it leaves the hiding place) and tuck in again at once: the noise point IS the tent
//   C  the cook walks to the noise point, searches that exact spot and, within 0.5 m facing the rat, finds it: investigate > alert.
//      Until he is that close he does not see it (no sight, blind "hidden"); at the end the HUD eye shows alert while the rat is still hidden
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
  note(`start ${pos().map((n) => +n.toFixed(2))}, cook ${guard().state}; tent ${tent.map((n) => +n.toFixed(2))}`);

  // ---- A. To the tent mouth and in.
  await goto(-2.55, 2.45, { sneak: true, tol: 0.15, timeout: 60000 });
  await goto(-0.3, 2.5, { sneak: true, tol: 0.15, timeout: 60000 });
  await until('the cook waiting at his south post', () => guard().state === 'patrol' && guard().meter < 0.02 && dist2(guard().pos, postA) < 0.25, 60000);
  await goto(front[0], front[2], { tol: 0.05, timeout: 30000 });
  await until('the Hide prompt (state and HUD)', () => player().focus === 'hide:cloth_tent' && hud().prompt && hud().prompt.includes('Hide'), 4000);
  await press('interact');
  await until('hidden in the state and the HUD badge', () => player().hidden === true && hud().hidden === true, 4000);
  await sleep(400);
  if (dist2(pos(), tent) > 0.05) return fail(`the rat did not tuck into the middle of the tent: ${pos().map((n) => +n.toFixed(2))}`);
  note(`hidden in the tent; cook ${guard().state} meter ${guard().meter} at ${JSON.stringify(guard().pos)}`);

  // ---- B. Squeak from inside, tuck in again straight away.
  await until('the squeak to be ready', () => player().squeakCooldown <= 0, 3000);
  const e0 = mark();
  const t0 = guard().age;
  await press('squeak');
  const sq = since(e0).find((e) => e.type === 'noise:emit' && e.data.kind === 'squeak');
  if (!sq) return fail('no squeak noise event');
  if (since(e0).filter((e) => e.type === 'player:hide' && e.data.hidden === false).length !== 1) return fail('the squeak did not leave the hiding place');
  if (dist2(sq.data.pos, tent) > 0.05) return fail(`the squeak was not at the tent: ${JSON.stringify(sq.data.pos)}`);
  await until('the Hide prompt again', () => player().focus === 'hide:cloth_tent', 2000);
  await press('interact');
  await until('hidden again (state and HUD)', () => player().hidden === true && hud().hidden === true, 4000);
  note(`squeaked at ${sq.data.pos.map((n) => +n.toFixed(2))} and hid again after ${(guard().age - t0).toFixed(2)} s; cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  if (guard().state === 'alert') return fail('the cook was already alert before he arrived');

  // ---- C. The cook comes to the spot. Hidden, the rat is not seen on the way; within 0.5 m facing it, he finds it.
  await until('the cook to investigate', () => guard().state === 'investigate', 5000);
  note(`investigating after ${(guard().age - t0).toFixed(2)} s, goal ${JSON.stringify(guard().goal?.map((n) => +n.toFixed(2)))}`);
  let seesWhileHidden = 0;
  let closestUnfound = 9;
  let searchSeen = null;
  const tw = performance.now();
  while (guard().state !== 'alert' && performance.now() - tw < 30000) {
    const g = guard();
    if (g.sees) seesWhileHidden++;
    if (g.goal && g.state === 'investigate') searchSeen = g.goal;
    closestUnfound = Math.min(closestUnfound, dist2(g.pos, pos()));
    if (player().hidden !== true) return fail(`the rat came out by itself (${why()})`);
    await sleep(25);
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
  for (let i = 0; i < 100 && hud().eyes[0]?.kind !== 'alert'; i++) await sleep(30);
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
