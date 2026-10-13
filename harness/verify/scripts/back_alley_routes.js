// The two back alley routes off the flooded floor, driven end to end with real input only (P2-022, GAME.md "Traversal
// routes in every region"). Page-side: the body of an async function; the scenario runs in lockstep, in heavy rain (the
// alley floor is a flow zone: a rat touching it is wading, `state().player.wading`).
// Rules (VERIFY.md autopilot): the setup of each route is one respawn at its start anchor; after that the script drives the
// game ONLY through window.__nezumi.debug.input and reads state and events. No teleports, no camera hacks.
//   Route A "AC stack and laundry line" (quiet, slow, above the eye line): arcade_back, climb AC1's coil guard, mantle,
//     climb AC2's side, mantle, walk onto the laundry line and balance across the alley, step off onto AC4, walk off its
//     east edge onto the beer crates (cat_crate), step down onto the vent's ledge, denki_vent.
//   Route B "gas pipe" (fast, low, loud): arcade_back, onto the gas pipe at the south wall's foot, sprint it, jump onto the
//     meter box, climb AC4's side, mantle, the same drop onto the crates and the ledge, denki_vent.
// FAILS when a route touches the flooded floor (wading), does not reach denki_vent, a move of the route does not happen
// (climb, mantle, balance), or route A is not quieter (loudest step or landing radius) and slower than route B.
// Shots: ba_route_a_climb, ba_route_a_line, ba_route_a_crates, ba_route_b_pipe, ba_route_b_climb, ba_route_vent.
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
// Every wait and goto also watches the water: a route that touches the flooded floor fails at once.
let wet = null;
const dry = () => {
  const p = player();
  if (p && p.wading && !wet) wet = `wading in ${p.wading} at ${JSON.stringify(p.pos.map((n) => +n.toFixed(2)))} (mode ${p.mode})`;
  return !wet;
};
const until = (what, fn, simSec = 24) =>
  S.until(what, () => (dry(), fn() || !!wet), simSec, { ctx: () => `pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode}` }).then(() => {
    if (wet) throw new Error(`${what}: ${wet}`);
  });
/** Steers once per render frame toward (x, z); `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    if (!dry()) throw new Error(`goto (${x}, ${z}): ${wet}`);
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
    if (e.data.kind === 'squeak' || e.data.kind === 'climb') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos.map((n) => +n.toFixed(2)) };
  }
  return best;
};
/** Climbs the face ahead (east, +x): pushes in until the climb starts, holds up until the mantle lands on top. */
const climbEast = async (label, topY, shot) => {
  await turnTo(Math.PI / 2);
  move(1, 0);
  await until(`${label}: climb start`, () => player().mode === 'climb', 4);
  note(`${label}: climbing`);
  if (shot) {
    await until(`${label}: part way up`, () => pos()[1] > topY - 0.35, 6);
    await S.shot(shot);
  }
  await until(`${label}: on top`, () => player().mode === 'ground' && pos()[1] > topY - 0.03, 10);
  stop();
  await S.waitSim(0.3);
  note(`${label}: on top at ${pos().map((n) => +n.toFixed(2))}`);
};
/** From AC4's top: walk off its east edge onto the crates, step down onto the vent's ledge, to denki_vent. `sneak`: quietly. */
const crates_to_vent = async (label, shot, sneak) => {
  const top = anchor('a_ac4_top');
  await goto(top[0], top[2], { tol: 0.05, timeout: 16, sneak });
  if (pos()[1] < 1.3) throw new Error(`${label}: not on AC4 (${JSON.stringify(pos())})`);
  await turnTo(Math.PI / 2);
  D.input('sneak', !!sneak);
  for (let i = 0; i < 600 && !(player().mode === 'air' || pos()[1] < 1.3); i++) {
    move(1, 0);
    await S.frames(1);
  }
  await until(`${label}: landed on the crates`, () => player().grounded && player().mode === 'ground' && pos()[1] < 0.8, 4);
  stop();
  D.input('sneak', false);
  await S.waitSim(0.4);
  const crate = anchor('cat_crate');
  if (Math.abs(pos()[1] - crate[1]) > 0.04) throw new Error(`${label}: landed off the crates at ${JSON.stringify(pos())}`);
  note(`${label}: on the crates at ${pos().map((n) => +n.toFixed(2))}`);
  if (shot) await S.shot(shot);
  const vent = anchor('denki_vent');
  await goto(7.2, vent[2], { tol: 0.05, timeout: 12 });
  await goto(vent[0], vent[2], { tol: 0.05, timeout: 12, slow: true });
  if (!near(pos(), vent, 0.08) || Math.abs(pos()[1] - vent[1]) > 0.04) throw new Error(`${label}: not at denki_vent: ${JSON.stringify(pos())}`);
};

