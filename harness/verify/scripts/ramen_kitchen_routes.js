// The ramen kitchen's two traversal routes (P2-067, GAME.md "Traversal routes in every region"; layout.ts ROUTE_STOVE,
// ROUTE_RACK, CONDUIT; regions.json ramen_kitchen notes), driven end to end with real input. Page-side: the body of an async
// function, run in lockstep. Rules (VERIFY.md autopilot): the setup of each route is one respawn at its start anchor; after
// that the script drives the game ONLY through window.__nezumi.debug.input and reads state and events. No teleports, no camera hacks.
//   Route 1 "stove run" (a_cord): up the power strip cord (a pole) onto counter A, sneak east, a jump onto the east end of the
//     spice shelf's low board (1.2 m), a short hop onto the range's steel back shelf behind the stock pots (1.27 m), east along
//     it, walk off onto counter B, round the rice cooker, off the front edge to the tile at the fridge slot.
//   Route 2 "rack and fridge top" (a_rack): up the steel rack's south west post (a pole) onto its top board (1.65 m), north
//     along it, along the fridge's power conduit (a balance line) onto the fridge top (1.85 m), off its north edge onto counter B.
// Shots (rat height, the follow camera): rk_route1_cord, rk_route1_board, rk_route1_back_shelf, rk_route1_counter_b,
// rk_route1_slot, rk_route2_post, rk_route2_rack_top, rk_route2_conduit, rk_route2_fridge_top, rk_route2_counter_b.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const camYaw = () => D.region('cameraYaw');
const fmt = (p) => JSON.stringify(p.map((n) => +n.toFixed(3)));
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
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 12) => S.until(what, fn, simSec, { ctx: () => `pos ${fmt(pos())}, mode ${player().mode}` });
// Turns the camera with the look axis (a rate in rad/s) until it faces `target` (world yaw, 0 faces +z): the climbs are camera relative.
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
/** Steers once per render frame toward (x, z); `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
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
 * ahead on it), presses jump for `hold` sim seconds as the rat passes `from`, keeps the stick toward `to`, and returns when it
 * stands again (a caught ledge pulls up with the stick held).
 */
