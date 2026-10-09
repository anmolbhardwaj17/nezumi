// The den's verbs with real input only (P1-007; M01 teaches exactly these). Page-side: the body of an async function.
// Rules (VERIFY.md autopilot): it drives the game ONLY through window.__nezumi.debug.input and reads state and events.
// No respawn, no camera hacks, no teleports: the rat starts at spawn_nest and walks the M01 route:
//   1 climb the chopstick ladder to the shrine dais, 2 squeeze through the matchbox drawer slot, 3 jump onto the wet pipe
//   and cross the trench, 4 sneak past the sleeping pups to the hatch. Hide spots are data until the P2 hide verb lands.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(`${(performance.now() / 1000).toFixed(1)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const events = () => D.events();
const fail = (reason) => ({ ok: false, reason, log });
const modes = () => events().filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
// Sim exact holds (P2-057): the jump height depends on how long jump is held, so a wall clock press is a different jump
// on a loaded page. `region('simHold')` pauses the loop on an exact step (a timing aid like move_feel's, not a move);
// inputs set while paused are read by the next step.
const simHold = () => D.region('simHold');
const holdAt = async (t) => {
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  const t0 = performance.now();
  while (performance.now() - t0 < 8000) {
    const h = simHold();
    if (h.paused && h.t >= t - 1e-6) return h.t;
    await sleep(4);
  }
  throw new Error(`timeout waiting for sim ${t.toFixed(3)}`);
};
const simRelease = () => D.region('simHold', { cancel: true, release: true });
/** Holds `action` for exactly `sec` of sim (from the next step), after `lead` s of sim with the current inputs. */
const simPress = async (action, sec, lead = 0) => {
  try {
    const t = await holdAt(simHold().t + lead);
    D.input(action, true);
    await holdAt(t + sec);
  } finally {
    D.input(action, false);
    simRelease();
  }
};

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
const press = async (action, ms = 80) => {
  D.input(action, true);
  await sleep(ms);
  D.input(action, false);
  await sleep(40);
};
const until = async (what, fn, timeoutMs = 12000, every = 25) => {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(every);
  }
  throw new Error(`timeout waiting for ${what} (pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode})`);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = performance.now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (performance.now() - t0 > (o.timeout ?? 20000)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${player().mode}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.15);
    move(dx, dz);
    await sleep(20);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await sleep(o.settle ?? 120);
};
const shot = async (name) => {
  if (typeof window.__shot !== 'function') return;
  D.timeScale(0.25);
  await sleep(150);
  await window.__shot(name);
  D.timeScale(SCALE);
};
const anchor = (name) => D.region('anchorPos', { name });

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 8000);
  if (D.state().region !== 'den') return fail('region is not den');
  const spawn = anchor('spawn_nest');
  const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[2] - b[2]) <= tol;
  if (!near(pos(), spawn, 0.15)) return fail(`the rat did not spawn at spawn_nest: ${JSON.stringify(pos())} vs ${JSON.stringify(spawn)}`);
  note('start at spawn_nest');
  const hides = D.region('hideSpots');
  if (!Array.isArray(hides) || hides.length < 4) return fail('the den lists fewer than 4 hide spots');

  // ---- 1. Climb the chopstick ladder.
  const ladder = anchor('a_ladder');
  await goto(ladder[0], ladder[2] + 0.1, { tol: 0.05 });
  await turnTo(Math.PI); // face the dais so up the wall is forward
  move(0, -1);
  await until('climb start', () => player().mode === 'climb', 4000);
  note('climbing the chopstick ladder');
  await until('near the top', () => pos()[1] > 0.36, 6000);
  await shot('den_verb_climb');
  await until('on the dais', () => player().mode === 'ground' && pos()[1] > 0.38, 8000);
  stop();
  await sleep(200);
  const shrine = anchor('shrine');
  if (Math.abs(pos()[0] - shrine[0]) > 0.6 || Math.abs(pos()[2] - shrine[2]) > 0.4) return fail(`not on the shrine dais after the climb: ${JSON.stringify(pos())}`);
  note(`on the dais at ${pos().map((n) => +n.toFixed(2))}`);
  // Walk off the front and down to the floor (a 40 cm drop: fall noise, no damage in P1).
  move(0, 1);
  await until('back on the floor', () => player().mode === 'ground' && pos()[1] < 0.03 && pos()[2] > -1.2, 6000);
  stop();

  // ---- 2. Squeeze through the matchbox drawer slot.
  const west = anchor('a_chest_west');
  const east = anchor('a_chest_east');
  await goto(west[0] - 0.3, west[2], { tol: 0.05 });
  await turnTo(Math.PI / 2); // face east, into the slot
  move(1, 0);
  await until('squeeze start', () => player().mode === 'squeeze', 5000);
  note('squeezing through the drawer slot');
  await sleep(120);
  await shot('den_verb_squeeze');
  await until('out the other side', () => player().mode === 'ground' && pos()[0] > east[0] - 0.02, 8000);
  stop();
  if (!modes().some((m) => m.includes('squeeze'))) return fail('no squeeze mode event');
  note(`through the chest at ${pos().map((n) => +n.toFixed(2))}`);

  // ---- 3. Jump onto the wet pipe and cross the trench.
  const bw = anchor('a_bridge_west');
  const be = anchor('a_bridge_east');
  await goto(bw[0] - 0.3, bw[2], { tol: 0.05 });
  await goto(bw[0], bw[2], { tol: 0.03 });
  D.input('sprint', true);
  move(1, 0);
  // Run up and hop in sim time (P2-057: a wall clock hold is a bigger jump on a loaded page): 0.24 s, then 0.14 s held,
  // what the old 120 ms and 70 ms gave at time scale 2.
  await simPress('jump', 0.14, 0.24);
  let onPipe = false;
  let maxDrop = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < 6000 && pos()[0] < be[0] - 0.02) {
    const p = pos();
    if (p[0] > 0.5 && p[0] < 0.8) {
      if (!onPipe && p[1] > 0.04) await shot('den_verb_pipe');
      onPipe = onPipe || p[1] > 0.04;
    }
    maxDrop = Math.min(maxDrop, p[1]);
    await sleep(20);
  }
  D.input('sprint', false);
  stop();
  await sleep(300);
  if (pos()[0] < be[0] - 0.1) return fail(`did not cross the trench: ${JSON.stringify(pos())} (lowest y ${maxDrop.toFixed(3)})`);
  if (!onPipe) return fail(`crossed the trench x range without being on the pipe (lowest y ${maxDrop.toFixed(3)}): it must be the pipe, not the trench bed`);
  note(`crossed the wet pipe, lowest y ${maxDrop.toFixed(3)}`);

  // ---- 4. Sneak to the hatch past the sleeping pups.
  const hatch = anchor('hatch');
  const e0 = events().length;
  await goto(hatch[0], hatch[2], { sneak: true, tol: 0.12, timeout: 30000 });
  const radii = events().slice(e0).filter((e) => e.type === 'noise:emit' && e.data.kind === 'step').map((e) => e.data.radius);
  const maxR = Math.max(0, ...radii);
  await shot('den_verb_hatch');
  note(`at the hatch, sneak step radius max ${maxR.toFixed(2)} over ${radii.length} steps`);
  if (!(radii.length > 5 && maxR < 0.8)) return fail(`sneaking should make small noise rings (got ${maxR})`);
  return { ok: true, log, modes: modes() };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
