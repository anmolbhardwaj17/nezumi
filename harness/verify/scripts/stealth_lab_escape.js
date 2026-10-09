// Stealth lab, escape (P2-012). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, sprint, look); the script reads state, events, region('aiState') and the
// HUD facts. No respawn, no teleports, no AI edits. Mission LAB (the stealth lab with the night cook).
//   A  sprint to the squeeze slot in the south east partition and wait at its mouth in the light until the cook is alert
//   B  squeeze through into the closed pocket and keep still: the cook cannot follow (he never crosses the partition),
//      loses the rat (alert > search), looks at 2 or 3 spots, gives up (search > return) and is on patrol again within 20 s of the alert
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
  if (D.state().mission !== 'LAB') return fail(`mission is ${D.state().mission}, not LAB`);
  if (!guard()) return fail('the lab has no guard named cook');
  const e0 = mark();
  const out = anchor('pocket_out');
  const inn = anchor('pocket_in');
  const gap = out; // x of the slot
  const mouth = [out[0], -1.93]; // right at the north face of the partition (z -2.0), in front of the slot

  // ---- A. To the slot's mouth (north side of the partition) and wait in the light for the alert.
  await goto(1.0, -2.45, { sprint: true, tol: 0.15, timeout: 30 });
  await goto(1.0, -1.75, { sprint: true, tol: 0.15, timeout: 30 });
  await goto(mouth[0], mouth[1], { sprint: true, tol: 0.06, timeout: 30 });
  note(`at the slot: rat ${pos().map((n) => +n.toFixed(2))}, light ${player().light.toFixed(2)}, cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  stop();
  const eA = mark();
  const tw = now();
  // Stand there and jiggle (a walking rat is what he sees) until he is alert.
  while (guard().state !== 'alert' && now() - tw < 120) {
    const p = pos();
    // 1 s of sim each way.
    const dx = (Math.floor(now() - tw) % 2 === 0 ? 1 : -1) * 0.2;
    D.input('sneak', false);
    move(mouth[0] + dx - p[0], mouth[1] - p[2]);
    await S.frames(1);
  }
  stop();
  if (guard().state !== 'alert') return fail(`the cook never reached alert at the slot (state ${guard().state}, meter ${guard().meter})`);
  const gA = guard();
  const tAlert = gA.age;
  // The HUD draws once per render frame and can lag the state by one frame.
  await until('the HUD alert eye', () => ui().hud.eyes[0]?.kind === 'alert', 2).catch(() => null);
  note(`alert at the slot: cook ${JSON.stringify(gA.pos)}, ${dist2(gA.pos, pos()).toFixed(2)} m from the rat, eyes ${JSON.stringify(ui().hud.eyes)}`);
  if (ui().hud.eyes[0]?.kind !== 'alert') return fail(`the HUD eye is not alert: ${JSON.stringify(ui().hud.eyes)}`);

  // ---- B. Through the slot: face it, push south until squeezing, then to the far side.
  let squeezed = false;
  const tq = now();
  let minCookZ = 9;
  while (now() - tq < 24) {
    const g = guard();
    minCookZ = Math.min(minCookZ, g.pos[2]);
    if (g.caught || since(eA).some((e) => e.type === 'fail')) return fail(`the rat was caught on the way into the slot (cook ${g.state}, attack ${g.attack})`);
    const p = pos();
    if (p[2] < inn[2] + 0.25) {
      squeezed = true;
      break;
    }
    // Line up on the slot's x, then push south.
    const ax = out[0] - p[0];
    // (the slot is 12 cm wide: steer onto its x first, then push south; the camera relative `move` takes a world direction)
    move(Math.abs(ax) > 0.025 && p[2] > -2.0 ? Math.sign(ax) : ax * 6, Math.abs(ax) > 0.025 && p[2] > -2.0 ? 0 : -1);
    D.input('sprint', false);
    await S.frames(1);
  }
  stop();
  if (!squeezed) return fail(`the rat did not get through the slot (rat ${pos().map((n) => +n.toFixed(2))}, mode ${player().mode})`);
  note(`in the pocket: rat ${pos().map((n) => +n.toFixed(2))}, cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  // Keep still in the dark pocket.
  const seen = new Set();
  let shotSearch = false;
  let shotGap = false;
  let patrolAge = null;
  const tp = now();
  while (now() - tp < 120) {
    const g = guard();
    seen.add(g.state);
    minCookZ = Math.min(minCookZ, g.pos[2]);
    if (g.caught || since(eA).some((e) => e.type === 'fail')) return fail(`the rat was caught in the pocket (cook ${g.state})`);
    if (!shotGap && dist2(g.pos, gap) < 1.4 && pos()[2] < -2.3) {
      shotGap = true;
      await lookAtCook();
      await shot('stealth_lab_escape_gap');
    }
    if (g.state === 'search' && !shotSearch && g.stateTime > 1.5) {
      shotSearch = true;
      note(`searching: spots ${JSON.stringify(g.searchSpots)}, at ${JSON.stringify(g.searchAt)}, eyes ${JSON.stringify(ui().hud.eyes)}`);
      await shot('stealth_lab_search');
    }
    if (g.state === 'patrol' && seen.has('search')) {
      patrolAge = g.age;
      break;
    }
    await S.frames(1);
  }
  const seq = aiEvents(eA);
  note(`ai:state since the alert: ${seq.join(' | ')}`);
  if (patrolAge === null) return fail(`the cook never returned to patrol (states ${[...seen]}, events ${seq})`);
  const took = patrolAge - tAlert;
  note(`back on patrol ${took.toFixed(1)} s after the alert; the cook never went below z ${minCookZ.toFixed(2)}`);
  if (took > 20) return fail(`the cook needed ${took.toFixed(1)} s from alert to patrol (limit 20)`);
  if (!seq.some((s) => s.startsWith('alert>search:lost'))) return fail(`no alert>search: ${seq}`);
  if (!seq.some((s) => s.startsWith('search>return:searched')) || !seq.some((s) => s.startsWith('return>patrol'))) return fail(`the search did not end with return and patrol: ${seq}`);
  // He cannot follow: the partition is at z -2.0 (his feet stay north of it, minus the 0.25 m agent radius).
  if (minCookZ < -1.9) return fail(`the cook got to z ${minCookZ.toFixed(2)}, past the partition`);
  if (since(eA).some((e) => e.type === 'fail')) return fail('the mission failed');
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
