// P2-029 escort in the den: Kobu follows Haru home. Page-side: the body of an async function.
// Rules (VERIFY.md autopilot): Haru is driven ONLY through window.__nezumi.debug.input; the script stages the start (Haru on
// a_bridge_east, Kobu spawned 0.4 m east of him with region('escort', {op: 'spawn'})) and then only reads state and events.
// The route is the den as P2-066 left it (regions.json den notes), the M01 route walked backwards, every move Kobu can do:
//   1 the wet pipe over the 2.2 m drain (a balance line; the old "pipe hop"), 2 the matchbox drawer slot (squeeze),
//   3 up the chopstick ladder (the climb, never the double jump and grab) onto the 70 cm dais and a walk off its front
//   (a plain drop, a landing roll), 4 home to spawn_nest. Kobu replays every segment from Haru's trail and ends within 1 m
//   of spawn_nest. Shots: escort_follow (Kobu behind Haru on the pipe), escort_squeeze (Kobu crawling out of the slot),
//   escort_climb (Kobu frozen on the ladder while Haru sneaks at the top, a fixed camera placed last).
// Timing (P2-122): lockstep, the script steers once per render frame, waits are game conditions with sim second timeouts.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const kobu = () => D.region('escort');
const fail = (reason) => ({ ok: false, reason, log, kobu: kobu() });
const now = () => S.clock().t;
const r2 = (p) => p.map((n) => +n.toFixed(2));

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
const why = () => {
  const k = kobu();
  return `haru ${JSON.stringify(r2(pos()))} ${player().mode}, kobu ${k ? `${k.state} ${k.verb} at ${JSON.stringify(k.pos)} gap ${k.gap}` : 'none'}`;
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: why });
// Kobu checks every frame: never in the drain, never blocked (every move on this route is one he can make).
let lowest = 9;
let blocked = null;
const watchKobu = () => {
  const k = kobu();
  if (!k) return;
  if (k.pos[0] > 0.5 && k.pos[0] < 2.6) lowest = Math.min(lowest, k.pos[1]);
  if (k.state === 'blocked' && !blocked) blocked = `${k.verb} at ${JSON.stringify(k.pos)} segments ${JSON.stringify(k.segments)}`;
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    move(dx, dz);
    watchKobu();
    await S.frames(1);
  }
  stop();
  if (!o.keepSneak) D.input('sneak', false);
  await S.waitSim(o.settle ?? 0.2);
};
/** Lets Kobu catch up: until he stands (rate 0) or `simSec` passes. */
const waitKobu = async (what, fn, simSec = 20) => {
  const t0 = now();
  for (;;) {
    watchKobu();
    const k = kobu();
    if (fn(k)) return k;
    if (now() - t0 > simSec) throw new Error(`waiting for Kobu: ${what} (${why()})`);
    await S.frames(1);
  }
};
/**
 * Walks Haru toward (x, z) at a part stick (`stick`, never a sneak: a sneak freezes Kobu) while the camera turns to `look`
 * (world yaw), until `done(kobu)` with the camera turned. Steers once per frame; `simSec` timeout.
 */
