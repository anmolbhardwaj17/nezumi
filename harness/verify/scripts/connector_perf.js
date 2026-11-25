// P7-418: perf of the four connectors (src/world/connectors/defs.ts), one scenario per connector and preset
// (conn_<id>_<preset>_dpr2 in scenarios.json, Medium and High at DPR 2 like the region perf rows). Page side (async
// function body), lockstep. The scenario sets window.__connPerf = {id, from, via, to, exit, variant, budget, route}.
//   1. A first trip walked with real input (the call the mission's link trigger makes, style walk, mode full): from the
//      region `from` through the link `via` into the connector, down it by the stick to the exit `exit`, the hand over to
//      `to`. Every wall frame from the rat standing in the connector to 2 s after the arrival is recorded and split by phase:
//      `walk` (in the connector, the next region building in the background), `handover` (the hand over mark to 0.3 s after
//      the swap, mostly under the held frame) and `after` (the first 2 s in the next region). Each phase reports frames, p50,
//      p95, worst, and how many were over 33 ms and over 50 ms. These numbers are REPORTED, never judged: they swing with the
//      machine's load (P7-361: phone Low 4x had 50 to 83 ms frames on the den to kitchen walk; P7-442 covers that).
//   2. The connector loaded on its own at the scenario's variant, the camera at the rat's spawn view (the same view as the
//      lookproof perf rows of P7-193), 1.5 s of settle. The draw calls and triangles of one frame (drawStats, every pass)
//      must be under `budget` (the preset's budget). Then verify's perf window measures that view (frame time with the same
//      load rule as every region perf row, GPU memory against budgetMB, High's draw and triangle budget).
// FAILS on a missing link, a trip that does not go through the connector, a wrong arrival, a stuck walk, or a view over the
// draw call or triangle budget. Route `stack` (the den to kitchen pipe) walks the climbing route of connector_kitchen_pipe:
// the pipe, the squeeze under the slab, the footing, the conduit after a drip burst, the stack, the shelf to the grate.
// Route `layout` follows the connector's centre line (connectorLayout.route); `straight` steers at the exit (a pipe's walls
// slide the rat round its bends).
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__connPerf;
const log = [];
const summary = {};
const fail = (reason) => {
  D.input('move', [0, 0]);
  rec.stop = true;
  return { ok: false, reason, log, summary };
};
const region = () => D.state().region;
const player = () => D.state().player;
const pos = () => player().pos;
const now = () => S.clock().t;
const anchor = (name) => D.region('anchorPos', { name });
const r3 = (v) => v.map((n) => +n.toFixed(3));
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * r[0] + (dz / len) * r[1], (dx / len) * f[0] + (dz / len) * f[1]]);
};
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `region ${region()}, pos ${player() ? JSON.stringify(r3(pos())) : '-'}, mode ${player() ? player().mode : '-'}` });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    if (region() !== C.id) return;
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    if (Math.hypot(dx, dz) <= tol) break;
    if (o.done && o.done()) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x.toFixed(2)}, ${z.toFixed(2)}) timed out at ${JSON.stringify(r3(p))} mode ${player().mode}`);
    move(dx, dz);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    await S.waitSim(o.settle ?? 0.15);
  }
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let lookSign = 0;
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

// Every wall frame (rAF timestamps) while `rec.on`, with the wall time it ended at.
const rec = { on: false, stop: false, last: 0, frames: [] };
const tick = (t) => {
  if (rec.stop) return;
  if (rec.on && rec.last) rec.frames.push([t, +(t - rec.last).toFixed(1)]);
  rec.last = t;
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
const stats = (list) => {
  const ms = list.map((f) => f[1]).sort((a, b) => a - b);
  const q = (p) => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(p * ms.length))] : null);
  return { frames: ms.length, p50: q(0.5), p95: q(0.95), worst: ms.length ? ms[ms.length - 1] : null, over33: ms.filter((v) => v > 33).length, over50: ms.filter((v) => v > 50).length, slowest: [...ms].reverse().slice(0, 5) };
};

/** The den to kitchen pipe (route `stack`), as connector_kitchen_pipe walks it up. */
const walkStack = async () => {
  await goto(0, 1.55, { keep: true, tol: 0.08 });
  await goto(0.06, 1.95, { keep: true, tol: 0.06 });
  await goto(0.2, 2.3, { keep: true, tol: 0.06 });
  const slabW = anchor('a_slab_west');
  const slabE = anchor('a_slab_east');
  await goto(slabW[0] - 0.2, slabW[2], { keep: true, tol: 0.05 });
  let squeezed = false;
  await goto(slabE[0], slabE[2], { tol: 0.06, timeout: 14, done: () => (player().mode === 'squeeze' ? ((squeezed = true), false) : false) });
  log.push(`through the slab (squeeze seen ${squeezed}) at ${JSON.stringify(r3(pos()))}`);
  const foot = anchor('a_footing');
  await goto(foot[0], foot[2], { tol: 0.03 });
  move(1, 0);
  await S.frames(2);
  await S.simPress('jump', 0.3);
  await until('hanging or up on the footing', () => ['hang', 'mantle'].includes(player().mode) || (player().grounded && pos()[1] > 0.5), 3);
  await until('standing on the footing', () => player().mode === 'ground' && player().grounded && pos()[1] > 0.5, 4);
  stop();
  const lineW = anchor('a_line_west');
  const lineE = anchor('a_line_east');
  await goto(lineW[0], lineW[2], { tol: 0.02 });
  const seenStrikes = D.events().length;
  await until('the end of a drip burst', () => D.events().slice(seenStrikes).some((e) => e.type === 'hazard:strike' && e.data && e.data.last), 6);
  await goto(lineE[0], lineW[2], { tol: 0.04, timeout: 8, keep: true });
  stop();
  await S.waitSim(0.1);
  if (pos()[1] < 0.5) throw new Error(`the rat fell off the conduit: ${JSON.stringify(r3(pos()))}`);
  const stack = anchor('a_stack');
  await goto(stack[0], stack[2], { tol: 0.03 });
  await turnTo(0);
  move(0, 1);
  await until('climbing the stack', () => player().mode === 'climb', 3);
  await until('on the shelf', () => player().mode === 'ground' && player().grounded && pos()[1] > 1.7, 10);
  stop();
  log.push(`on the shelf at ${now().toFixed(2)} s`);
  const exitA = anchor(C.exit);
  await goto(exitA[0], exitA[2], { tol: 0.06, keep: true, timeout: 30 });
};
/** Along the connector's centre line (route `layout`, connectorLayout.route as [x, z] points) to the exit. */
const walkLayout = async () => {
  const route = D.region('connectorLayout').route;
  const goal = anchor(C.exit);
  const toEnd = Math.hypot(route[route.length - 1][0] - goal[0], route[route.length - 1][1] - goal[2]) < Math.hypot(route[0][0] - goal[0], route[0][1] - goal[2]);
  const t0 = now();
  while (region() === C.id) {
    const p = pos();
    let best = 0;
    let bd = Infinity;
    route.forEach((q, k) => {
      const d = Math.hypot(q[0] - p[0], q[1] - p[2]);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    const near = Math.hypot(goal[0] - p[0], goal[2] - p[2]) < 0.5;
    const t = near ? [goal[0], goal[2]] : route[Math.max(0, Math.min(route.length - 1, best + (toEnd ? 2 : -2)))];
    move(t[0] - p[0], t[1] - p[2]);
    if (now() - t0 > 45) throw new Error(`the walk did not reach ${C.exit} in 45 s (${JSON.stringify(r3(p))})`);
    await S.frames(1);
  }
};
/** Straight at the exit (route `straight`): the pipe's walls slide the rat round its bends. */
const walkStraight = async () => {
  const goal = anchor(C.exit);
  const t0 = now();
  while (region() === C.id) {
    const p = pos();
    move(goal[0] - p[0], goal[2] - p[2]);
    if (now() - t0 > 45) throw new Error(`the walk did not reach ${C.exit} in 45 s (${JSON.stringify(r3(p))})`);
    await S.frames(1);
  }
};

try {
  if (!C || !C.id) return fail('window.__connPerf is not set');
  S.progress('start');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  await D.loadRegion(C.from, C.variant);
  await until(`${C.from} loaded`, () => region() === C.from && player() && player().grounded, 30);
  await S.waitSim(1.0);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  if (!links.includes(`${C.via}>${C.to}`)) return fail(`${C.from} has no ${C.via} link to ${C.to}: ${links}`);
  D.region('connectorSeen', { id: C.id, seen: false });
  S.progress(`${C.from} ready`);

  // 1. The first trip, walked.
  const seen = new Set();
  const watchRegion = setInterval(() => seen.add(region()), 5);
  const trip = D.region('travel', { via: C.via, style: 'walk', mode: 'full' });
  await until('the rat in the connector', () => region() === C.id && player() && player().grounded, 30);
  await S.waitSim(0.3);
  const loadAt = window.__hostLoad ? await window.__hostLoad().catch(() => null) : null;
  rec.on = true;
  const t0 = now();
  S.progress('walking');
  if (C.route === 'stack') await walkStack();
  else if (C.route === 'layout') await walkLayout();
  else await walkStraight();
  stop();
  const walkSec = +(now() - t0).toFixed(2);
  await until(`arrival in ${C.to}`, () => region() === C.to && player() && player().grounded, 15);
  const t1 = await trip;
  clearInterval(watchRegion);
  const arrivedAt = performance.now();
  await until('2 s of wall time in the next region', () => performance.now() - arrivedAt > 2000, 30);
  rec.on = false;
  S.progress('arrived');
  const conn = D.region('connector');
  const last = conn.last || {};
  if (!t1 || t1.to !== C.to || !t1.connector || t1.connector.id !== C.id || t1.connector.result !== 'arrived') return fail(`the trip did not go through ${C.id} to ${C.to}: ${JSON.stringify(t1 && { to: t1.to, connector: t1.connector })}`);
  if (!seen.has(C.id)) return fail(`the connector was never current: ${[...seen]}`);
  // Split the frames by the trip's own marks (wall ms after marksAt): the hand over mark, the swap.
  const mark = (name) => {
    const m = (conn.marks || []).filter(([k]) => k === name).pop();
    return m ? conn.marksAt + m[1] : null;
  };
  const hand = mark('hand over') ?? arrivedAt;
  const swapped = Math.max(mark('swapped') ?? arrivedAt, hand) + 300;
  const walkF = rec.frames.filter(([t]) => t <= hand);
  const handF = rec.frames.filter(([t]) => t > hand && t <= swapped);
  const afterF = rec.frames.filter(([t]) => t > swapped);
  const loadEnd = window.__hostLoad ? await window.__hostLoad().catch(() => null) : null;
  summary.trip = { walkSec, seconds: last.seconds ?? null, readyAfter: last.readyAfter ?? null, swapMs: last.swapMs ?? null, entrySwapMs: last.entrySwapMs ?? null, mode: last.mode ?? null };
  summary.frames = { walk: stats(walkF), handover: stats(handF), after: stats(afterF) };
  summary.load = { atWalk: loadAt?.avg1 ?? null, atArrival: loadEnd?.avg1 ?? null, cores: loadAt?.cores ?? null };
  log.push(`trip ${JSON.stringify(summary.trip)}`);
  for (const [k, v] of Object.entries(summary.frames)) log.push(`${k} frames ${JSON.stringify(v)}`);
  log.push(`host load ${JSON.stringify(summary.load)} (over 4 is noisy: the walk frames are not judged)`);

  // 2. The connector on its own: the spawn view of the lookproof perf rows.
  await D.loadRegion(C.id, C.variant);
  await until(`${C.id} loaded alone`, () => region() === C.id && player() && player().grounded, 30);
  const p = player();
  if (!D.region('cameraPlace', { feet: [p.pos[0], p.pos[1], p.pos[2]], yaw: p.yaw, pitch: 0.12 })) return fail('cameraPlace failed');
  await S.waitSim(1.5);
  const ds = await D.region('drawStats');
  const calls = Object.values(ds.passes || {}).reduce((a, x) => a + x.calls, 0);
  const tris = Object.values(ds.passes || {}).reduce((a, x) => a + x.triangles, 0);
  summary.view = { calls, triangles: tris, passes: ds.passes, budget: C.budget };
  log.push(`view ${calls} draw calls, ${Math.round(tris / 1000)}k triangles (budget ${C.budget.calls}, ${Math.round(C.budget.triangles / 1000)}k), passes ${JSON.stringify(ds.passes)}`);
  if (calls >= C.budget.calls || tris >= C.budget.triangles) return fail(`the ${C.id} view is over the budget: ${calls} draw calls (limit ${C.budget.calls}), ${Math.round(tris / 1000)}k triangles (limit ${Math.round(C.budget.triangles / 1000)}k)`);
  rec.stop = true;
  return { ok: true, reason: '', log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
