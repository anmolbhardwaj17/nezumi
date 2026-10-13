// The den's verbs with real input only (P1-007; M01 teaches exactly these). Page-side: the body of an async function.
// Rules (VERIFY.md autopilot): it drives the game ONLY through window.__nezumi.debug.input and reads state and events.
// No respawn, no camera hacks, no teleports: the rat starts at spawn_nest and walks the M01 route:
//   1 climb the chopstick ladder to the shrine dais (70 cm since P2-066) and walk off it (a landing roll), 2 squeeze through
//   the matchbox drawer slot, 3 walk onto the wet pipe (a balance line since P2-066) and along it over the 2.2 m drain,
//   4 sneak past the sleeping pups to the hatch.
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
  await until('climb start', () => player().mode === 'climb', 8);
  note('climbing the chopstick ladder');
  await until('near the top', () => pos()[1] > 0.62, 12);
  await shot('den_verb_climb');
  await until('on the dais', () => player().mode === 'ground' && pos()[1] > 0.68, 16);
  stop();
  await S.waitSim(0.4);
  const shrine = anchor('shrine');
  if (Math.abs(pos()[0] - shrine[0]) > 0.6 || Math.abs(pos()[2] - shrine[2]) > 0.4) return fail(`not on the shrine dais after the climb: ${JSON.stringify(pos())}`);
  note(`on the dais at ${pos().map((n) => +n.toFixed(2))}`);
  // Walk off the front and down to the floor: a 70 cm drop at a walk is a landing roll (TECH.md "Landings and falls").
  move(0, 1);
  await until('back on the floor', () => player().mode === 'ground' && pos()[1] < 0.03 && pos()[2] > -1.2, 12);
  stop();
  const drop = player().lastLanding;
  if (!drop || drop.kind !== 'roll' || drop.height < 0.6) return fail(`the walk off the 70 cm dais should land in a roll: ${JSON.stringify(drop)}`);
  note(`off the dais: ${drop.kind} from ${drop.height} m`);

  // ---- 2. Squeeze through the matchbox drawer slot.
  const west = anchor('a_chest_west');
  const east = anchor('a_chest_east');
  await goto(west[0] - 0.3, west[2], { tol: 0.05 });
  await turnTo(Math.PI / 2); // face east, into the slot
  move(1, 0);
  await until('squeeze start', () => player().mode === 'squeeze', 10);
  note('squeezing through the drawer slot');
  await S.waitSim(0.24);
  await shot('den_verb_squeeze');
  await until('out the other side', () => player().mode === 'ground' && pos()[0] > east[0] - 0.02, 16);
  stop();
  if (!modes().some((m) => m.includes('squeeze'))) return fail('no squeeze mode event');
  note(`through the chest at ${pos().map((n) => +n.toFixed(2))}`);

  // ---- 3. Walk onto the wet pipe (a balance line, P2-066) and along it over the drain, sprinting once on it.
  const bw = anchor('a_bridge_west');
  const be = anchor('a_bridge_east');
  await goto(bw[0] - 0.3, bw[2], { tol: 0.05 });
  await goto(bw[0], bw[2], { tol: 0.03 });
  const m0 = events().length;
  let onPipe = false;
  let maxDrop = 0;
  const t0 = now();
  while (now() - t0 < 12 && pos()[0] < be[0] - 0.02) {
    const p = pos();
    const balancing = player().mode === 'balance';
    D.input('sprint', balancing);
    move(1, (bw[2] - p[2]) * 2);
    if (balancing && !onPipe && p[0] > 0.9) {
      onPipe = true;
      await shot('den_verb_pipe');
    }
    maxDrop = Math.min(maxDrop, p[1]);
    await S.frames(1);
  }
  D.input('sprint', false);
  stop();
  await S.waitSim(0.6);
  if (pos()[0] < be[0] - 0.1) return fail(`did not cross the drain: ${JSON.stringify(pos())} (lowest y ${maxDrop.toFixed(3)})`);
  if (!onPipe || !modes().slice(0).some((m) => m.startsWith('ground>balance'))) return fail(`crossed the drain x range without balancing on the pipe (lowest y ${maxDrop.toFixed(3)})`);
  if (maxDrop < -0.02) return fail(`the rat dipped into the drain (lowest y ${maxDrop.toFixed(3)})`);
  note(`balanced across the wet pipe, lowest y ${maxDrop.toFixed(3)}, modes ${events().slice(m0).filter((e) => e.type === 'player:mode').map((e) => e.data.to).join('>')}`);

  // ---- 4. Sneak to the hatch past the sleeping pups.
  const hatch = anchor('hatch');
  const e0 = events().length;
  await goto(hatch[0], hatch[2], { sneak: true, tol: 0.12, timeout: 60 });
  const radii = events().slice(e0).filter((e) => e.type === 'noise:emit' && e.data.kind === 'step').map((e) => e.data.radius);
  const maxR = Math.max(0, ...radii);
  await shot('den_verb_hatch');
  note(`at the hatch, sneak step radius max ${maxR.toFixed(2)} over ${radii.length} steps`);
  if (!(radii.length > 5 && maxR < 0.8)) return fail(`sneaking should make small noise rings (got ${maxR})`);
  return { ok: true, log, modes: modes() };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
