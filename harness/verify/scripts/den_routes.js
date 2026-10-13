// The den's two traversal routes (P2-066, GAME.md "Traversal routes in every region"; layout.ts SHELVES, LED_STRING;
// regions.json den notes), driven end to end with real input. Page-side: the body of an async function, run in lockstep.
// Rules (VERIFY.md autopilot): the setup of each route is one respawn at its start anchor; after that the script drives the
// game ONLY through window.__nezumi.debug.input and reads state and events. No teleports, no camera hacks.
//   Route A "pantry shelf run" (a_route_pantry): a full jump and a ledge grab onto Miso's pantry (0.53 m), then three wall
//     shelves along the north wall over the 2.2 m drain (single jumps), and a jump down onto Denki's bench. Never in the drain.
//   Route B "LED bead string" (a_route_bench): a hop onto the bench, then, sneaking, onto the LED string (a balance line) at
//     its start, along it over the pups' corner and off its end onto the hatch towel, to the hatch. No pup stirs.
// Shots (rat height, the follow camera): den_route_pantry, den_route_shelves, den_route_bench, den_route_led, den_route_hatch.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const anchor = (name) => D.region('anchorPos', { name });
const camYaw = () => D.region('cameraYaw');
const fmt = (p) => JSON.stringify(p.map((n) => +n.toFixed(3)));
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
const until = (what, fn, simSec = 12) => S.until(what, fn, simSec, { ctx: () => `pos ${fmt(pos())}, mode ${player().mode}` });
// The drain (layout.ts TRENCH): a route that goes down into it fails at once.
const DRAIN = { x0: 0.45, x1: 2.65 };
let wet = null;
const watchDrain = () => {
  const p = pos();
  if (!wet && p[0] > DRAIN.x0 + 0.02 && p[0] < DRAIN.x1 - 0.02 && p[1] < -0.03) wet = `in the drain at ${fmt(p)}`;
  if (wet) throw new Error(wet);
};
/** Steers once per render frame toward (x, z); `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    watchDrain();
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol || (o.stopIf && o.stopIf())) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${fmt(p)} mode ${player().mode}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    D.input('sneak', false);
    await S.waitSim(o.settle ?? 0.24);
  }
};
/**
 * A jump placed by position (as the autopilot's jump step, P2-143): runs the line from `from` to `to` (pure pursuit 0.25 m
 * ahead on it), presses jump for `hold` sim seconds as the rat passes `from` (leading by what it covers in its gather and
 * half a frame), keeps the stick toward `to`, and returns when it stands again (a caught ledge pulls up with the stick held).
 */