const result = { routeA: null, routeB: null };
try {
  D.timeScale(SCALE);
  await S.until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'back_alley') return fail('region is not back_alley');
  const info = D.region('backAlleyInfo') || {};
  if (!info.flood) return fail(`the alley is not flooded (weather ${info.weather}): the route must be proven over the water`);

  // ================= Route A: arcade_back -> AC1 -> AC2 -> laundry line -> AC4 -> crates -> denki_vent.
  if (!D.respawn('arcade_back')) return fail('no arcade_back anchor');
  await S.waitSim(0.6);
  wet = null;
  const startA = now();
  const evA = D.events().length;
  note('A: start at arcade_back');
  const a1 = anchor('a_ac1');
  await goto(a1[0] - 0.25, a1[2] + 0.15, { tol: 0.05, timeout: 20 });
  await goto(a1[0], a1[2], { tol: 0.02, timeout: 10, slow: true });
  await climbEast('A: AC1', 0.7, null);
  const a1t = anchor('a_ac1_top');
  // The AC tops are sheet steel: sneaked, they stay quiet.
  await goto(a1t[0], a1t[2], { tol: 0.02, timeout: 10, sneak: true });
  await climbEast('A: AC2', 1.4, 'ba_route_a_climb');
  // Onto the line: walk toward its start along it (it catches the feet over AC2's top), then steer to its far end.
  const ls = anchor('a_line_start');
  await goto(ls[0], ls[2], { tol: 0.04, timeout: 10, sneak: true, stopIf: () => player().mode === 'balance' });
  await turnTo(0.95);
  const ac4 = anchor('a_ac4_top');
  const lineEnd = [6.05, 1.45];
  const tL = now();
  for (;;) {
    if (!dry()) return fail(`A: ${wet}`);
    const p = pos();
    if (player().mode === 'balance' && p[2] > 0) break;
    if (now() - tL > 20) return fail(`A: never balanced past the alley's middle: ${JSON.stringify(p)} mode ${player().mode}`);
    move(lineEnd[0] - p[0], lineEnd[1] - p[2]);
    await S.frames(1);
  }
  note('A: on the laundry line over the water');
  await S.shot('ba_route_a_line');
  // The rest of the line and the step off its end onto AC4's steel top sneaking (a walk onto the steel rings 2 m round):
  // the stick along the line (steering at a point near its end would turn the stick across it and hop the rat off).
  const lineDir = [lineEnd[0] - 2.0, lineEnd[1] + 1.45];
  const tE = now();
  D.input('sneak', true);
  while (!(player().mode === 'ground' && pos()[1] > 1.35)) {
    if (!dry()) return fail(`A: ${wet}`);
    if (now() - tE > 30) return fail(`A: never stepped off the line onto AC4: ${JSON.stringify(pos())} mode ${player().mode}`);
    move(lineDir[0], lineDir[1]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  await S.waitSim(0.3);
  if (pos()[1] < 1.35) return fail(`A: not on AC4 after the line: ${JSON.stringify(pos())} mode ${player().mode}`);
  note(`A: across the line on AC4 at ${pos().map((n) => +n.toFixed(2))}`);
  await crates_to_vent('A', 'ba_route_a_crates', true);
  const backA = D.events().length;
  const mA = modesSince(evA);
  for (const m of ['ground>climb', 'climb>mantle', 'ground>balance', 'balance>ground']) if (!mA.includes(m)) return fail(`A: no ${m} (modes ${mA.join(' ')})`);
  if (mA.filter((m) => m === 'climb>mantle').length < 2) return fail(`A: expected two climbs (AC1, AC2): ${mA.join(' ')}`);
  result.routeA = { sec: +(now() - startA).toFixed(2), loudest: loudest(evA, backA), modes: mA };
  note(`A: done in ${result.routeA.sec} s, loudest ${JSON.stringify(result.routeA.loudest)}`);
  await S.shot('ba_route_vent');

  // ================= Route B: arcade_back -> gas pipe (sprint) -> meter box -> AC4 -> crates -> denki_vent.
  if (!D.respawn('arcade_back')) return fail('no arcade_back anchor');
  await S.waitSim(0.6);
  wet = null;
  const startB = now();
  const evB = D.events().length;
  note('B: start at arcade_back');
  const bp = anchor('b_pipe_start');
  await goto(bp[0] - 0.2, bp[2] - 0.2, { tol: 0.05, timeout: 20 });
  await goto(bp[0], bp[2], { tol: 0.025, timeout: 10, slow: true });
  await turnTo(Math.PI / 2);
  // Along the pipe: walk on, then sprint; at 0.45 m before the meter box jump onto it.
  const box = anchor('b_box');
  const tP = now();
  let jumped = false;
  let pipeShot = false;
  for (;;) {
    if (!dry()) return fail(`B: ${wet}`);
    const p = pos();
    const mode = player().mode;
    if (mode === 'balance' && !pipeShot && p[0] > 2.4) {
      pipeShot = true;
      await S.shot('ba_route_b_pipe');
    }
    if (mode === 'balance' && p[0] > 4.55 && !jumped) {
      jumped = true;
      D.input('jump', true);
      await S.waitSim(0.25);
      D.input('jump', false);
      continue;
    }
    if (jumped && player().grounded && mode === 'ground' && p[1] > 0.25) break;
    if (jumped && mode === 'ground' && p[1] < 0.15) return fail(`B: missed the meter box: ${JSON.stringify(p)}`);
    if (now() - tP > 20) return fail(`B: never reached the meter box: ${JSON.stringify(p)} mode ${mode}`);
    D.input('sprint', mode === 'balance' && p[0] > 1.6);
    move(1, (1.42 - p[2]) * (mode === 'balance' ? 0 : 3));
    await S.frames(1);
  }
  D.input('sprint', false);
  stop();
  await S.waitSim(0.3);
  note(`B: on the meter box at ${pos().map((n) => +n.toFixed(2))}`);
  await goto(box[0], box[2], { tol: 0.02, timeout: 10, slow: true });
  await climbEast('B: AC4', 1.4, 'ba_route_b_climb');
  // Over AC4's top the laundry line's last stretch crosses the way east: walking at it steps onto it, so go along it to its
  // end (by the wall) and step off there, as route A does.
  await goto(lineEnd[0], lineEnd[1], { tol: 0.06, timeout: 12, stopIf: () => player().mode === 'ground' && near(pos(), [lineEnd[0], 0, lineEnd[1]], 0.1) });
  await crates_to_vent('B', null, false);
  const backB = D.events().length;
  const mB = modesSince(evB);
  for (const m of ['ground>balance', 'balance>air', 'ground>climb', 'climb>mantle']) if (!mB.includes(m)) return fail(`B: no ${m} (modes ${mB.join(' ')})`);
  result.routeB = { sec: +(now() - startB).toFixed(2), loudest: loudest(evB, backB), modes: mB };
  note(`B: done in ${result.routeB.sec} s, loudest ${JSON.stringify(result.routeB.loudest)}`);

  // ================= Back up from the vent: hop onto the crates, climb the towel hung over AC4's east side, onto AC4.
  const evC = D.events().length;
  await turnTo(-Math.PI / 2);
  let hop = -1;
  for (let i = 0; i < 400 && !(player().grounded && player().mode === 'ground' && pos()[1] > 0.7); i++) {
    // Walk west along the ledge and hop (a tap) 15 cm short of the crates' side: they stand 9 cm over the ledge.
    if (hop < 0 && pos()[0] < 7.3) {
      hop = i;
      D.input('jump', true);
    }
    if (hop >= 0 && i === hop + 6) D.input('jump', false);
    move(-1, (1.33 - pos()[2]) * 3);
    await S.frames(1);
  }
  D.input('jump', false);
  if (pos()[1] < 0.7) return fail(`C: did not hop up onto the crates: ${JSON.stringify(pos())}`);
  await goto(6.39, 1.33, { tol: 0.02, timeout: 10, slow: true });
  move(-1, 0);
  await until('C: climb the towel', () => player().mode === 'climb', 4);
  await until('C: on AC4 again', () => player().mode === 'ground' && pos()[1] > 1.37, 8);
  stop();
  result.back = { modes: modesSince(evC), at: pos().map((n) => +n.toFixed(2)) };
  note(`C: back up the towel onto AC4 at ${result.back.at}`);

  // The choice: A is the quiet, slow one over the line, B the fast, loud one along the pipe.
  if (!(result.routeA.loudest.radius < result.routeB.loudest.radius)) return fail(`route A (${result.routeA.loudest.radius}) is not quieter than route B (${result.routeB.loudest.radius})`);
  if (!(result.routeA.sec > result.routeB.sec)) return fail(`route A (${result.routeA.sec} s) is not slower than route B (${result.routeB.sec} s)`);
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