const jumpLine = async (from, to, hold, label, sneak = false) => {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / len;
  const uz = (to[1] - from[1]) / len;
  let prev = null;
  D.input('sneak', sneak);
  for (let i = 0; ; i++) {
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
    const p = pos();
    move(to[0] - p[0], to[1] - p[2]);
    return player().mode === 'ground' && player().grounded;
  }, 5);
  stop();
  D.input('sneak', false);
  await S.waitSim(0.2);
  note(`${label}: down at ${fmt(pos())}`);
};
/** Pushes toward (x, z) until the rat climbs, then until it stands again (a pole tops out onto its exit). */
const climbTo = async (x, z, label, shotAt, shotName) => {
  await until(`${label}: the climb starts`, () => {
    const p = pos();
    move(x - p[0], z - p[2]);
    return player().mode === 'climb';
  }, 6);
  let shotTaken = false;
  await until(`${label}: on top`, () => {
    const p = pos();
    if (!shotTaken && shotName && player().mode === 'climb' && p[1] > shotAt) return 'shot';
    move(x - p[0], z - p[2]);
    return player().mode === 'ground' && player().grounded && p[1] > 0.3;
  }, 12);
  if (shotName && !shotTaken && player().mode === 'climb') {
    shotTaken = true;
    D.input('move', [0, 0]);
    await S.shot(shotName);
    await until(`${label}: on top after the shot`, () => {
      const p = pos();
      move(x - p[0], z - p[2]);
      return player().mode === 'ground' && player().grounded && p[1] > 0.3;
    }, 12);
  }
  stop();
  await S.waitSim(0.4);
  note(`${label}: on top at ${fmt(pos())}`);
};
const modesSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}`);
const landingsSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'noise:emit' && e.data.kind === 'land').map((e) => `${e.data.surface ?? '?'} ${(+e.data.radius).toFixed(2)} m at y ${(+e.data.pos[1]).toFixed(2)}`);
const near = (h, target, tol = 0.03) => Math.abs(pos()[1] - target) <= tol && player().mode === 'ground';

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'ramen_kitchen') return fail('region is not ramen_kitchen');
  // layout.ts: COUNTER_H 0.9, SHELF.lowTop 1.2, BACK_SHELF.top 1.27 (x -0.3 to 0.8), RACK.top 1.647, FRIDGE.height 1.85,
  // ROUTE_STOVE (counterJump, boardHop, shelfZ, counterBZ, dropOff), CONDUIT x 2.4, ROUTE_RACK.
  const CNT = 0.9;
  const BOARD = 1.2;
  const BACK = 1.27;
  const RACK_TOP = 1.647;
  const FRIDGE_TOP = 1.85;
  const SHELF_Z = -1.935;

  // ---- Route 1: the stove run.
  if (!D.respawn('a_cord')) return fail('no a_cord anchor');
  await S.waitSim(0.6);
  const a0 = D.events().length;
  const startA = now();
  note(`route 1 from ${fmt(pos())}`);
  await turnTo(Math.PI);
  await climbTo(-1.1, -1.65, 'up the cord', 0.45, 'rk_route1_cord');
  if (!near(pos()[1], CNT)) return fail(`not on counter A after the cord: ${fmt(pos())}`);
  await goto(-0.55, -1.6, { tol: 0.04, sneak: true });
  await jumpLine([-0.55, -1.72], [-0.55, -2.1], 0.12, 'onto the low board', true);
  if (!near(pos()[1], BOARD)) return fail(`not on the spice shelf's low board: ${fmt(pos())}`);
  await S.waitSim(0.5);
  await S.shot('rk_route1_board');
  await goto(-0.48, SHELF_Z, { tol: 0.03, sneak: true });
  await jumpLine([-0.42, SHELF_Z], [-0.1, SHELF_Z], 0.06, 'the hop onto the steel back shelf', true);
  if (!near(pos()[1], BACK)) return fail(`not on the back shelf: ${fmt(pos())}`);
  // Along the shelf behind the pots (M02's chashu end lies here in the mission); the follow camera settles behind the rat.
  await goto(0.45, SHELF_Z, { tol: 0.04, sneak: true });
  await S.waitSim(1.2);
  await S.shot('rk_route1_back_shelf');
  await goto(0.72, SHELF_Z, { tol: 0.04, sneak: true });
  await goto(1.0, -1.9, { tol: 0.06, sneak: true });
  if (!near(pos()[1], CNT)) return fail(`not on counter B off the back shelf: ${fmt(pos())}`);
  await goto(1.28, -1.9, { tol: 0.06, sneak: true });
  await S.shot('rk_route1_counter_b');
  await goto(1.36, -1.47, { tol: 0.05, sneak: true });
  await goto(1.72, -1.47, { tol: 0.05, sneak: true });
  await goto(1.72, -1.17, { tol: 0.06, sneak: true });
  if (pos()[1] > 0.05) return fail(`not down on the tile at the fridge: ${fmt(pos())}`);
  const slot = D.region('anchorPos', { name: 'under_fridge' });
  await goto(slot[0] - 0.08, slot[2], { tol: 0.06 });
  await turnTo(Math.PI / 2);
  await S.waitSim(0.5);
  await S.shot('rk_route1_slot');
  const modesA = modesSince(a0);
  const landA = landingsSince(a0);
  if (!modesA.includes('ground>climb')) return fail(`route 1: no climb (${modesA.join(' ')})`);
  note(`route 1 done in ${(now() - startA).toFixed(1)} s of sim: ${modesA.join(' ')}; landings ${landA.join(', ')}`);

  // ---- Route 2: the rack and the fridge top.
  if (!D.respawn('a_rack')) return fail('no a_rack anchor');
  await S.waitSim(0.6);
  const b0 = D.events().length;
  const startB = now();
  note(`route 2 from ${fmt(pos())}`);
  await turnTo(Math.PI);
  await climbTo(2.115, 0.4, 'up the rack post', 0.9, 'rk_route2_post');
  if (!near(pos()[1], RACK_TOP)) return fail(`not on the rack's top board: ${fmt(pos())}`);
  await goto(2.4, 0.4, { tol: 0.05, sneak: true });
  await S.waitSim(0.4);
  await S.shot('rk_route2_rack_top');
  await goto(2.4, -0.12, { tol: 0.04, sneak: true });
  // Along the conduit; half way the stick stays on (keep) for the shot, then on off its end onto the fridge top.
  await goto(2.4, -0.45, { tol: 0.05, sneak: true, keep: true, timeout: 12 });
  if (player().mode !== 'balance') return fail(`not balancing on the conduit half way along it: mode ${player().mode} at ${fmt(pos())}`);
  await S.shot('rk_route2_conduit');
  await goto(2.4, -0.95, { tol: 0.06, sneak: true, timeout: 12 });
  await goto(2.25, -1.05, { tol: 0.06, sneak: true });
  if (!near(pos()[1], FRIDGE_TOP)) return fail(`not on the fridge top: ${fmt(pos())}`);
  await turnTo(-Math.PI / 2);
  await S.waitSim(0.5);
  await S.shot('rk_route2_fridge_top');
  await goto(2.25, -1.48, { tol: 0.06 });
  if (!near(pos()[1], CNT)) return fail(`not on counter B off the fridge top: ${fmt(pos())}`);
  await goto(1.5, -1.6, { tol: 0.08, sneak: true });
  await S.waitSim(0.5);
  await S.shot('rk_route2_counter_b');
  const modesB = modesSince(b0);
  if (!modesB.includes('ground>climb')) return fail(`route 2: no climb (${modesB.join(' ')})`);
  if (!modesB.includes('ground>balance')) return fail(`route 2: never on the conduit (${modesB.join(' ')})`);
  note(`route 2 done in ${(now() - startB).toFixed(1)} s of sim: ${modesB.join(' ')}; landings ${landingsSince(b0).join(', ')}`);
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
