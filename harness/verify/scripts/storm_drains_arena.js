// P5-026: Gonzo's arena in the storm drains (arenaLayout.ts), its three routes from the arena start (the tunnel's mouth on the
// walkway, east) to each valve, one per scenario (window.__sdArena = 'A' | 'B' | 'C'), driven with real input only. Page side
// (async function body), lockstep. Staging: Haru starts fresh at the `arena` anchor, the water dry (the drawn sheet); after
// that the script drives the game ONLY through debug.input and reads state, events and probes.
//   A "the walkway" (dry, long): north round the walkway (past the east stand, the NE ramp, the north junk) to valve B; on round
//     the west (past the west stand and its steps) to valve A; then down the SW ramp to the low ring and back up to valve A
//     (the valves are reached from the low ring too).
//   B "the platforms" (hops over the water): south along the walkway to its east end, five sprint jumps over the gap from
//     platform to platform to the walkway's west end, valve A; on north round the west to valve B.
//   C "the overhead pipe" (high): up the east pole onto its stand, along the pipe over the arena (balance) to the west stand,
//     down its junk steps onto the walkway, valve A, then valve B.
// At each valve: the prompt is focused (player.focus) and a press of interact turns the wheel (the arena probe's presses).
// FAILS when a valve is not reached or its prompt not focused, a move of the route does not happen (jumps onto every
// platform, climb, balance), the rat falls to the low ring off a high part (B, C), or the route times out. Quotes (summary):
// the time from the start to each valve, the jumps (take off and landing per platform, gaps), the modes, the loudest noise.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__sdArena || 'A').toUpperCase();
const pre = `sd_arena_route_${R.toLowerCase()}`;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { route: R, valves: {} };
const P = Math.PI;
const DEG = P / 180;
const anchor = (name) => D.region('anchorPos', { name });
const arena = () => D.region('arena');
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const fail = (reason) => {
  const odd = D.events().filter((e) => /^(player:mode|player:land|player:blocked|noise:emit)/.test(e.type)).slice(-20).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 100)}`);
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
  for (const k of ['sneak', 'sprint', 'jump', 'interact']) D.input(k, false);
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

let C = [0, 0];
const at = (r, a) => [C[0] + r * Math.sin(a), C[1] + r * Math.cos(a)];
/** Steers once per render frame toward (x, z). `o`: tol, timeout (sim s), sneak, sprint, minY (fail under it), keep. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.minY !== undefined && p[1] < o.minY) throw new Error(`fell at ${JSON.stringify(r2(p))} mode ${mode()} (going to ${x.toFixed(2)}, ${z.toFixed(2)})`);
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x.toFixed(2)}, ${z.toFixed(2)}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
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
/** Along the walkway: waypoints [radius, angle in degrees], passing within passTol, the last one to tol. */
const walk = async (pts, o = {}) => {
  for (const [i, [r, a]] of pts.entries()) {
    const [x, z] = at(r, a * DEG);
    const last = i === pts.length - 1;
    await goto(x, z, { ...o, tol: last ? (o.tol ?? 0.06) : (o.passTol ?? 0.14), keep: !last || o.keep, minY: o.minY ?? 0.5 });
  }
};
const modesSince = (t0) => since(t0, 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);
const loudest = (t0, t1 = Infinity) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events()) {
    if (e.t <= t0 || e.t > t1 || e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: r2(e.data.pos) };
  }
  return best;
};

/** At a valve: onto its painted ring, face the wheel, the prompt focused, a press of interact turns the wheel. */
const valve = async (id, label) => {
  const v = anchor(id);
  if (!v) throw new Error(`no valve ${id}`);
  await goto(v[0], v[2], { tol: 0.04, mag: 0.7, timeout: 12, minY: 0.5 });
  // Face the wheel: a nudge out toward the wall (the wheel's collider stops the nose).
  const a = Math.atan2(v[0] - C[0], v[2] - C[1]);
  for (let i = 0; i < 12; i++) {
    move(Math.sin(a), Math.cos(a), 0.35);
    await S.frames(1);
  }
  stop();
  await S.waitSim(0.25);
  await until(`${id} focused`, () => player().focus === id, 2).catch(() => null);
  const focus = player().focus;
  const before = arena().valves.find((q) => q.id === id)?.presses ?? 0;
  await S.press('interact');
  await S.waitSim(0.3);
  const after = arena().valves.find((q) => q.id === id)?.presses ?? 0;
  const t = +(now() - summary._t0).toFixed(2);
  summary.valves[label ?? id] = { t, focus, presses: after - before, at: r2(pos()) };
  note(`at ${id}: ${JSON.stringify(summary.valves[label ?? id])}`);
  if (focus !== id) throw new Error(`${id}: the prompt is not focused (focus ${focus})`);
  if (after - before !== 1) throw new Error(`${id}: interact did not turn the wheel`);
  // The camera behind the rat, a little to the side: the rat on the painted ring, the wheel on the wall in front.
  await turnTo(a - 0.45);
  await levelCamera(0.25);
  await S.shot(`${pre}_${label ?? id}`);
};

/**
 * A sprint jump from where the rat stands to a platform (centre x, z, its top): run at it, take off within `edge` m of the
 * support's edge (`dist()` the distance left to the edge), steer at its centre in the air, land on its top.
 */
const hop = async (label, tx, tz, top, ready, o = {}) => {
  const t0 = now();
  let jumped = -1;
  let left = false;
  let doubled = 0;
  let from = null;
  D.input('jump', false);
  await S.frames(1);
  for (let i = 0; i < 900; i++) {
    const p = pos();
    const md = mode();
    if (jumped > 0 && left && md === 'ground' && player().grounded) break;
    if (jumped > 0 && md !== 'ground') left = true;
    // No take off 0.3 s after the press (a press needs a released frame first): let go and press again.
    if (jumped > 0 && !left && now() - jumped > 0.3) {
      D.input('jump', false);
      await S.frames(2);
      jumped = -1;
      continue;
    }
    if (now() - t0 > 6) throw new Error(`${label}: the jump timed out`);
    D.input('sprint', jumped < 0);
    move(tx - p[0], tz - p[2]);
    if (jumped < 0 && md === 'ground' && ready(p)) {
      D.input('jump', true);
      jumped = now();
      from = r2(p);
    } else if (jumped > 0 && now() - jumped > 0.22 && !doubled) D.input('jump', false);
    // Short of the target's edge at the top of the jump: the double jump (a forward flip) carries on over the gap.
    if (o.double !== false && jumped > 0 && left && !doubled && now() - jumped > 0.27 && Math.hypot(tx - p[0], tz - p[2]) > (o.targetR ?? 0.5) - 0.05) {
      D.input('jump', true);
      doubled = now();
    }
    if (doubled && now() - doubled > 0.12) D.input('jump', false);
    await S.frames(1);
  }
  D.input('jump', false);
  D.input('sprint', false);
  const p = pos();
  const off = Math.hypot(p[0] - tx, p[2] - tz);
  const row = { label, from, land: r2(p), top, centreOff: +off.toFixed(2), double: doubled > 0, sec: +(now() - t0).toFixed(2) };
  summary.jumps.push(row);
  note(`jump ${JSON.stringify(row)}`);
  if (Math.abs(p[1] - top) > 0.03) throw new Error(`${label}: landed at ${p[1].toFixed(3)}, not on the top at ${top}`);
};

try {
  if (D.state().region !== 'storm_drains') return fail('region is not storm_drains');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  D.region('water', { level: 0 });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  D.region('rivals', { op: 'remove' });
  C = arena().center;
  const t0 = now();
  summary._t0 = t0;
  summary.gaps = arena().gaps;
  await turnTo(-P / 2);
  await levelCamera(0.22);
  await S.shot(`${pre}_1`);
  if (R === 'A') {
    // North round the walkway (inside the east stand and its pole), past the NE ramp's top and the north junk, to valve B.
    await walk([[6.15, 97], [5.8, 104], [5.85, 113], [6.2, 125], [6.2, 140], [6.2, 160], [6.2, 180], [6.2, 200], [6.2, 220], [6.3, 234]]);
    await valve('valve_b');
    // On round the west: inside the west stand and its junk steps, past the inflow and the SW ramp's top, to valve A.
    await walk([[6.2, 246], [5.8, 252], [5.8, 262], [5.8, 272], [6.1, 284], [6.3, 298]]);
    await valve('valve_a');
    // From the low ring: down the SW ramp, a step out on the floor, back up the ramp to valve A.
    const tL = now();
    await walk([[5.75, 290], [4.6, 290], [3.3, 290], [2.8, 290]], { minY: -0.05 });
    if (Math.abs(pos()[1]) > 0.03) return fail(`A: not down on the low ring (${pos()[1].toFixed(3)})`);
    await turnTo(290 * DEG + P);
    await levelCamera(0.2);
    await S.shot(`${pre}_low_ring`);
    note(`A: down the SW ramp on the low ring in ${(now() - tL).toFixed(2)} s`);
    const tU = now();
    await walk([[3.3, 290], [4.6, 290], [5.8, 291], [6.2, 300]], { minY: -0.05 });
    await valve('valve_a', 'valve_a_from_low_ring');
    summary.lowRingToValveA = +(now() - tU).toFixed(2);
  } else if (R === 'B') {
    // South along the walkway to its east end, then the platform ring over the gap.
    await walk([[6.3, 82], [6.2, 68], [6.0, 56], [6.0, 50.5]], { tol: 0.05 });
    await turnTo(-0.85);
    await levelCamera(0.28);
    await S.shot(`${pre}_2`);
    summary.jumps = [];
    const plats = [
      { id: 'arena_plat_1', a: 34, top: 0.9 },
      { id: 'arena_plat_2', a: 17, top: 1.05 },
      { id: 'arena_plat_3', a: 0, top: 1.2 },
      { id: 'arena_plat_4', a: -17, top: 1.05 },
      { id: 'arena_plat_5', a: -34, top: 0.9 },
    ];
    const tJ = now();
    // The walkway's end face: a line through the centre at 45 degrees; the distance to it of the feet.
    const endDist = (a0) => (p) => Math.abs((p[0] - C[0]) * Math.cos(a0) - (p[2] - C[1]) * Math.sin(a0));
    // From a platform (centre `from`, radius 0.5) toward a target: take off within 0.16 m of its edge on the target's side.
    const nearEdge = (from, tx, tz) => {
      const d = Math.hypot(tx - from[0], tz - from[1]);
      return (p) => Math.hypot(tx - p[0], tz - p[2]) <= d - 0.5 + 0.16;
    };
    let prev = null;
    for (const [i, pl] of plats.entries()) {
      const [tx, tz] = at(6.0, pl.a * DEG);
      // From the walkway: a run up to its end. From a platform: across it to its far edge.
      await hop(pl.id, tx, tz, pl.top, prev ? nearEdge(prev, tx, tz) : (p) => endDist(45 * DEG)(p) <= 0.1);
      prev = [tx, tz];
      await S.frames(1);
      if (i === 2) {
        stop();
        await S.waitSim(0.3);
        await S.shot(`${pre}_plat_3`);
      }
    }
    // Off platform 5 onto the walkway's west end.
    const [wx, wz] = at(6.0, 311 * DEG);
    await hop('walkway_w', wx, wz, 0.6, nearEdge(prev, wx, wz), { targetR: 0.3 });
    summary.platformsSec = +(now() - tJ).toFixed(2);
    stop();
    await S.waitSim(0.4);
    await valve('valve_a');
    // On north round the west (inside the west stand's steps) to valve B.
    await walk([[6.2, 296], [6.0, 284], [5.8, 272], [5.8, 262], [5.8, 252], [6.2, 246]]);
    await valve('valve_b');
  } else {
    // ================= C: the east pole, the overhead pipe, the west stand's steps.
    const pa = anchor('arena_pole');
    await walk([[6.25, 95]]);
    await goto(pa[0], pa[2], { tol: 0.03, mag: 0.6, minY: 0.5 });
    await turnTo(P / 2);
    await levelCamera(0.3);
    await S.shot(`${pre}_2`);
    const tC = now();
    const poleX = pa[0] + 0.12;
    for (let i = 0; i < 600 && mode() !== 'climb'; i++) {
      const p = pos();
      move(poleX - p[0], pa[2] - p[2]);
      await S.frames(1);
    }
    await until('C: climb start (the east pole)', () => mode() === 'climb', 2);
    let poleShot = false;
    for (;;) {
      const p = pos();
      if (mode() === 'ground' && player().grounded && p[1] > 1.65) break;
      if (now() - tC > 16) return fail('C: up the east pole timed out');
      if (!poleShot && p[1] > 1.2 && mode() === 'climb') {
        poleShot = true;
        stop();
        await S.waitSim(0.2);
        await S.shot(`${pre}_pole`);
      }
      D.input('move', [0, 1]);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    summary.poleSec = +(now() - tC).toFixed(2);
    note(`C: on the east stand (${modesSince(tC).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    // Along the pipe west over the arena, onto the west stand.
    const pz = C[1] - 1.5;
    const se = anchor('arena_stand_e');
    await goto(se[0], pz, { tol: 0.05, mag: 0.6, minY: 1.6 });
    await turnTo(-P / 2);
    const tP = now();
    let balanced = false;
    let pipeShot = false;
    const sw = anchor('arena_stand_w');
    for (let i = 0; i < 9000; i++) {
      const p = pos();
      if (mode() === 'balance') balanced = true;
      if (balanced && mode() === 'ground' && player().grounded && p[0] < sw[0] - 0.02 && p[1] > 1.65) break;
      if (p[1] < 1.4) return fail(`C: fell off the overhead pipe at ${JSON.stringify(r2(p))}`);
      if (now() - tP > 45) return fail('C: the overhead pipe timed out');
      if (!pipeShot && mode() === 'balance' && p[0] < C[0] + 0.5) {
        pipeShot = true;
        stop();
        await S.waitSim(0.2);
        await turnTo(-P / 2 + 0.35);
        await S.shot(`${pre}_pipe`);
      }
      move(-1, (pz - p[2]) * 3);
      await S.frames(1);
    }
    stop();
    if (!balanced) return fail('C: never balanced on the overhead pipe');
    summary.pipeSec = +(now() - tP).toFixed(2);
    note(`C: across the pipe in ${summary.pipeSec} s to ${JSON.stringify(r2(pos()))}`);
    // Down the junk steps south onto the walkway.
    const tS = now();
    // Straight south off the stand (clear of the pipe's end: a rat beside a line's end is caught back onto it).
    await until('C: down the junk steps', () => {
      const p = pos();
      move(0, 1, 0.6);
      return mode() === 'ground' && player().grounded && Math.abs(p[1] - 0.6) < 0.03 && p[2] > C[1] - 0.3;
    }, 8);
    stop();
    summary.stepsDown = modesSince(tS);
    note(`C: down the steps (${modesSince(tS).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    await walk([[6.05, 276], [6.2, 290], [6.3, 298]]);
    await valve('valve_a');
    await walk([[6.2, 290], [5.85, 278], [5.8, 268], [5.8, 258], [5.8, 251], [6.2, 245]]);
    await valve('valve_b');
  }
  summary.loudest = loudest(t0);
  summary.totalSec = +(now() - t0).toFixed(2);
  summary.modes = [...new Set(modesSince(t0).map((m) => m.split(':')[0]))];
  delete summary._t0;
  if (!summary.valves.valve_a || !summary.valves.valve_b) return fail(`${R}: a valve was not reached`);
  if (R === 'B' && (summary.jumps ?? []).length !== 6) return fail('B: not every jump made');
  if (R === 'C' && !summary.modes.includes('climb')) return fail('C: no climb');
  if (R === 'C' && !summary.modes.includes('balance')) return fail('C: no balance');
  note(`summary ${JSON.stringify(summary)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  delete summary._t0;
  return fail(String(e && e.message ? e.message : e));
}
