// The two shotengai routes off the floor, driven end to end with real input only (P2-019, GAME.md "Traversal routes in
// every region"). Page-side: the body of an async function; the scenario runs in lockstep.
// Rules (VERIFY.md autopilot): the setup of each route is one respawn at its start anchor; after that the script drives the
// game ONLY through window.__nezumi.debug.input and reads state and events. No teleports, no camera hacks.
//   Route A "lantern line" (quiet, slow, above the eye line): ramen_noren, climb the drainpipe (pole), mantle onto the ramen
//     awning, walk to the lantern line, balance 6.8 m across the arcade to the tobacconist's awning, walk off its front edge
//     (a 2.2 m drop onto the flattened cardboard), drop_tobacco_machine.
//   Route B "bike rail" (fast, low, loud): drop_tobacco_machine, jump and pull up onto the cans bin (0.62 m), step off its
//     end onto the bicycle rack's steel rail, sprint along it, drop off its end onto the tile, alley_mouth.
// FAILS when a route does not reach its end anchor, a move of the route does not happen (pole climb, mantle, balance, hang
// and pull up), or route A is not quieter than route B (the loudest step or landing radius each made off the floor).
// Shots: sg_route_a_pipe, sg_route_a_line, sg_route_a_drop, sg_route_b_bin, sg_route_b_rail, sg_route_b_alley.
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
/** Steers once per render frame toward (x, z); `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.stopIf && o.stopIf()) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 40} s of sim at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${player().mode}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.15);
    move(dx, dz);
    await S.frames(1);
  }
  if (!o.keep) stop();
  D.input('sneak', false);
  D.input('sprint', false);
  if (!o.keep) await S.waitSim(o.settle ?? 0.24);
};
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[2] - b[2]) <= tol;
const modesSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}`);
/** Player noises (steps, landings) since the event index: the loudest radius and its surface. */
const loudest = (i0, i1) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events().slice(i0, i1)) {
    if (e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos.map((n) => +n.toFixed(2)) };
  }
  return best;
};

