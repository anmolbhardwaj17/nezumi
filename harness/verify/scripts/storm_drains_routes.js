// P5-007: the storm drains' first reach, its three routes (regions.json storm_drains notes, reachLayout.ts), one per scenario
// (window.__sdRoute = 'A' | 'B' | 'C'), driven end to end with real input only. Page side: the body of an async function; the
// scenario runs in lockstep. Staging: the camp (two sentries on their towers, the patrol pair) is spawned with
// `region('camp', {op: 'spawn'})` and Haru starts fresh at entrance_grate; after that the script drives the game ONLY through
// debug.input and reads state, events and probes (the camp's lamps and rats, the rafts, the light gem). Every route:
// entrance_grate, round the ring ledge to the junk gate, the squeeze under the junk wall, up the tunnel into the reach, the
// route to the stash, then back: into the canal off the north quay, a swim down the current to the south quay, out, the tunnel,
// the gate the other way, the ring ledge, entrance_grate.
//   A "swim and raft" (wet, quiet): the south quay, waits for the ferry at its south end, hops on, rides it up the canal (the
//     camp's backs and the parapet hide it), hops off onto the north quay, the stash.
//   B "ledges and pipes" (dry, slower): the bank to shelf_foot, a ledge climb onto the west shelf, along it to wait_a, still
//     in the dark until sentry_a's lamp sputters out, across its pool in the gap, the shelf pipe over the gap (balance), wait_b,
//     across sentry_b's pool in its gap, off the shelf's end onto the north quay, the stash. The light gem is sampled every
//     frame from wait_a to past_b: Hidden (under 0.25) the whole way.
//   C "tower bypass" (optional, loud): the downpipe (pole) onto the junction box, the high pipe (balance) over both towers,
//     off its end onto the tin awning (a loud metal landing), down, the stash.
// FAILS when the route does not reach the stash or entrance_grate, a move of the route does not happen (raft board, hang or
// climb, balance, squeeze, swim), the rat falls off a high part, (B) the gem goes over Hidden while crossing a pool or a sentry
// goes alert, (A, B) a whistle blows. Quotes (summary): the time out and back, the loudest noise, the detections (rival:detect
// to suspicious or more), the whistles, the gem's peak on the shelf (B). Shots at rat height: sd_route_<a|b|c>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__sdRoute || 'A').toUpperCase();
const pre = `sd_route_${R.toLowerCase()}`;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { route: R };
const P = Math.PI;
const anchor = (name) => D.region('anchorPos', { name });
/** The shelf's walking line (x), the downpipe's and the high pipe's axes (reachLayout.ts). */
const SX = -3.78;
const PIPE_X = -1.64;
const HIGH_X = -1.25;
const camp = () => D.region('camp') || { rats: [], whistles: [] };
const rat = (id) => camp().rats.find((r) => r.id === id) || null;
const raft = (id) => (D.region('rafts').rafts || []).find((r) => r.id === id);
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const fail = (reason) => {
  const odd = D.events().filter((e) => /^(rival:detect|rival:state|dobu:whistle|player:mode|raft:|squeeze|flow:enter|player:caught|mission:)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
  return { ok: false, reason: `${reason} | at ${r2(pos())} ${mode()}`, log: [...log, ...odd], summary };
};

const camYaw = () => D.region('cameraYaw');
const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const move = (dx, dz, mag = 1) => D.input('move', stickFor(dx, dz, mag));
const stop = () => D.input('move', [0, 0]);
const clear = () => {
  stop();
  for (const k of ['sneak', 'sprint', 'jump']) D.input(k, false);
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
const levelCamera = async (target = 0.2) => {
  for (let i = 0; i < 240; i++) {
    const p = D.region('cameraInfo')?.pitch;
    if (typeof p !== 'number' || Math.abs(p - target) < 0.05) break;
    D.input('look', [0, Math.max(-1, Math.min(1, (target - p) * 2))]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(6);
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(r2(pos()))}, mode ${mode()}` });

// ---- What the run samples every frame: the gem, the camp's meters, the loudest player noise.
const watch = { gemMax: 0, gemOn: false, meters: {}, falls: 0 };
const sample = () => {
  if (watch.gemOn) watch.gemMax = Math.max(watch.gemMax, player().light ?? 0);
  for (const r of camp().rats) watch.meters[r.id] = Math.max(watch.meters[r.id] ?? 0, r.meter ?? 0);
};

/** Steers once per render frame toward (x, z). `o`: tol, timeout (sim s), sneak, sprint, minY (fail under it), keep. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  for (;;) {
    sample();
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.minY !== undefined && p[1] < o.minY) throw new Error(`fell at ${JSON.stringify(r2(p))} mode ${mode()} (going to ${x}, ${z})`);
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.3);
    move(dx, dz, o.mag ?? (d < 0.15 ? 0.6 : 1));
    await S.frames(1);
  }
  if (!o.keep) stop();
  D.input('sneak', false);
  D.input('sprint', false);
  if (!o.keep) await S.waitSim(o.settle ?? 0.15);
};
/** Walks a list of points (x, z); the last one with `tol`. */
const path = async (pts, o = {}) => {
  for (const [i, [x, z]] of pts.entries()) await goto(x, z, { ...o, tol: i === pts.length - 1 ? (o.tol ?? 0.06) : (o.passTol ?? 0.12), keep: i < pts.length - 1 || o.keep });
};
const onTop = (h, tol = 0.05) => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
const loudest = (t0, t1 = Infinity) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events()) {
    if (e.t <= t0 || e.t > t1 || e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: r2(e.data.pos) };
  }
  return best;
};
const modesSince = (t0) => since(t0, 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);

// ---- The ring ledge between the landing and the gate (points round the wall at mid ledge).
const RING = [];
for (let a = 0.62; a <= 2.76; a += 0.16) RING.push([2.27 * Math.sin(a), 2.27 * Math.cos(a)]);
const toGate = async () => {
  await goto(0.9, 1.55, { tol: 0.12, keep: true });
  await goto(1.12, 1.98, { tol: 0.1, keep: true });
  await path(RING, { passTol: 0.1, tol: 0.08, keep: true, minY: 0.1 });
  const m = anchor('gate_mouth');
  await goto(m[0], m[2], { tol: 0.04, minY: 0.1, mag: 0.6 });
};
/** Pushes into a squeeze mouth along (dx, dz) until the crawl, then on until standing past the far mouth. */
const squeezeThrough = async (dx, dz, done) => {
  const t0 = now();
  for (let i = 0; i < 600 && mode() !== 'squeeze'; i++) {
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  if (mode() !== 'squeeze') throw new Error(`never squeezed into the junk gate (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`squeeze in at ${JSON.stringify(r2(pos()))}`);
  for (let i = 0; i < 1200 && !(mode() === 'ground' && done(pos())); i++) {
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  stop();
  if (!done(pos())) throw new Error(`stuck in the junk gate (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`through the junk gate in ${(now() - t0).toFixed(2)} s at ${JSON.stringify(r2(pos()))}`);
  await S.waitSim(0.2);
};
const inGate = async () => {
  await toGate();
  const gb = anchor('junk_gate');
  await squeezeThrough(gb[0] - anchor('gate_mouth')[0], -1, (p) => p[2] < -2.86);
  await path([[0.55, -3.3], [0.45, -4.3]], { keep: true, passTol: 0.15 });
};
/** From anywhere on the north quay: into the canal, a swim down the current to the south quay, out, back through the gate. */
const goHome = async (tA) => {
  const t0 = now();
  await goto(-0.02, -14.25, { tol: 0.06, timeout: 20 });
  await turnTo(0);
  // Off the quay's edge into the canal (south), then down the current along its middle (between the rafts' lanes).
  let swum = false;
  let shot = false;
  for (let i = 0; i < 6000; i++) {
    sample();
    const p = pos();
    if (mode() === 'swim') swum = true;
    if (swum && mode() === 'ground' && player().grounded && p[1] > 0.12 && p[2] > -5.42) break;
    if (now() - t0 > 60) throw new Error(`the swim home timed out at ${JSON.stringify(r2(p))} ${mode()}`);
    if (!shot && swum && p[2] > -8.2) {
      shot = true;
      stop();
      await S.waitSim(0.15);
      await S.shot(`${pre}_swim`);
    }
    move(-0.02 - p[0], 1.0);
    await S.frames(1);
  }
  stop();
  if (!swum) throw new Error('never swam on the way home');
  summary.swimHome = +(now() - t0).toFixed(2);
  note(`out on the south quay at ${JSON.stringify(r2(pos()))} after ${summary.swimHome} s`);
  await path([[0.3, -4.9], [0.5, -4.2], [0.58, -3.2], [0.6, -2.95]], { keep: true, passTol: 0.12 });
  await goto(0.6, -2.92, { tol: 0.04, mag: 0.6 });
  const m = anchor('gate_mouth');
  await squeezeThrough(m[0] - 0.6, 1, (p) => p[2] > -2.12);
  await path([...RING].reverse(), { passTol: 0.1, keep: true, minY: 0.1 });
  await goto(1.12, 1.98, { tol: 0.1, keep: true });
  const eg = anchor('entrance_grate');
  await goto(eg[0], eg[2], { tol: 0.06 });
  summary.backSec = +(now() - tA).toFixed(2);
  await turnTo(P);
  await levelCamera(0.2);
  await S.shot(`${pre}_home`);
};

// ---- Route parts.
/** Waits still in the dark until `sentry`'s lamp sputters out (or just went out with most of its gap left). */
const GAP_LEFT = 1.35;
const waitGap = async (sentry) => {
  await until(`${sentry}'s lamp to go out`, () => {
    sample();
    const l = rat(sentry)?.lamp;
    return !!l && ((l.phase === 'sputter' && l.nextGapIn <= 0.12) || (l.phase === 'gap' && l.gapLeft >= GAP_LEFT));
  }, 60);
};
const crossInGap = async (sentry, to) => {
  await waitGap(sentry);
  const l0 = rat(sentry).lamp;
  const t0 = now();
  await goto(to[0], to[2], { tol: 0.1, sprint: true, minY: 0.6, keep: true });
  stop();
  const row = { sentry, gapLeft: l0.gapLeft, crossed: +(now() - t0).toFixed(2), lampAfter: rat(sentry).lamp.phase, meter: +(rat(sentry).meter ?? 0).toFixed(3), gem: +watch.gemMax.toFixed(3) };
  note(`crossed ${sentry}'s pool: ${JSON.stringify(row)}`);
  return row;
};

const toStash = async () => {
  const st = anchor('stash');
  await goto(st[0], st[2], { tol: 0.06, timeout: 20 });
  await turnTo(P);
  await levelCamera(0.25);
  await S.shot(`${pre}_stash`);
  note(`at the stash ${JSON.stringify(r2(pos()))}`);
};

try {
  if (D.state().region !== 'storm_drains') return fail('region is not storm_drains');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  await S.freshStart('entrance_grate', 0.5);
  D.region('health', { refill: true });
  D.region('rivals', { op: 'remove' });
  const spawned = D.region('camp', { op: 'spawn', ids: ['sentry_a', 'sentry_b', 'patrol_a', 'patrol_b'] });
  // The AI cones off after the spawn (a debug view; the camp's rats make theirs as they spawn).
  D.region('aiCones', { on: false });
  note(`camp spawned: ${JSON.stringify(spawned).slice(0, 160)}`);
  const t0 = now();
  await inGate();
  note(`in the reach at ${JSON.stringify(r2(pos()))}`);
  if (R === 'A') {
    // ================= A: the ferry up the canal.
    const q = anchor('reach_quay');
    await goto(q[0], q[2], { tol: 0.04 });
    await turnTo(P);
    await levelCamera(0.2);
    await S.shot(`${pre}_1`);
    // Wait for the ferry at its south end (paused there), then a hop north onto it.
    await until('the ferry waiting at the south quay', () => {
      sample();
      const f = raft('ferry');
      return !!f && f.s < 0.02 && f.dwell > 0.7;
    }, 90);
    const tB = now();
    for (let i = 0; i < 4; i++) {
      move(0, -1);
      await S.frames(1);
    }
    D.input('jump', true);
    for (let i = 0; i < 5; i++) {
      move(0, -1);
      await S.frames(1);
    }
    D.input('jump', false);
    let boarded = null;
    for (let i = 0; i < 120 && !boarded; i++) {
      move(0, -1);
      await S.frames(1);
      boarded = since(tB, 'raft:board').find((e) => e.data.id === 'ferry') || null;
    }
    if (!boarded) return fail(`A: no raft:board ferry (${JSON.stringify(raft('ferry'))})`);
    for (let i = 0; i < 40; i++) {
      const f = raft('ferry');
      if (pos()[2] < f.pos[2] + 0.05) break;
      move(0, -1, 0.6);
      await S.frames(1);
    }
    stop();
    note(`A: on the ferry at ${JSON.stringify(r2(pos()))}`);
    // Ride it up the canal; a shot from on board past the towers.
    await until('the ferry past tower_a', () => {
      sample();
      if (pos()[1] < 0.06) throw new Error(`A: fell off the ferry at ${JSON.stringify(r2(pos()))}`);
      return pos()[2] < -8.4;
    }, 60);
    await S.shot(`${pre}_2`);
    await until('the ferry at the north quay', () => {
      sample();
      const f = raft('ferry');
      if (pos()[1] < 0.06) throw new Error(`A: fell off the ferry at ${JSON.stringify(r2(pos()))}`);
      return f.s > f.len - 0.02 && f.dwell > 0.3;
    }, 120);
    summary.ride = +(now() - tB).toFixed(2);
    // Off the deck north onto the quay (4 cm up): a hop.
    const tH = now();
    for (let i = 0; i < 4; i++) {
      move(0, -1);
      await S.frames(1);
    }
    D.input('jump', true);
    for (let i = 0; i < 5; i++) {
      move(0, -1);
      await S.frames(1);
    }
    D.input('jump', false);
    await until('A: on the north quay', () => {
      move(0, -1, 0.6);
      return mode() === 'ground' && player().grounded && pos()[2] < -14.05 && Math.abs(pos()[1] - 0.14) < 0.03;
    }, 4);
    stop();
    note(`A: off the ferry onto the north quay in ${(now() - tH).toFixed(2)} s`);
  } else if (R === 'B') {
    // ================= B: the shelf past both lamp pools.
    await path([[-0.5, -4.95], [-2.5, -5.0], [-3.1, -5.6]], { keep: true, passTol: 0.15, sneak: true });
    const sf = anchor('shelf_foot');
    await goto(sf[0], sf[2], { tol: 0.04, sneak: true });
    // The climb is heard on the bank: wait until the patrol pair is well away.
    await until('the patrol pair away from the shelf foot', () => {
      sample();
      return ['patrol_a', 'patrol_b'].every((id) => {
        const r = rat(id);
        return !r || Math.hypot(r.pos[0] - sf[0], r.pos[2] - sf[2]) > 3.5;
      });
    }, 60);
    await turnTo(-P / 2);
    await levelCamera(0.25);
    await S.shot(`${pre}_1`);
    // The ledge climb: a jump at the shelf's face, the hang, the pull up.
    // A run up from 0.5 m out: the jump pressed 0.24 m from the face, held (a full jump), the stick into the wall through
    // the hang and the pull up.
    await goto(sf[0] + 0.25, sf[2], { tol: 0.04, sneak: true });
    await turnTo(-P / 2);
    const tC = now();
    let tJump = -1;
    for (let i = 0; i < 600; i++) {
      sample();
      if (onTop(0.7, 0.03) && tJump > 0) break;
      const p = pos();
      move(-1, (sf[2] - p[2]) * 2);
      if (tJump < 0 && p[0] < SX + 0.36) {
        D.input('jump', true);
        tJump = now();
      } else if (tJump > 0 && now() - tJump > 0.35) D.input('jump', false);
      if (tJump > 0 && now() - tJump > 4) break;
      await S.frames(1);
    }
    D.input('jump', false);
    stop();
    await S.waitSim(0.2);
    const climbModes = modesSince(tC);
    note(`B: onto the shelf (${climbModes.join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    if (!onTop(0.7, 0.04)) return fail(`B: not up on the shelf (${climbModes.join(' ')})`);
    summary.shelfClimb = climbModes;
    const wa = anchor('wait_a');
    await goto(SX, wa[2], { tol: 0.05, sneak: true, minY: 0.6 });
    await turnTo(P);
    await levelCamera(0.15);
    await S.shot(`${pre}_2`);
    watch.gemOn = true;
    const crossA = await crossInGap('sentry_a', anchor('past_a'));
    await goto(SX, -8.98, { tol: 0.05, sneak: true, minY: 0.6 });
    // Onto the shelf pipe along it (balance), off its far end onto the shelf.
    const tP = now();
    let balanced = false;
    let pipeShot = false;
    for (let i = 0; i < 2400; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') balanced = true;
      if (balanced && mode() === 'ground' && p[2] < -10.0) break;
      if (p[1] < 0.6) return fail('B: fell off the shelf pipe');
      if (now() - tP > 20) return fail('B: the shelf pipe timed out');
      if (!pipeShot && mode() === 'balance' && p[2] < -9.5) {
        pipeShot = true;
        stop();
        await S.waitSim(0.2);
        await S.shot(`${pre}_3`);
      }
      D.input('sneak', true);
      move((SX + 0.01 - p[0]) * 3, -1);
      await S.frames(1);
    }
    D.input('sneak', false);
    if (!balanced) return fail('B: never balanced on the shelf pipe');
    await goto(SX, anchor('wait_b')[2], { tol: 0.05, sneak: true, minY: 0.6 });
    const crossB = await crossInGap('sentry_b', anchor('past_b'));
    watch.gemOn = false;
    summary.crossings = [crossA, crossB];
    summary.gemShelfMax = +watch.gemMax.toFixed(3);
    await goto(SX, -13.85, { tol: 0.05, sneak: true, minY: 0.6 });
    await turnTo(P);
    await levelCamera(0.2);
    await S.shot(`${pre}_4`);
    // Off the shelf's end: the drop onto the north quay.
    const tD = now();
    await until('B: down on the north quay', () => {
      move(0, -1, 0.7);
      return mode() === 'ground' && player().grounded && Math.abs(pos()[1] - 0.14) < 0.03 && pos()[2] < -14.0;
    }, 4);
    stop();
    note(`B: dropped to the north quay (${modesSince(tD).join(' ')})`);
    await path([[-2.6, -14.3], [-1.55, -14.3]], { keep: true, passTol: 0.12 });
  } else {
    // ================= C: the downpipe, the high pipe over the towers, the tin awning.
    await path([[-0.6, -4.95], [-1.4, -5.0]], { keep: true, passTol: 0.15, sneak: true });
    const df = anchor('downpipe_foot');
    await goto(df[0], df[2], { tol: 0.03, sneak: true });
    await turnTo(0);
    await levelCamera(0.3);
    await S.shot(`${pre}_1`);
    const tC = now();
    for (let i = 0; i < 600 && mode() !== 'climb'; i++) {
      const p = pos();
      move(PIPE_X - p[0], -4.6 - p[2]);
      await S.frames(1);
    }
    await until('C: climb start (the downpipe)', () => mode() === 'climb', 2);
    let poleShot = false;
    for (;;) {
      sample();
      const p = pos();
      if (mode() === 'ground' && player().grounded && p[1] > 1.85) break;
      if (now() - tC > 16) return fail('C: up the downpipe timed out');
      if (!poleShot && p[1] > 1.0 && mode() === 'climb') {
        poleShot = true;
        stop();
        await S.waitSim(0.2);
        await S.shot(`${pre}_2`);
      }
      D.input('move', [0, 1]);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    note(`C: on the junction box (${modesSince(tC).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    // Onto the high pipe along it, north over both towers, off its end onto the awning.
    await turnTo(P);
    const tP = now();
    let balanced = false;
    let pipeShot = false;
    let landed = null;
    for (let i = 0; i < 6000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') balanced = true;
      if (balanced && mode() === 'ground' && player().grounded && p[2] < -14.3) {
        landed = { y: +p[1].toFixed(3) };
        break;
      }
      if (balanced && mode() === 'ground' && player().grounded && p[1] < 1.5 && p[2] > -14.2) return fail(`C: fell off the high pipe at ${JSON.stringify(r2(p))}`);
      if (now() - tP > 40) return fail('C: the high pipe timed out');
      if (!pipeShot && mode() === 'balance' && p[2] < -11.2) {
        pipeShot = true;
        stop();
        await S.waitSim(0.2);
        await S.shot(`${pre}_3`);
      }
      // Sneaking over the towers (a sentry 0.45 m under the pipe hears a walk on metal), walking either side of them.
      D.input('sneak', p[2] < -6.6 && p[2] > -13.2);
      move((HIGH_X - p[0]) * 3, -1);
      await S.frames(1);
    }
    stop();
    D.input('sneak', false);
    if (!balanced) return fail('C: never balanced on the high pipe');
    await S.waitSim(0.3);
    const land = since(tP, 'noise:emit').filter((e) => e.data.kind === 'land' && (!e.data.source || e.data.source === 'player')).map((e) => ({ r: +e.data.radius.toFixed(2), surface: e.data.surface }));
    summary.awningLanding = land;
    note(`C: off the pipe onto ${JSON.stringify(landed)} landings ${JSON.stringify(land)}`);
    if (!land.some((l) => l.surface === 'metal')) return fail('C: no metal landing on the awning');
    await turnTo(0);
    await levelCamera(0.25);
    await S.shot(`${pre}_4`);
    // Off the awning's south edge onto the quay.
    await until('C: down on the north quay', () => {
      move(0, 1, 0.7);
      return mode() === 'ground' && player().grounded && Math.abs(pos()[1] - 0.14) < 0.03;
    }, 4);
    stop();
    await path([[-1.55, -14.3]], { keep: true });
  }
  await toStash();
  summary.outSec = +(now() - t0).toFixed(2);
  summary.loudestOut = loudest(t0);
  const tHome = now();
  await goHome(tHome);
  summary.loudestHome = loudest(tHome);
  summary.totalSec = +(now() - t0).toFixed(2);
  summary.modes = [...new Set(modesSince(t0).map((m) => m.split(':')[0]))];
  const det = since(t0, 'rival:detect').map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to}`);
  const whistles = since(t0, 'dobu:whistle').map((e) => e.data.id ?? e.data);
  summary.detections = det.length;
  summary.detect = det;
  summary.whistles = whistles.length;
  summary.meters = Object.fromEntries(Object.entries(watch.meters).map(([k, v]) => [k, +v.toFixed(3)]));
  for (const k of ['swim', 'squeeze']) if (!summary.modes.includes(k)) return fail(`${R}: no ${k} (modes ${summary.modes.join(' ')})`);
  if (R === 'B') {
    for (const k of ['balance']) if (!summary.modes.includes(k)) return fail(`B: no ${k}`);
    if (!summary.modes.includes('hang') && !summary.modes.includes('mantle')) return fail(`B: no ledge climb (hang or mantle) onto the shelf (${summary.shelfClimb.join(' ')})`);
    if (summary.gemShelfMax >= 0.25) return fail(`B: the gem went over Hidden on the shelf (${summary.gemShelfMax})`);
    if (det.some((d) => /sentry_[ab] \w+>alert/.test(d))) return fail(`B: a sentry went alert (${det.join(', ')})`);
  }
  if (R === 'C') for (const k of ['climb', 'balance']) if (!summary.modes.includes(k)) return fail(`C: no ${k}`);
  if ((R === 'A' || R === 'B') && whistles.length) return fail(`${R}: a whistle blew (${JSON.stringify(whistles)})`);
  note(`summary ${JSON.stringify(summary)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
