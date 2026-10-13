// P2-076: the den to kitchen connector, both ways, input only. Page-side: the body of an async function.
// Setup only: load the den, clear the save's "crossed" mark for this connector, and walk through the link with
// region('travel', {style: 'walk'}) (the same call the mission's link trigger makes when the rat steps onto the pipe mouth).
// From there it drives the rat through the connector ONLY with debug.input (move, look, jump), reads state and events:
//   up (first trip): the pipe north, the bend, the squeeze under the fallen slab, out into the cavity, jump and pull up onto
//   the footing, wait for the drip's burst to end, the conduit (balance line), the vent stack (pole climb) to the shelf,
//   the drain's light: the kitchen takes over at the grate.
//   back (a repeat trip, short): from the kitchen drain into the pipe past the squeeze, walk out to the den.
//   up again (short): from the den to the foot of the stack, climb, the grate.
// Measured: each trip's sim seconds (first trip 10 to 20 s, repeats shorter), that the kitchen was built before the rat
// reached the grate, and every render frame from the shelf to a second after the arrival (none over 100 ms). No loading
// screen may show. Shots at rat height: entering, the bend, the squeeze, the cavity, the footing, the line, the climb,
// the exit with the light ahead, and the arrivals.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const ID = 'conn_den_kitchen';
const player = () => D.state().player;
const pos = () => player().pos;
const now = () => S.clock().t;
const region = () => D.state().region;
const fail = (reason) => ({ ok: false, reason, log });
const r3 = (v) => v.map((n) => +n.toFixed(3));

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
    await S.frames(4);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(4);
};
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `region ${region()}, pos ${player() ? JSON.stringify(r3(pos())) : '-'}, mode ${player() ? player().mode : '-'}` });
/** Steers once per render frame toward (x, z) until within `tol`; sim second timeout. `keep` keeps walking (no stop). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    if (Math.hypot(dx, dz) <= tol) break;
    if (o.done && o.done()) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r3(p))} mode ${player().mode}`);
    move(dx, dz);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    await S.waitSim(o.settle ?? 0.15);
  }
};
const shot = S.shot;
const anchor = (name) => D.region('anchorPos', { name });

// Render frame times (wall ms between animation frames) while `rec.on`.
const rec = { on: false, frames: [], last: 0 };
// Every frame of the first trip in the connector too (informative: the background load must not hitch the walk).
const walk = { frames: [] };
const tick = (t) => {
  if (walk.last !== undefined && D.state().region === ID && !walk.stop) walk.frames.push(+(t - walk.last).toFixed(1));
  walk.last = t;
  if (rec.on) {
    if (rec.last > 0) rec.frames.push({ ms: +(t - rec.last).toFixed(1), region: D.state().region });
    rec.last = t;
  } else rec.last = 0;
  if (!rec.done) requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
let loadingSeen = null;
const watchLoading = () => {
  const l = D.ui('state').loading;
  if (l && l.visible && !loadingSeen) loadingSeen = { title: l.title, region: region(), t: now() };
};

/** Starts a trip through the link `via` (walk style) and waits for the rat to stand in the connector. */
const enter = async (via) => {
  const p = D.region('travel', { via, style: 'walk' });
  await until('the rat in the connector', () => {
    watchLoading();
    return region() === ID && player() && player().grounded;
  }, 10);
  const c = D.region('connector');
  note(`entered ${ID} via ${via}: mode ${c.active && c.active.mode}, at ${JSON.stringify(r3(pos()))}`);
  return { p, t0: now() };
};
/** Waits for the hand over to `to` and reads the trip record. */
const arrive = async (trip, to) => {
  await until(`arrival in ${to}`, () => {
    watchLoading();
    return region() === to && player() && player().grounded;
  }, 12);
  const r = await trip.p;
  const c = D.region('connector');
  return { result: r, last: c.last };
};

