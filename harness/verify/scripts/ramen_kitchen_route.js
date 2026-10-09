// The kitchen route with real input only (P2-014). Page-side: the body of an async function.
// Rules (VERIFY.md autopilot): it drives the game ONLY through window.__nezumi.debug.input and reads state and events.
// No respawn, no camera hacks, no teleports: the rat arrives at floor_drain and goes
//   1 walk to the cord and climb it to the counter edge, 2 walk along the counter and climb the towel to the spice shelf,
//   3 step off the shelf onto the counter, walk to the range and jump onto its plate (stove_top).
// Timing (P2-122): the scenario runs in lockstep, the script steers once per render frame and every wait is a game
// condition or sim time with a timeout in sim seconds (window.__sim, harness/verify/scripts/lib/sim.js). Shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const events = () => D.events();
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const modes = () => events().filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
// Sim exact holds (P2-057): the jump height depends on how long jump is held.
const simPress = S.simPress;

// Move input is camera relative, so every move reads the camera yaw (it changes when the script turns the camera with `look`).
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
// Turns the camera with the look axis (a rate in rad/s) until it faces `target` (world yaw, 0 faces +z).
let lookSign = 0;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode}` });
/** Steers once per render frame; `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 40} s of sim at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${player().mode}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.15);
    move(dx, dz);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await S.waitSim(o.settle ?? 0.24);
};
const shot = S.shot;
const anchor = (name) => D.region('anchorPos', { name });

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'ramen_kitchen') return fail('region is not ramen_kitchen');
  const drain = anchor('floor_drain');
  const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[2] - b[2]) <= tol;
  if (!near(pos(), drain, 0.2)) return fail(`the rat did not start at floor_drain: ${JSON.stringify(pos())} vs ${JSON.stringify(drain)}`);
  note('start at floor_drain');

  // ---- 1. Walk to the cord and climb it to the counter edge.
  const cord = anchor('a_cord');
  await goto(cord[0], cord[2], { tol: 0.03, timeout: 60 });
  await turnTo(Math.PI); // face counter A (north)
  await goto(cord[0], cord[2], { tol: 0.015 });
  move(0, -1);
  await until('climb start (cord)', () => player().mode === 'climb', 10);
  note('climbing the cord');
  await until('near the top', () => pos()[1] > 0.7, 12);
  await shot('rk_route_cord');
  await until('on the counter', () => player().mode === 'ground' && pos()[1] > 0.85, 16);
  stop();
  await S.waitSim(0.4);
  const edge = anchor('counter_edge');
  if (!near(pos(), edge, 0.35) || Math.abs(pos()[1] - edge[1]) > 0.06) return fail(`not at counter_edge after the cord: ${JSON.stringify(pos())} vs ${JSON.stringify(edge)}`);
  note(`counter_edge reached at ${pos().map((n) => +n.toFixed(2))}`);

  // ---- 2. Walk to the towel and climb it to the spice shelf.
  const towel = anchor('a_towel');
  await goto(towel[0], towel[2], { tol: 0.04, timeout: 30 });
  await turnTo(Math.PI);
  await goto(towel[0], towel[2], { tol: 0.03 });
  move(0, -1);
  await until('climb start (towel)', () => player().mode === 'climb', 10);
  note('climbing the towel');
  await until('on the shelf', () => player().mode === 'ground' && pos()[1] > 1.15, 16);
  stop();
  await S.waitSim(0.4);
  const shelf = anchor('spice_shelf');
  if (Math.abs(pos()[0] - shelf[0]) > 0.5 || Math.abs(pos()[1] - shelf[1]) > 0.06 || pos()[2] > -1.84) return fail(`not on the spice shelf: ${JSON.stringify(pos())} vs ${JSON.stringify(shelf)}`);
  await shot('rk_route_shelf');
  note(`on the spice shelf at ${pos().map((n) => +n.toFixed(2))}`);

  // ---- 3. Step off the shelf onto the counter, walk to the range, jump onto its plate.
  move(0, 1);
  await until('back on the counter', () => player().mode === 'ground' && pos()[1] < 0.95 && pos()[1] > 0.85 && pos()[2] > -1.8, 12);
  stop();
  await S.waitSim(0.5);
  const stove = anchor('stove_top');
  await goto(-0.5, -1.44, { tol: 0.04, timeout: 30 });
  move(1, 0);
  await until('at the lip of the range', () => pos()[0] > -0.34, 8);
  await simPress('jump', 0.14); // the old 70 ms wall press at time scale 2
  await until('on the range plate', () => player().mode === 'ground' && pos()[1] > 0.93, 8);
  note(`jumped onto the range plate at ${pos().map((n) => +n.toFixed(2))}`);
  await goto(stove[0], stove[2], { tol: 0.06, timeout: 24 });
  await S.waitSim(0.4);
  if (Math.abs(pos()[1] - stove[1]) > 0.04) return fail(`not at stove_top height: ${JSON.stringify(pos())} vs ${JSON.stringify(stove)}`);
  await shot('rk_route_stove');
  note(`stove_top reached at ${pos().map((n) => +n.toFixed(2))}`);
  const seen = modes();
  for (const m of ['ground>climb', 'climb>mantle', 'ground>air']) if (!seen.some((x) => x.startsWith(m))) return fail(`no ${m} mode event (modes ${seen.join(' ')})`);
  return { ok: true, log, modes: seen };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