const jumpLine = async (from, to, hold, label) => {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / len;
  const uz = (to[1] - from[1]) / len;
  let prev = null;
  for (let i = 0; ; i++) {
    watchDrain();
    const p = pos();
    const along = (p[0] - from[0]) * ux + (p[2] - from[1]) * uz;
    const t = now();
    const speed = prev && t > prev.t ? Math.max(0, (along - prev.along) / (t - prev.t)) : 0;
    prev = { t, along };
    if (along + speed * 0.07 >= 0) {
      const across = (p[0] - from[0]) * uz - (p[2] - from[1]) * ux;
      if (along > 0.15 || Math.abs(across) > 0.06 || player().mode !== 'ground') throw new Error(`${label}: missed the take-off at ${fmt(p)} (along ${along.toFixed(2)}, across ${across.toFixed(2)}, mode ${player().mode})`);
      break;
    }
    if (i > 900) throw new Error(`${label}: no take-off, still ${(-along).toFixed(2)} m short at ${fmt(p)}`);
    move(from[0] + ux * (along + 0.25) - p[0], from[1] + uz * (along + 0.25) - p[2]);
    await S.frames(1);
  }
  const p0 = pos();
  move(to[0] - p0[0], to[1] - p0[2]);
  await S.simPress('jump', hold);
  await until(`${label}: in the air`, () => player().mode !== 'ground', 1);
  await until(`${label}: standing again`, () => {
    watchDrain();
    const p = pos();
    move(to[0] - p[0], to[1] - p[2]);
    return player().mode === 'ground' && player().grounded;
  }, 5);
  stop();
  await S.waitSim(0.2);
  note(`${label}: down at ${fmt(pos())}`);
};
const modesSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}`);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'den') return fail('region is not den');
  const Z = -1.89; // layout.ts ROUTE_PANTRY.lineZ: along the middle of the wall shelves
  const SH = [[0.62, 1.22, 0.58], [1.48, 2.08, 0.58], [2.3, 3.02, 0.5]]; // layout.ts SHELVES: x0, x1, top

  // ---- Route A: the pantry shelf run.
  if (!D.respawn('a_route_pantry')) return fail('no a_route_pantry anchor');
  await S.waitSim(0.6);
  const a0 = D.events().length;
  const startA = now();
  note(`route A from ${fmt(pos())}`);
  await S.shot('den_route_pantry');
  await jumpLine([0.36, -1.42], [0.36, -1.95], 0.3, 'onto the pantry (jump and grab)');
  if (pos()[1] < 0.5) return fail(`not on the pantry top: ${fmt(pos())}`);
  await goto(0.18, Z, { tol: 0.04, sneak: true });
  await jumpLine([0.38, Z], [SH[0][1], Z], 0.12, 'pantry to shelf 1');
  if (Math.abs(pos()[1] - SH[0][2]) > 0.02) return fail(`not on shelf 1: ${fmt(pos())}`);
  await goto(SH[0][1] - 0.32, Z, { tol: 0.05 });
  await jumpLine([SH[0][1] - 0.07, Z], [SH[1][1], Z], 0.14, 'shelf 1 to shelf 2');
  if (Math.abs(pos()[1] - SH[1][2]) > 0.02) return fail(`not on shelf 2: ${fmt(pos())}`);
  await S.shot('den_route_shelves');
  await goto(SH[1][1] - 0.32, Z, { tol: 0.05 });
  await jumpLine([SH[1][1] - 0.07, Z], [SH[2][1], Z], 0.14, 'shelf 2 to shelf 3');
  if (Math.abs(pos()[1] - SH[2][2]) > 0.02) return fail(`not on shelf 3: ${fmt(pos())}`);
  await goto(SH[2][1] - 0.32, Z, { tol: 0.05 });
  // Toward the bench's clear front strip (Denki's board and coil lie further back).
  await jumpLine([SH[2][1] - 0.07, Z], [3.75, -1.62], 0.14, 'shelf 3 to the bench');
  const benchTop = 0.23;
  if (Math.abs(pos()[1] - benchTop) > 0.02 || pos()[0] < 3.3) return fail(`not on Denki's bench: ${fmt(pos())}`);
  await S.waitSim(0.4);
  await S.shot('den_route_bench');
  const modesA = modesSince(a0);
  if (!modesA.includes('air>hang') || !modesA.includes('hang>mantle')) return fail(`route A: no ledge grab and pull up onto the pantry (${modesA.join(' ')})`);
  note(`route A done in ${(now() - startA).toFixed(1)} s of sim: ${modesA.join(' ')}`);

  // ---- Route B: the LED bead string.
  if (!D.respawn('a_route_bench')) return fail('no a_route_bench anchor');
  await S.waitSim(0.6);
  const b0 = D.events().length;
  const startB = now();
  const pups0 = D.region('pups');
  note(`route B from ${fmt(pos())}, pups ${pups0.map((p) => p.state).join(',')}`);
  D.input('sneak', false);
  await jumpLine([4.2, -1.36], [4.2, -1.8], 0.16, 'onto the bench');
  if (pos()[1] < 0.2) return fail(`not on the bench: ${fmt(pos())}`);
  // Line up 14 cm behind the string's start on its line, then walk along it, sneaking, past its end to the towel.
  const LED = { from: [4.26, -1.62], to: [4.6, -0.7] };
  const l = Math.hypot(LED.to[0] - LED.from[0], LED.to[1] - LED.from[1]);
  const u = [(LED.to[0] - LED.from[0]) / l, (LED.to[1] - LED.from[1]) / l];
  await goto(LED.from[0] - u[0] * 0.14, LED.from[1] - u[1] * 0.14, { tol: 0.04, sneak: true });
  const past = [LED.to[0] + u[0] * 0.12, LED.to[1] + u[1] * 0.12];
  // Half way along the string the stick stays on (keep): the shot holds the sim, then the walk goes on off its end.
  await goto(LED.from[0] + u[0] * 0.45, LED.from[1] + u[1] * 0.45, { tol: 0.05, sneak: true, timeout: 12, keep: true });
  if (player().mode !== 'balance') return fail(`not balancing on the LED string half way along it: mode ${player().mode} at ${fmt(pos())}`);
  await S.shot('den_route_led');
  await goto(past[0], past[1], { tol: 0.1, sneak: true, timeout: 20, keep: true });
  const modesB = modesSince(b0);
  if (!modesB.includes('ground>balance')) return fail(`route B: never on the LED string (${modesB.join(' ')})`);
  const hatch = anchor('hatch');
  await goto(hatch[0], hatch[2], { tol: 0.1, sneak: true, timeout: 12 });
  await S.waitSim(0.4);
  await S.shot('den_route_hatch');
  const pups1 = D.region('pups');
  if (!pups1.every((p) => p.state === 'asleep')) return fail(`route B woke a pup: ${pups1.map((p) => `${p.id} ${p.state} ${p.meter}`).join(', ')}`);
  note(`route B done in ${(now() - startB).toFixed(1)} s of sim: ${modesB.join(' ')}; pups ${pups1.map((p) => `${p.state} ${(+p.meter).toFixed(2)}`).join(', ')}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