try {
  D.mission('resetSave');
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await until('the den', () => region() === 'den' && player() && player().grounded, 12);
  D.region('connectorSeen', { id: ID, seen: false });
  const pipe = anchor('kitchen_pipe');
  D.region('cameraPlace', { feet: pipe, yaw: Math.PI, pitch: 0.3 });
  await S.waitSim(0.3);

  // ---- Up, the first trip.
  const up = await enter('kitchen_pipe');
  await S.waitSim(0.35);
  await shot('conn_up_enter');
  await goto(0, 1.55, { keep: true, tol: 0.08 });
  await goto(0.06, 1.95, { keep: true, tol: 0.06 });
  await shot('conn_up_bend');
  await goto(0.2, 2.3, { keep: true, tol: 0.06 });
  const slabW = anchor('a_slab_west');
  const slabE = anchor('a_slab_east');
  await goto(slabW[0] - 0.2, slabW[2], { keep: true, tol: 0.05 });
  await shot('conn_up_slab');
  // The squeeze under the fallen slab: keep pushing east; the crawl takes the rat through.
  let squeezed = false;
  await goto(slabE[0], slabE[2], { tol: 0.06, timeout: 14, done: () => (player().mode === 'squeeze' ? ((squeezed = true), false) : false) });
  note(`through the slab (squeeze seen ${squeezed}) at ${JSON.stringify(r3(pos()))}`);
  if (!squeezed) return fail('the rat never squeezed under the slab');
  await shot('conn_up_cavity');
  // The footing: line up 0.22 m from its face, jump and grab its edge, forward held pulls up.
  const foot = anchor('a_footing');
  await goto(foot[0], foot[2], { tol: 0.03 });
  await shot('conn_up_footing');
  move(1, 0);
  await S.frames(2);
  await S.simPress('jump', 0.3);
  await until('hanging or up on the footing', () => ['hang', 'mantle'].includes(player().mode) || (player().grounded && pos()[1] > 0.5), 3);
  const grabbed = ['hang', 'mantle'].includes(player().mode);
  await until('standing on the footing', () => player().mode === 'ground' && player().grounded && pos()[1] > 0.5, 4);
  stop();
  note(`up the footing (${grabbed ? 'ledge grab and pull up' : 'landed on top'}) at ${JSON.stringify(r3(pos()))}`);
  // The conduit: wait at its west end for a burst of the drip to end, then cross.
  const lineW = anchor('a_line_west');
  const lineE = anchor('a_line_east');
  const lz = lineW[2];
  await goto(lineW[0], lz, { tol: 0.02 });
  const seenStrikes = D.events().length;
  await until('the end of a drip burst', () => D.events().slice(seenStrikes).some((e) => e.type === 'hazard:strike' && e.data && e.data.last), 6);
  note('the drip burst ended: across the conduit');
  let onLine = false;
  const hitsBefore = D.events().filter((e) => e.type === 'hazard:strike' && e.data && e.data.hit).length;
  await shot('conn_up_line');
  await goto(lineE[0], lz, {
    tol: 0.04,
    timeout: 8,
    keep: true,
    done: () => {
      if (player().mode === 'balance') onLine = true;
      return false;
    },
  });
  stop();
  await S.waitSim(0.1);
  const hits = D.events().filter((e) => e.type === 'hazard:strike' && e.data && e.data.hit).length - hitsBefore;
  note(`across the conduit (balance mode seen ${onLine}, drip hits ${hits}) at ${JSON.stringify(r3(pos()))}`);
  if (!onLine) return fail('the rat never balanced on the conduit');
  if (pos()[1] < 0.5) return fail(`the rat fell off the conduit: ${JSON.stringify(r3(pos()))}`);
  // The stack: from its foot, face it and climb (forward is up); the top mantles onto the shelf.
  const stack = anchor('a_stack');
  await goto(stack[0], stack[2], { tol: 0.03 });
  await turnTo(0);
  move(0, 1);
  await until('climbing the stack', () => player().mode === 'climb', 3);
  await until('half way up', () => pos()[1] > 1.1, 4);
  await shot('conn_up_climb');
  await until('on the shelf', () => player().mode === 'ground' && player().grounded && pos()[1] > 1.7, 6);
  stop();
  note(`up the stack onto the shelf at ${JSON.stringify(r3(pos()))}`);
  // The drain's light: the kitchen should be built by now (it loaded in the background).
  const before = D.region('connector');
  note(`kitchen ready ${before.active && before.active.ready} (after ${before.last && before.last.readyAfter} s), resident ${before.resident}`);
  if (!before.active || !before.active.ready) return fail('the kitchen was not ready when the rat reached the shelf');
  walk.stop = true;
  const slow = walk.frames.filter((ms) => ms > 50);
  note(`first trip walk frames: ${walk.frames.length}, worst ${Math.max(...walk.frames)} ms, over 50 ms: ${slow.length} (${slow.join(' ')})`);
  const exitA = anchor('to_kitchen');
  // West along the shelf into the drain's light: the shot from behind the rat, half way, the light ahead.
  await goto(exitA[0] + 0.28, exitA[2], { tol: 0.04, keep: true });
  await shot('conn_up_exit');
  rec.on = true;
  await goto(exitA[0], exitA[2], { tol: 0.06, keep: true, done: () => region() !== ID });
  stop();
  const upDone = await arrive(up, 'ramen_kitchen');
  await S.waitSim(1.0);
  rec.on = false;
  const upFrames = rec.frames.splice(0);
  await shot('conn_up_arrive');
  const upRec = upDone.last;
  note(`UP first trip: ${upRec.seconds} s (mode ${upRec.mode}), kitchen ready after ${upRec.readyAfter} s, swap ${upRec.swapMs} ms, drip hits ${upRec.hits}`);
  const upWorst = Math.max(...upFrames.map((f) => f.ms));
  note(`hand over frames: ${upFrames.length}, worst ${upWorst} ms (${upFrames.map((f) => f.ms).join(' ')}); swap stages ${JSON.stringify(D.region('loadProfile'))}`);
  if (!upRec || upRec.mode !== 'full') return fail(`the first trip was not a full one: ${JSON.stringify(upRec)}`);
  if (upRec.seconds < 10 || upRec.seconds > 20) return fail(`first trip ${upRec.seconds} s (want 10 to 20)`);
  if (upWorst > 100) return fail(`a frame of ${upWorst} ms during the hand over (limit 100)`);
  const drain = anchor('floor_drain');
  if (Math.hypot(pos()[0] - drain[0], pos()[2] - drain[2]) > 0.2) return fail(`not at the floor drain: ${JSON.stringify(r3(pos()))}`);

  // ---- Back down, a repeat trip (short): from the drain into the pipe past the squeeze, out to the den.
  const down = await enter('floor_drain');
  await S.waitSim(0.35);
  await shot('conn_down_enter');
  rec.on = true;
  const exitD = anchor('to_den');
  await goto(exitD[0], exitD[2], { tol: 0.05, keep: true, done: () => region() !== ID });
  stop();
  const downDone = await arrive(down, 'den');
  await S.waitSim(1.0);
  rec.on = false;
  const downFrames = rec.frames.splice(0);
  await shot('conn_down_arrive');
  const downRec = downDone.last;
  const downWorst = Math.max(...downFrames.map((f) => f.ms));
  note(`DOWN repeat trip: ${downRec.seconds} s (mode ${downRec.mode}), den ready after ${downRec.readyAfter} s, swap ${downRec.swapMs} ms; worst frame ${downWorst} ms; swap stages ${JSON.stringify(D.region('loadProfile'))}`);
  if (downRec.mode !== 'short') return fail(`the repeat trip was not short: ${JSON.stringify(downRec)}`);
  if (!(downRec.seconds < upRec.seconds)) return fail(`repeat trip ${downRec.seconds} s is not shorter than the first ${upRec.seconds} s`);
  if (downWorst > 100) return fail(`a frame of ${downWorst} ms during the hand over to the den (limit 100)`);
  const den = anchor('a_pipe_out');
  if (Math.hypot(pos()[0] - den[0], pos()[2] - den[2]) > 0.2) return fail(`not out of the den pipe: ${JSON.stringify(r3(pos()))}`);
  if (Math.abs(wrap(player().yaw - 0)) > 0.3) return fail(`out of the pipe the rat should face the room (yaw ${player().yaw.toFixed(2)})`);

  // ---- Up again (short): the foot of the stack, climb, the grate.
  await S.waitSim(0.3);
  // Off the link and back onto it: the trip starts from the den pipe mouth as before.
  const again = await enter('kitchen_pipe');
  await S.waitSim(0.3);
  await shot('conn_again_enter');
  await turnTo(0);
  move(0, 1);
  await until('climbing the stack', () => player().mode === 'climb', 3);
  await until('on the shelf', () => player().mode === 'ground' && player().grounded && pos()[1] > 1.7, 6);
  await goto(exitA[0], exitA[2], { tol: 0.06, keep: true, done: () => region() !== ID });
  stop();
  const againDone = await arrive(again, 'ramen_kitchen');
  const againRec = againDone.last;
  note(`UP repeat trip: ${againRec.seconds} s (mode ${againRec.mode}), kitchen ready after ${againRec.readyAfter} s, swap ${againRec.swapMs} ms`);
  if (againRec.mode !== 'short' || !(againRec.seconds < upRec.seconds)) return fail(`the repeat trip up was not shorter: ${JSON.stringify(againRec)}`);
  if (loadingSeen) return fail(`the loading screen showed during a connector trip: ${JSON.stringify(loadingSeen)}`);
  note('no loading screen on any trip');

  // ---- The drip does what it shows (setup: the rat staged on the conduit under the joint): a drop knocks it off the line.
  await D.loadRegion('conn_den_kitchen', { time: 'night', weather: 'rain' });
  await until('the connector', () => region() === ID && player() && player().grounded, 10);
  const lay = D.region('connectorLayout');
  D.region('cameraPlace', { feet: [lay.drip.x, lay.line.y + lay.line.r, lay.line.z], yaw: Math.PI / 2, pitch: 0.45 });
  await S.waitSim(0.1);
  if (player().mode !== 'balance') return fail(`staged on the conduit but not balancing: ${player().mode}`);
  const hitFrom = D.events().length;
  await until('a drop to hit the rat', () => D.events().slice(hitFrom).some((e) => e.type === 'hazard:strike' && e.data && e.data.hit), 6);
  await until('off the line', () => player().mode !== 'balance', 2);
  await S.waitSim(0.12);
  await shot('conn_drip_hit');
  await until('down in the trough', () => player().grounded && pos()[1] < 0.2, 3);
  note(`a drop hit the rat on the conduit: it hopped off into the trough at ${JSON.stringify(r3(pos()))}`);
  rec.done = true;
  return {
    ok: true,
    log,
    summary: { walkWorstFrameMs: Math.max(...walk.frames), firstTripSec: upRec.seconds, repeatDownSec: downRec.seconds, repeatUpSec: againRec.seconds, kitchenReadyAfterSec: upRec.readyAfter, swapMs: upRec.swapMs, worstHandoverFrameMs: Math.max(upWorst, downWorst), dripHits: upRec.hits },
  };
} catch (e) {
  rec.done = true;
  for (const a of ['move', 'jump', 'look']) D.input(a, a === 'move' || a === 'look' ? [0, 0] : false);
  return fail(String(e && e.message ? e.message : e));
}