const walkLooking = async (x, z, stick, look, done, simSec = 12) => {
  const t1 = now();
  for (;;) {
    if (now() - t1 > simSec) throw new Error(`walkLooking timed out (${why()})`);
    const p = pos();
    const k = kobu();
    watchKobu();
    const diff = wrap(look - camYaw());
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    const yaw = camYaw();
    const wx = x - p[0];
    const wz = z - p[2];
    const l = Math.hypot(wx, wz);
    const fwd = [Math.sin(yaw), Math.cos(yaw)];
    const right = [-Math.cos(yaw), Math.sin(yaw)];
    const m = l > 0.04 ? stick : 0;
    D.input('move', l > 1e-6 ? [(m * (wx * right[0] + wz * right[1])) / l, (m * (wx * fwd[0] + wz * fwd[1])) / l] : [0, 0]);
    if (Math.abs(diff) < 0.12 && done(k)) break;
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  stop();
};
const shot = S.shot;
const LADDER_X = -2.01;
const anchor = (name) => D.region('anchorPos', { name });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'den') return fail('region is not den');
  // ---- Staging: Haru on the east bank facing the pipe (west), Kobu 0.4 m east of him.
  D.respawn('a_bridge_east');
  await until('Haru on the east bank', () => player().grounded && player().mode === 'ground' && flat(pos(), anchor('a_bridge_east')) < 0.1, 8);
  await S.waitSim(0.3);
  const be = anchor('a_bridge_east');
  const bw = anchor('a_bridge_west');
  const k0 = D.region('escort', { op: 'spawn', at: [be[0] + 0.4, be[1], be[2]], yaw: -Math.PI / 2 });
  if (!k0) return fail('no escort spawned');
  note(`Kobu spawned at ${JSON.stringify(k0.pos)}, Haru at ${JSON.stringify(r2(pos()))}`);
  await turnTo(-Math.PI / 2); // the camera behind Haru, looking west along the pipe

  // ---- 1. The wet pipe (balance line) over the drain, Kobu behind.
  await goto(be[0] - 0.05, be[2], { tol: 0.04 });
  let shotFollow = false;
  const t0 = now();
  while (now() - t0 < 20 && pos()[0] > bw[0] + 0.02) {
    const p = pos();
    move(-1, (be[2] - p[2]) * 2);
    watchKobu();
    await S.frames(1);
  }
  stop();
  if (pos()[0] > bw[0] + 0.1) return fail(`Haru did not cross the pipe (${why()})`);
  // Kobu follows him over the pipe; once he is on it, look back east along it at him (the follow shot).
  await waitKobu('on the pipe', (k) => k.verb === 'balance' && k.pos[0] < 2.2);
  await turnTo(Math.PI * 0.72); // from the south west bank, looking north east along the pipe at him
  await waitKobu('stopped behind Haru', (k) => k.rate === 0, 12);
  {
    const k = kobu();
    note(`on the west bank: Kobu ${k.state} ${k.verb} gap ${k.gap} at ${JSON.stringify(k.pos)}`);
    await shot('escort_follow');
    shotFollow = true;
  }
  if (lowest < -0.02) return fail(`Kobu dropped into the drain (lowest y ${lowest.toFixed(3)})`);

  // ---- 2. The matchbox drawer slot, east to west.
  const ce = anchor('a_chest_east');
  const cw = anchor('a_chest_west');
  await goto(ce[0] + 0.25, ce[2], { tol: 0.04, timeout: 30 });
  await turnTo(-Math.PI / 2);
  move(-1, 0);
  await until('squeeze start', () => player().mode === 'squeeze', 10);
  await until('out the west side', () => player().mode === 'ground' && pos()[0] < cw[0] + 0.02, 16);
  // Walk on slowly (a part stick, not a sneak: a sneak freezes him) while the camera turns back east to the chest's west
  // face: the shot is Kobu crawling out of the slot behind Haru.
  let shotSqueeze = false;
  await walkLooking(cw[0] - 0.55, cw[2] - 0.3, 0.2, Math.PI / 2 + 0.35, (k) => k.verb === 'squeeze' && k.pos[0] < cw[0] + 0.07);
  {
    const k = kobu();
    note(`Kobu in the slot: ${k.verb} crawl ${k.drawn.crawl} at ${JSON.stringify(k.pos)} gap ${k.gap}, Haru at ${JSON.stringify(r2(pos()))}`);
    await shot('escort_squeeze');
    shotSqueeze = true;
  }
  await waitKobu('through the chest', (k) => k.verb === 'walk' && k.pos[0] < cw[0] + 0.05, 16);
  if (!shotSqueeze) return fail('no frame of Kobu crawling out of the slot to shoot');

  // ---- 3. Up the chopstick ladder (the climb), walk off the dais' front.
  const ladder = anchor('a_ladder');
  await goto(ladder[0], ladder[2] + 0.1, { tol: 0.05, timeout: 30 });
  await turnTo(Math.PI);
  move(0, -1);
  await until('climb start', () => player().mode === 'climb', 8);
  await until('on the dais', () => player().mode === 'ground' && pos()[1] > 0.68, 16);
  stop();
  // Haru stands just past the top edge looking south down the ladder: Kobu climbs up to 0.3 m (trail) short of him and
  // holds on the ladder (the climb shot), then Haru walks back across the dais and Kobu climbs all the way up.
  await turnTo(0);
  await waitKobu('on the ladder', (k) => k.verb === 'climb' && k.pos[1] > 0.25 && k.rate === 0, 20);
  // Sneak a step west along the edge: Kobu freezes on the ladder (a sneak freezes him mid climb too), and from beside the
  // ladder top the camera sees him on its face.
  await goto(LADDER_X - 0.24, pos()[2] + 0.06, { tol: 0.03, timeout: 8, sneak: true, keepSneak: true });
  {
    const k = kobu();
    if (k.state !== 'freeze' || k.verb !== 'climb') return fail(`Kobu should hold still on the ladder while Haru sneaks: ${k.state} ${k.verb}`);
    note(`Kobu frozen on the ladder at ${JSON.stringify(k.pos)}`);
  }
  D.input('sneak', false);
  note(`Kobu climbing at ${JSON.stringify(kobu().pos)}, surface ${kobu().drawn.surface}`);
  await goto(pos()[0], -1.8, { tol: 0.05, timeout: 8 });
  await waitKobu('up on the dais', (k) => k.verb === 'walk' && k.pos[1] > 0.66, 20);
  note(`Kobu on the dais: ${JSON.stringify(kobu().verbs.slice(-4))}`);
  // Off the front (south) edge: a 70 cm drop.
  await turnTo(0);
  move(0, 1);
  await until('back on the floor', () => player().mode === 'ground' && pos()[1] < 0.03 && pos()[2] > -1.2, 12);
  stop();
  await waitKobu('down from the dais', (k) => k.verb === 'walk' && k.pos[1] < 0.03, 20);

  // ---- 4. Home to the nest.
  const nest = anchor('spawn_nest');
  await goto(nest[0], nest[2], { tol: 0.1, timeout: 30 });
  const k = await waitKobu('standing at home', (kk) => kk.rate === 0 && kk.state === 'wait', 20);
  const dNest = flat(k.pos, nest);
  note(`home: Kobu ${dNest.toFixed(2)} m from spawn_nest, gap ${k.gap}, verbs ${k.verbs.join('>')}`);
  if (blocked) return fail(`Kobu was blocked on the route: ${blocked}`);
  if (dNest > 1) return fail(`Kobu ended ${dNest.toFixed(2)} m from spawn_nest`);
  const v = k.verbs.join('>');
  for (const want of ['balance', 'squeeze', 'climb', 'hang', 'jump']) if (!k.verbs.includes(want)) return fail(`Kobu never replayed a ${want} segment: ${v}`);
  const order = ['balance', 'squeeze', 'climb', 'jump'].map((w) => k.verbs.indexOf(w));
  if (order.some((i, j) => j > 0 && i < (order[j - 1] ?? -1))) return fail(`Kobu replayed the segments out of order: ${v}`);
  if (k.gap < 0.25 || k.gap > 0.75) return fail(`Kobu stands ${k.gap} m (trail) behind Haru, not 0.3 to 0.6`);

  // ---- 5. The climb shot (after the proof): back up the ladder; Kobu climbs after Haru, who sneaks on at the top, so Kobu
  // freezes on the ladder. The camera is placed last (a fixed view of the ladder from the floor).
  await goto(ladder[0], ladder[2] + 0.1, { tol: 0.05, timeout: 30 });
  await turnTo(Math.PI);
  move(0, -1);
  await until('climb start (again)', () => player().mode === 'climb', 8);
  await until('on the dais (again)', () => player().mode === 'ground' && pos()[1] > 0.68, 16);
  // Haru sneaks on across the dais (his tail off the edge): Kobu freezes where he is on the ladder. A fixed view of the
  // ladder from the floor.
  D.input('sneak', true);
  await goto(pos()[0], -1.72, { tol: 0.04, timeout: 8, sneak: true, keepSneak: true });
  D.setCamera({ pos: [LADDER_X + 0.36, 0.66, -0.8], target: [LADDER_X - 0.1, 0.3, -1.27] });
  await S.frames(3);
  const kc = kobu();
  if (kc.verb !== 'climb' || kc.state !== 'freeze') return fail(`Kobu should hold on the ladder while Haru sneaks: ${kc.state} ${kc.verb} at ${JSON.stringify(kc.pos)}`);
  await shot('escort_climb');
  note(`climb shot: Kobu ${kc.state} at ${JSON.stringify(kc.pos)}, climb pose ${kc.drawn.climb}, surface ${kc.drawn.surface}`);
  return { ok: true, log, verbs: k.verbs, shots: { follow: shotFollow, squeeze: shotSqueeze } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
