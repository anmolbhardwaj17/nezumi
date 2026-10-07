// Stealth lab, lure (P2-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, sprint, look, squeak); the script reads state, events and region('aiState').
// No respawn, no camera placement, no teleports, no AI edits.
//   A  squeak behind crate A: the cook walks to within 1 m of the squeak point within 8 s, looks around, returns to patrol
//   B  push the can into the crate at a sprint (knock noise): he walks to the can, then returns to patrol
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(`${(performance.now() / 1000).toFixed(1)}s ${s}`);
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
let lookSign = 0;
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
const until = async (what, fn, timeoutMs = 20000, every = 25) => {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(every);
  }
  const g = guard();
  throw new Error(`timeout waiting for ${what} (rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)}` : 'none'})`);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = performance.now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (performance.now() - t0 > (o.timeout ?? 25000)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    move(x - p[0], z - p[2]);
    await sleep(20);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await sleep(o.settle ?? 100);
};
const shot = async (name) => {
  if (typeof window.__shot !== 'function') return;
  D.timeScale(0.25);
  await sleep(150);
  await window.__shot(name);
  D.timeScale(SCALE);
};
// Turn the camera toward the cook (the follow camera then shows him in the frame).
const lookAtCook = async () => {
  stop();
  const g = guard();
  const p = pos();
  await turnTo(Math.atan2(g.pos[0] - p[0], g.pos[2] - p[2]));
};


const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const press = async (action, ms = 80) => {
  D.input(action, false);
  await sleep(40);
  D.input(action, true);
  await sleep(ms);
  D.input(action, false);
  await sleep(40);
};
const anchor = (name) => D.region('anchorPos', { name });

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 8000);
  if (D.state().region !== 'stealth_lab') return fail('region is not stealth_lab');
  if (!guard()) return fail('the lab has no guard named cook');
  note(`start at ${pos().map((n) => +n.toFixed(2))}, cook ${guard().state}`);

  // ---- A. Squeak behind crate A.
  const spot = anchor('squeak_spot');
  await goto(spot[0], spot[2], { sneak: true, tol: 0.1 });
  await until('the cook calm and patrolling', () => guard().state === 'patrol' && guard().meter < 0.02, 30000);
  const eA = mark();
  const g0 = guard();
  note(`squeak at ${spot.map((n) => +n.toFixed(2))}; cook ${g0.state} at ${JSON.stringify(g0.pos)} (${dist2(g0.pos, spot).toFixed(2)} m away)`);
  const t0 = g0.age;
  await press('squeak');
  const sq = since(eA).find((e) => e.type === 'noise:emit' && e.data.kind === 'squeak');
  if (!sq) return fail('no squeak noise event');
  await until('the cook to investigate', () => guard().state === 'investigate', 6000);
  note(`investigating after ${(guard().age - t0).toFixed(2)} s, goal ${JSON.stringify(guard().goal?.map((n) => +n.toFixed(2)))}`);
  if (dist2(guard().goal, spot) > 0.9) return fail(`the investigation goal ${JSON.stringify(guard().goal)} is not the squeak point ${JSON.stringify(spot)}`);
  await sleep(600);
  await lookAtCook();
  await shot('stealth_lab_lure_heading');
  await until('the cook within 1 m of the squeak point', () => dist2(guard().pos, spot) < 1.0, 15000);
  const took = guard().age - t0;
  note(`cook within 1 m after ${took.toFixed(2)} s at ${JSON.stringify(guard().pos)}`);
  if (took > 8) return fail(`the cook needed ${took.toFixed(2)} s to reach the squeak point (limit 8)`);
  await shot('stealth_lab_lure_arrived');
  await until('the cook back on patrol', () => guard().state === 'patrol', 40000);
  const seqA = aiEvents(eA);
  note(`ai:state after the squeak: ${seqA.join(' | ')}`);
  if (!seqA[0] || !seqA[0].includes('>investigate:heard')) return fail(`the first reaction should be investigate (heard): ${seqA}`);
  if (!seqA.some((s) => s.startsWith('investigate>return:searched')) || !seqA.some((s) => s.startsWith('return>patrol'))) return fail(`the cook did not search then return: ${seqA}`);

  // ---- B. The can: it sits on a 6 cm book. Jump onto the book and push the can off its north edge while the cook is at his
  // south post (the fall onto the steel tray is a knock the cook hears from there).
  const can = anchor('can_spot');
  const appr = anchor('can_approach');
  const canNow = () => D.region('playerInfo').props[0].pos;
  let knock = null;
  let eB = mark();
  let tB = 0;
  for (let attempt = 1; attempt <= 3 && !knock; attempt++) {
    await goto(appr[0], appr[2], { sneak: true, tol: 0.03, settle: 250 });
    if (attempt === 1) await until('the cook at his south post, calm', () => guard().state === 'patrol' && guard().pos[2] < -0.5 && guard().meter < 0.02, 40000);
    eB = mark();
    const gB = guard();
    tB = gB.age;
    note(`jump ${attempt}: cook ${gB.state} at ${JSON.stringify(gB.pos)}, ${dist2(gB.pos, can).toFixed(2)} m from the can, can at ${canNow().map((n) => n.toFixed(2))}`);
    // Walk at the book, jump on its edge, keep walking north on top of it.
    move(0, 1);
    await until('the rat at the book', () => pos()[2] > -2.46, 3000);
    D.input('jump', true);
    await sleep(80);
    D.input('jump', false);
    const pt0 = performance.now();
    const trace = [];
    // Stop pushing as soon as the can is over the edge, so it falls free instead of being shoved along the floor.
    while (performance.now() - pt0 < 3000 && !since(eB).some((e) => e.type === 'noise:emit' && e.data.kind === 'knock' && e.data.source === 'can')) {
      if (canNow()[2] > -2.045) stop();
      else move(0, 1);
      if (trace.length < 60) trace.push(`${pos()[2].toFixed(2)}/${pos()[1].toFixed(3)}/${player().mode}/can ${canNow().map((n) => n.toFixed(2)).join(',')}`);
      await sleep(20);
    }
    stop();
    if (!since(eB).some((e) => e.type === 'noise:emit' && e.data.kind === 'knock')) note(trace.slice(0, 30).join(' | '));
    knock = since(eB).find((e) => e.type === 'noise:emit' && e.data.kind === 'knock' && e.data.source === 'can') ?? null;
    if (!knock) {
      note(`attempt ${attempt} failed: rat at ${pos().map((n) => n.toFixed(2))}, can at ${canNow().map((n) => n.toFixed(2))}`);
      D.input('move', [0, 0]);
      await sleep(800);
    }
  }
  if (!knock) return fail(`the can made no knock noise in three tries (rat at ${pos().map((n) => +n.toFixed(2))}, can at ${canNow().map((n) => +n.toFixed(2))})`);
  note(`knock radius ${knock.data.radius.toFixed(2)} at ${knock.data.pos.map((n) => +n.toFixed(2))}`);
  await until('the cook to investigate the can', () => guard().state === 'investigate', 8000);
  const goal = guard().goal;
  note(`investigating after ${(guard().age - tB).toFixed(2)} s, goal ${JSON.stringify(goal?.map((n) => +n.toFixed(2)))}`);
  if (!goal || dist2([goal[0], 0, goal[2]], knock.data.pos) > 1.0) return fail(`the investigation goal ${JSON.stringify(goal)} is not the knocked can at ${JSON.stringify(knock.data.pos)}`);
  await until('the cook within 1 m of the can', () => dist2(guard().pos, knock.data.pos) < 1.0, 15000);
  note(`cook at the can: ${JSON.stringify(guard().pos)}`);
  await lookAtCook();
  await shot('stealth_lab_can_arrived');
  await until('the cook back on patrol', () => guard().state === 'patrol', 40000);
  const seqB = aiEvents(eB);
  note(`ai:state after the can: ${seqB.join(' | ')}`);
  if (!seqB.some((s) => s.includes('>investigate')) || !seqB.some((s) => s.startsWith('return>patrol'))) return fail(`can sequence wrong: ${seqB}`);
  return { ok: true, log, squeak: seqA, can: seqB };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