const result = { routeA: null, routeB: null };
try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'shotengai') return fail('region is not shotengai');

  // ================= Route A: ramen_noren -> drainpipe -> ramen awning -> lantern line -> tobacconist's awning -> drop.
  if (!D.respawn('ramen_noren')) return fail('no ramen_noren anchor');
  await S.waitSim(0.6);
  const startA = now();
  const evA = D.events().length;
  note('A: start at ramen_noren');
  const pipe = anchor('a_drainpipe');
  await goto(pipe[0] + 0.25, pipe[2] + 0.2, { tol: 0.06, timeout: 30 });
  await turnTo(Math.PI);
  await goto(pipe[0], pipe[2], { tol: 0.02, slow: true });
  move(0, -1);
  await until('A: climb start (drainpipe)', () => player().mode === 'climb', 6);
  const offA = D.events().length;
  note('A: climbing the drainpipe');
  await until('A: half way up', () => pos()[1] > 1.2, 12);
  await S.shot('sg_route_a_pipe');
  await until('A: on the ramen awning', () => player().mode === 'ground' && pos()[1] > 2.1, 16);
  stop();
  await S.waitSim(0.4);
  note(`A: on the awning at ${pos().map((n) => +n.toFixed(2))}`);
  const ls = anchor('a_line_start');
  // Up to the line's start, sneaking the last bit: a Weighty stop slides on, and the line catches only within 7 cm of it.
  await goto(ls[0] - 0.25, ls[2], { tol: 0.05, timeout: 20 });
  await goto(ls[0], ls[2], { tol: 0.015, timeout: 10, sneak: true });
  if (pos()[1] < 2.1) return fail(`A: fell off the ramen awning on the way to the line: ${JSON.stringify(pos())}`);
  note(`A: at the line start ${pos().map((n) => +n.toFixed(3))} mode ${player().mode}`);
  await turnTo(0.145);
  const le = anchor('a_line_end');
  // Walk along the line (the stick along it, steering at the far end): it catches the feet past its start.
  const tA = now();
  for (;;) {
    const p = pos();
    if (player().mode === 'balance' && p[2] > 0) break;
    if (now() - tA > 20) return fail(`A: never balanced past the arcade's middle: ${JSON.stringify(p)} mode ${player().mode}`);
    move(le[0] - p[0], le[2] - p[2]);
    await S.frames(1);
  }
  await S.shot('sg_route_a_line');
  await goto(le[0], le[2], { tol: 0.06, timeout: 30 });
  if (pos()[1] < 2.1) return fail(`A: not on the tobacconist's awning after the line: ${JSON.stringify(pos())}`);
  note(`A: across the line, on the tobacconist's awning at ${pos().map((n) => +n.toFixed(2))}`);
  // Step east of the line, then walk off the awning's front edge onto the cardboard.
  await goto(9.05, 3.6, { tol: 0.05, timeout: 12 });
  await turnTo(Math.PI);
  move(0, -1);
  await until('A: off the awning', () => player().mode === 'air' || pos()[1] < 2.0, 6);
  await until('A: landed on the cardboard', () => player().grounded && pos()[1] < 0.05, 6);
  stop();
  await S.waitSim(0.5);
  const backA = D.events().length;
  await S.shot('sg_route_a_drop');
  const drop = anchor('drop_tobacco_machine');
  await goto(drop[0], drop[2], { tol: 0.06, timeout: 12 });
  if (!near(pos(), drop, 0.1)) return fail(`A: not at drop_tobacco_machine: ${JSON.stringify(pos())}`);
  const mA = modesSince(evA);
  for (const m of ['ground>climb', 'climb>mantle', 'ground>balance', 'balance>ground']) if (!mA.includes(m)) return fail(`A: no ${m} (modes ${mA.join(' ')})`);
  result.routeA = { sec: +(now() - startA).toFixed(2), loudest: loudest(offA, backA), modes: mA };
  note(`A: done in ${result.routeA.sec} s, loudest ${JSON.stringify(result.routeA.loudest)}`);

  // ================= Route B: drop_tobacco_machine -> cans bin (ledge) -> bike rail (balance, sprint) -> drop -> alley_mouth.
  if (!D.respawn('drop_tobacco_machine')) return fail('no drop_tobacco_machine anchor');
  await S.waitSim(0.6);
  const startB = now();
  const evB = D.events().length;
  note('B: start at drop_tobacco_machine');
  // A run up at the bin (0.62 m): walking at it, a full jump 0.4 m short of its face, the paws catch the lid's edge.
  const bin = anchor('b_bin');
  await goto(bin[0] - 0.35, bin[2], { tol: 0.04, timeout: 20 });
  await turnTo(Math.PI / 2);
  const offB = D.events().length;
  for (let i = 0; i < 600 && pos()[0] < bin[0] + 0.05; i++) {
    move(1, (bin[2] - pos()[2]) * 4);
    await S.frames(1);
  }
  D.input('jump', true);
  await S.waitSim(0.28);
  D.input('jump', false);
  await until('B: the grab on the bin', () => player().mode === 'hang' || (player().grounded && pos()[1] > 0.55), 3).catch((e) => {
    throw new Error(`${e.message}; modes ${modesSince(evB).join(' ')}`);
  });
  note(`B: ${player().mode} at the bin`);
  await until('B: on the bin', () => player().mode === 'ground' && pos()[1] > 0.55, 6);
  stop();
  await S.waitSim(0.4);
  await S.shot('sg_route_b_bin');
  note(`B: on the bin at ${pos().map((n) => +n.toFixed(2))}`);
  const bt = anchor('b_bin_top');
  await goto(bt[0], bt[2], { tol: 0.03, timeout: 8, slow: true });
  await turnTo(Math.PI / 2);
  move(1, 0);
  await until('B: on the rail', () => player().mode === 'balance', 4);
  note('B: on the rail');
  D.input('sprint', true);
  const re = anchor('b_rail_end');
  await until('B: half way along the rail', () => pos()[0] > 13.6, 8);
  await S.shot('sg_route_b_rail');
  await until('B: off the rail end', () => player().mode !== 'balance' && pos()[0] > re[0] - 0.1, 8);
  await until('B: on the floor past the rail', () => player().grounded && pos()[1] < 0.05, 4);
  D.input('sprint', false);
  stop();
  await S.waitSim(0.3);
  const backB = D.events().length;
  const alley = anchor('alley_mouth');
  await goto(17.0, 3.45, { tol: 0.1, timeout: 12 });
  await goto(alley[0], 3.45, { tol: 0.08, timeout: 12 });
  await goto(alley[0], alley[2], { tol: 0.08, timeout: 12 });
  await turnTo(0);
  await S.shot('sg_route_b_alley');
  if (!near(pos(), alley, 0.12)) return fail(`B: not at alley_mouth: ${JSON.stringify(pos())}`);
  const mB = modesSince(evB);
  for (const m of ['ground>balance', 'balance>air']) if (!mB.some((x) => x === m || (m === 'balance>air' && x.startsWith('balance>')))) return fail(`B: no ${m} (modes ${mB.join(' ')})`);
  if (!mB.some((m) => m.endsWith('>hang') || m.endsWith('>mantle'))) return fail(`B: no ledge grab onto the bin (modes ${mB.join(' ')})`);
  result.routeB = { sec: +(now() - startB).toFixed(2), loudest: loudest(offB, backB), modes: mB };
  note(`B: done in ${result.routeB.sec} s, loudest ${JSON.stringify(result.routeB.loudest)}`);

  // The choice: A is the quiet one, B the loud one.
  if (!(result.routeA.loudest.radius < result.routeB.loudest.radius)) return fail(`route A (${result.routeA.loudest.radius}) is not quieter than route B (${result.routeB.loudest.radius})`);
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e)), result };
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.input('jump', false);
  D.timeScale(1);
}
