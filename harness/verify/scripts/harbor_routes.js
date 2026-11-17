// P6-021: the harbor warehouse's two routes (regions.json harbor notes, layout.ts ROUTES), one per scenario (window.__harborRoute = 'A' | 'B'),
// driven end to end with real input only. Page side: the body of an async function; the scenario runs in lockstep. Staging: Haru starts
// fresh at warehouse_floor, one dock worker walks the floor lane (aiSpawn, as M46's patrols will); after that the script drives the game
// ONLY through debug.input and reads state, events and probes.
//   A "pallets and strapping bands" (quiet, slow): round the trolley, five hops up the pallet stacks, the tarped load, a balance along each
//     strapping band, soft drops down the bales, the floor, warehouse_door.
//   B "the floodlight rail" (fast, loud steel): a sprint to the forklift, a hop onto the pallet on its forks, a pole up the lift cylinder,
//     a sprint along the rail, a sprint jump over the 1 m gap, a pole down the sprinkler riser, warehouse_door.
//   F the open floor (P6-024, the choice to prove worse): a run straight across the lit floor past the two floor staff to the door.
//   C "the container tops" (P6-024, fast, loud steel, open to every gust): out of the door, up the lashing rod, a sprint along row 1, a sprint
//     jump over the 1 m gap, along row 2, soft drops down two stacks, the open concrete, bollard b, rope b, the boat deck.
//   D "the crane base and its cable" (P6-024, hidden in the lee, slower): the lee of the shed and row 1, the crane's base, its ladder, the
//     roof, the cable to bollard a, rope a, the boat deck. C and D run in the storm with the typhoon's zones, one Kujo man on the dock's lane; a
//     real player sees the warning (the howl, the arrow): the bot reads the zone's phase the same way and braces (sneak) through each gust.
// FAILS when the route does not reach the goal, a move does not happen, the rat falls off a high part, A is noticed or loud, B or C is not
// loud, D is noticed or not hidden from the gusts, or F is not noticed.
// Quotes (summary): the time, the loudest noise (radius, surface), the worker's detections and peak meter, the moves. Shots harbor_route_<r>_*.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__harborRoute || 'A').toUpperCase();
const pre = `harbor_route_${R.toLowerCase()}`;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { route: R };
const GOAL = R === 'C' || R === 'D' ? 'kujo_boat' : 'warehouse_door';
const DOCKS = R === 'C' || R === 'D';
const P = Math.PI;
const anchor = (name) => D.region('anchorPos', { name });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const fail = (reason) => {
  const odd = D.events().filter((e) => /^(ai:state|player:mode|player:blocked|player:hurt)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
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
  for (const k of ['sneak', 'sprint', 'jump', 'interact', 'gnaw']) D.input(k, false);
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
const levelCamera = async (target = 0.15) => {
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
const modesSeen = new Map();
const modesSince = (t0) => {
  const evs = since(t0, 'player:mode');
  for (const e of evs) modesSeen.set(`${e.t}:${e.data.to}`, { t: e.t, m: `${e.data.to}:${e.data.reason}` });
  return evs.map((e) => `${e.data.to}:${e.data.reason}`);
};
const allModesSince = (t0) => {
  modesSince(t0);
  return [...modesSeen.values()].filter((x) => x.t > t0).sort((a, b) => a.t - b.t).map((x) => x.m);
};
// Noises, hurts and camera states are kept as they come (the debug log is a ring of 600; a long route overruns it).
const noises = [];
const hurts = [];
const seenEv = new Set();
const harvest = () => {
  for (const e of D.events()) {
    const k = `${e.t}:${e.type}:${JSON.stringify(e.data ?? {}).slice(0, 60)}`;
    if (seenEv.has(k)) continue;
    seenEv.add(k);
    if (e.type === 'noise:emit' && (!e.data.source || e.data.source === 'player') && e.data.kind !== 'squeak') noises.push({ t: e.t, radius: e.data.radius, surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos });
    else if (e.type === 'player:hurt') hurts.push({ t: e.t, source: e.data.source });
  }
};
const peak = { meter: 0, state: 'idle', last: {}, rank: 0, top: 'calm' };
const states = [];
const RANK = { suspicious: 1, investigate: 2, investigating: 2, search: 2, alert: 3, chase: 3 };
const sample = () => {
  for (const g of (D.region('aiState') || []).filter((x) => x && x.pos)) {
    peak.meter = Math.max(peak.meter, g.meter ?? 0);
    if (g.state && g.state !== peak.last[g.id]) {
      if (RANK[g.state]) states.push(`${now().toFixed(1)} ${g.id} ${g.state}`);
      if ((RANK[g.state] ?? 0) > peak.rank) {
        peak.rank = RANK[g.state];
        peak.top = g.state;
      }
      peak.last[g.id] = g.state;
    }
  }
  harvest();
  modesSince(now() - 3);
};
/** Steers once per render frame toward (x, z). `o`: tol, timeout (sim s), sneak, sprint, minY (fail under it), keep, mag. */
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
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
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
const path = async (pts, o = {}) => {
  for (const [i, [x, z]] of pts.entries()) await goto(x, z, { ...o, tol: i === pts.length - 1 ? (o.tol ?? 0.06) : (o.passTol ?? 0.12), keep: i < pts.length - 1 || o.keep });
};
const onTop = (h, tol = 0.04) => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
/** A hop onto a top `h` high at (tx, tz) from where the rat stands (a running jump along the line to it). */
const hop = async (label, tx, tz, h) => {
  const t0 = now();
  let jumped = -1;
  for (let i = 0; i < 600; i++) {
    sample();
    const p = pos();
    if (onTop(h, 0.03) && Math.hypot(p[0] - tx, p[2] - tz) < 0.2) break;
    move(tx - p[0], tz - p[2]);
    if (jumped < 0 && Math.hypot(p[0] - tx, p[2] - tz) < 0.38) {
      D.input('jump', true);
      jumped = now();
    } else if (jumped > 0 && now() - jumped > 0.3) D.input('jump', false);
    if (jumped > 0 && now() - jumped > 3) throw new Error(`${label}: the hop failed (${modesSince(t0).join(' ')})`);
    await S.frames(1);
  }
  D.input('jump', false);
  stop();
  if (!onTop(h, 0.03)) throw new Error(`${label}: not on the top at ${h} (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`${label}: up at ${JSON.stringify(r2(pos()))} (${modesSince(t0).join(' ')})`);
  await S.waitSim(0.15);
};
/** Walks off an edge along (dx, dz) and lands on a top at `h` (fails when it lands under `h - 0.1`). */
const dropTo = async (label, dx, dz, h, o = {}) => {
  const t0 = now();
  let left = false;
  for (let i = 0; i < 900; i++) {
    sample();
    const p = pos();
    if (!left && (mode() !== 'ground' || !player().grounded)) left = true;
    if (left && mode() === 'ground' && player().grounded && p[1] < h + 0.06) break;
    if (p[1] < h - 0.1) throw new Error(`${label}: fell past the top at ${h} (${JSON.stringify(r2(p))})`);
    D.input('sneak', !!o.sneak);
    move(dx, dz, o.mag ?? 0.7);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  if (!onTop(h, 0.04)) throw new Error(`${label}: not on the top at ${h} (${JSON.stringify(r2(pos()))} ${mode()})`);
  const land = since(t0, 'player:land').at(-1);
  note(`${label}: down at ${JSON.stringify(r2(pos()))}${land ? ` (landing ${JSON.stringify(land.data).slice(0, 80)})` : ''}`);
  await S.waitSim(0.2);
};
const loudest = (t0) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const n of noises) if (n.t > t0 && n.radius > best.radius) best = { radius: +n.radius.toFixed(3), surface: n.surface, kind: n.kind, at: n.at ? r2(n.at) : null };
  return best;
};
const WORKER = 'harbor_worker';
const STAFF = DOCKS
  ? [{ id: 'dock_kujo', archetype: 'kujo_staff', route: [{ anchor: 'lane_dock_w', wait: 2 }, { anchor: 'lane_dock_e', wait: 2 }] }]
  : [
      { id: WORKER, archetype: 'dock_worker', route: [{ anchor: 'lane_w', wait: 1.5 }, { anchor: 'lane_e', wait: 1.5 }] },
      { id: 'harbor_kujo', archetype: 'kujo_staff', route: [{ anchor: 'lane_door', wait: 1.2 }, { anchor: 'lane_s', wait: 1.2 }] },
    ];
// ---- The typhoon as a player meets it (C and D): the warning and the push are read like the howl and the arrow; the rat braces through them.
const gustNow = () => {
  const g = D.region('gusts');
  const z = g && g.zones ? g.zones[0] : null;
  return { phase: z ? z.phase : 'quiet', shelter: !!(g && g.atRat && g.atRat.shelter) };
};
const gustLog = { braced: 0, gusts: 0 };
let lastPhase = 'quiet';
/** Holds the rat braced (sneak, stick let go) while a gust is on; on a line it keeps moving on the sneak. */
const brace = async (keepMoving) => {
  let g = gustNow();
  if (g.phase !== lastPhase) {
    if (g.phase === 'gust') gustLog.gusts++;
    lastPhase = g.phase;
  }
  if (g.shelter || g.phase === 'quiet') return false;
  gustLog.braced++;
  while (g.phase !== 'quiet' && !g.shelter) {
    sample();
    D.input('sneak', true);
    D.input('sprint', false);
    if (keepMoving) keepMoving();
    else stop();
    await S.frames(1);
    g = gustNow();
    if (g.phase !== lastPhase) {
      if (g.phase === 'gust') gustLog.gusts++;
      lastPhase = g.phase;
    }
  }
  D.input('sneak', false);
  return true;
};
/**
 * P7-340: waits (braced when exposed, standing still when sheltered) until the zone is quiet. Every pass waits a frame:
 * `brace` returns at once in shelter, and the old `while (phase !== 'quiet') await brace()` then spun on microtasks only, so
 * no frame ran, the phase never changed and the page froze (harbor_route_d at rope a, about 1 run in 3 under load).
 */
const waitQuiet = async (simSec = 30) => {
  const t0 = now();
  while (gustNow().phase !== 'quiet') {
    if (now() - t0 > simSec) throw new Error(`the gust never went quiet in ${simSec} s of sim (phase ${gustNow().phase})`);
    sample();
    if (!(await brace())) {
      stop();
      await S.frames(1);
    }
  }
};
/** `goto` broken into braced steps: at a warning the rat stops, braces, then goes on. */
const gotoB = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    sample();
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.minY !== undefined && p[1] < o.minY) throw new Error(`fell at ${JSON.stringify(r2(p))} mode ${mode()} (going to ${x}, ${z})`);
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`gotoB (${x}, ${z}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
    if (!o.noBrace && (await brace())) continue;
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.3);
    move(dx, dz, o.mag ?? (d < 0.15 ? 0.6 : 1));
    await S.frames(1);
  }
  if (!o.keep) stop();
  D.input('sneak', false);
  D.input('sprint', false);
  if (!o.keep) await S.waitSim(o.settle ?? 0.12);
};
/** Up the pole at (px, pz), the stick into it; out on top. */
const climbPole = async (label, px, pz, y) => {
  const tM = now();
  for (let i = 0; i < 600 && !/climb|pole/.test(mode()); i++) {
    sample();
    move(px - pos()[0], pz - pos()[2], 0.7);
    await S.frames(1);
  }
  if (!/climb|pole/.test(mode())) throw new Error(`${label}: never took the pole (${modesSince(tM).join(' ')}) at ${r2(pos())}`);
  for (let i = 0; i < 1800; i++) {
    sample();
    if (mode() === 'ground' && player().grounded && pos()[1] > y) break;
    D.input('move', [0, 1]);
    await S.frames(1);
  }
  stop();
  if (!(pos()[1] > y)) throw new Error(`${label}: not up the pole (${modesSince(tM).join(' ')}) at ${r2(pos())}`);
  note(`${label}: up in ${(now() - tM).toFixed(2)} s (${modesSince(tM).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
  await S.waitSim(0.15);
};
/** Along a balance line from where the rat stands, the stick toward (tx, tz), until it stands on a floor past `doneY` (up) or `doneY` from above. */
const alongLine = async (label, tx, tz, done, o = {}) => {
  const t0 = now();
  let on = false;
  for (let i = 0; i < 9000; i++) {
    sample();
    const p = pos();
    if (mode() === 'balance') on = true;
    if (on && mode() === 'ground' && player().grounded && done(p)) break;
    if (on && mode() === 'air' && p[1] < (o.minY ?? -9)) throw new Error(`${label}: fell off the line at ${JSON.stringify(r2(p))} (${modesSince(t0).join(' ')})`);
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`${label}: timed out at ${JSON.stringify(r2(p))} ${mode()}`);
    if (o.brace) {
      const steer = () => move(tx - pos()[0], tz - pos()[2], 0.8);
      if (await brace(steer)) continue;
    }
    D.input('sneak', !!o.sneak);
    move(tx - p[0], tz - p[2], 0.9);
    await S.frames(1);
  }
  D.input('sneak', false);
  stop();
  if (!on) throw new Error(`${label}: never on the line (${modesSince(t0).join(' ')})`);
  const sec = +(now() - t0).toFixed(2);
  note(`${label}: done in ${sec} s at ${JSON.stringify(r2(pos()))}`);
  await S.waitSim(0.12);
  return sec;
};

try {
  if (D.state().region !== 'harbor') return fail('region is not harbor');
  D.ui('setting', { path: 'access.subtitles', value: false });
  clear();
  await S.freshStart(DOCKS ? 'warehouse_door' : 'warehouse_floor', 0.5);
  // The staff walk their lanes (staging, as M46's patrols will, layout `HARBOR_STAFF`): the routes' listeners and eyes.
  for (const spec of STAFF) if (!D.region('aiSpawn', { spec })) return fail(`${spec.id} did not spawn`);
  D.region('aiCones', { on: false });
  if (DOCKS) D.region('gusts', { seek: 'quiet' });
  const t0 = now();
  await turnTo(DOCKS ? 0 : P / 2);
  await levelCamera(0.15);
  await S.shot(`${pre}_1`);
  if (R === 'C') {
    // ---- East along the shed, up the lashing rod onto the tops.
    await gotoB(24.8, 18.6, { sprint: true, keep: true, tol: 0.2 });
    await gotoB(28.4, 19.3, { sprint: true, tol: 0.05 });
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_rod`);
    await climbPole('C: the lashing rod', 28.4, 19.525, 2.5);
    await turnTo(P / 2);
    await levelCamera(0.2);
    await S.shot(`${pre}_tops`);
    // ---- A sprint along row 1 to the gap, a sprint jump over it.
    await gotoB(28.6, 20.8, { tol: 0.1, minY: 2.5 });
    await gotoB(36.6, 20.8, { sprint: true, keep: true, tol: 0.12, minY: 2.5 });
    await S.shot(`${pre}_row_1`);
    // The run up: no bracing inside the jump's last metres, the wait is before it.
    await waitQuiet();
    const tG = now();
    let air = 0;
    for (let i = 0; i < 900; i++) {
      sample();
      const p = pos();
      if (p[1] < 2.45) return fail(`C: fell at the gap ${r2(p)} (${modesSince(tG).join(' ')})`);
      if (p[0] > 40.3 && mode() === 'ground' && player().grounded) break;
      D.input('sprint', true);
      move(1, (20.8 - p[2]) * 5, 1);
      if (air === 0 && p[0] > 39.1) {
        D.input('jump', true);
        air = now();
      } else if (air && now() - air > 0.3) D.input('jump', false);
      await S.frames(1);
    }
    D.input('jump', false);
    D.input('sprint', false);
    note(`C: over the gap (${modesSince(tG).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    await gotoB(47.8, 20.8, { sprint: true, keep: true, tol: 0.15, minY: 2.5 });
    await gotoB(47.8, 21.92, { tol: 0.04, sneak: true, minY: 2.5 });
    await S.shot(`${pre}_row_2_end`);
    await dropTo('C: the high stack', 0, 1, 1.733, { sneak: true, mag: 0.5 });
    await goto(47.8, 22.96, { tol: 0.04, sneak: true, minY: 1.6 });
    await dropTo('C: the low stack', 0, 1, 0.867, { sneak: true, mag: 0.5 });
    await goto(47.8, 23.96, { tol: 0.04, sneak: true, minY: 0.8 });
    await dropTo('C: the floor', 0, 1, 0, { sneak: true, mag: 0.5 });
    await gotoB(47.8, 25.42, { sprint: true, tol: 0.06 });
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_bollard`);
    await waitQuiet();
    await hop('C: the bollard', 47.8, 25.95, 0.4);
    await turnTo(-0.66);
    await levelCamera(0.28);
    await S.shot(`${pre}_rope_foot`);
    const rs = await alongLine('C: rope b', 45.9, 28.4, (p) => p[1] > 1.4, { brace: true, minY: 0.3 });
    summary.rope = rs;
    await S.shot(`${pre}_rail`);
    if (Math.abs(pos()[1] - 1.9) < 0.05) await dropTo('C: the deck', -1, 1, 1.48, { sneak: true, mag: 0.5 });
    await goto(44.1, 29.4, { tol: 0.1, minY: 1.4 });
  } else if (R === 'D') {
    // ---- The lee of the shed, round row 1's west end, along its north face.
    await path([[24.8, 18.6], [26.3, 21.8], [26.6, 22.6], [30.5, 22.5], [30.75, 24.1]], { sneak: true, passTol: 0.15, tol: 0.08, timeout: 60 });
    await turnTo(P / 2);
    await levelCamera(0.18);
    await S.shot(`${pre}_base`);
    await hop('D: the crane base', 31.56, 24.1, 0.42);
    await goto(31.96, 24.1, { tol: 0.03, sneak: true, minY: 0.3 });
    await S.shot(`${pre}_ladder`);
    await climbPole('D: the ladder', 32.125, 24.1, 1.8);
    await turnTo(P / 2);
    await levelCamera(0.25);
    await S.shot(`${pre}_roof`);
    await path([[35.2, 24.1], [35.8, 24.6]], { sneak: true, passTol: 0.12, tol: 0.05, minY: 1.8, timeout: 40 });
    await turnTo(1.2);
    await levelCamera(0.3);
    await S.shot(`${pre}_cable`);
    summary.cable = await alongLine('D: the cable', 40.2, 25.95, (p) => p[1] < 0.5, { sneak: true, minY: 0.1, timeout: 40 });
    await goto(40.2, 25.95, { tol: 0.05, sneak: true, minY: 0.3, timeout: 5 }).catch(() => null);
    await turnTo(0.66);
    await levelCamera(0.28);
    await S.shot(`${pre}_rope_foot`);
    await waitQuiet();
    summary.rope = await alongLine('D: rope a', 42.1, 28.4, (p) => p[1] > 1.4, { sneak: true, minY: 0.3 });
    await S.shot(`${pre}_rail`);
    if (Math.abs(pos()[1] - 1.9) < 0.05) await dropTo('D: the deck', 1, 1, 1.48, { sneak: true, mag: 0.5 });
    await goto(44.1, 29.4, { tol: 0.1, minY: 1.4, sneak: true });
  } else if (R === 'F') {
    // ---- Straight across the lit floor, past both men.
    await path([[14.8, 12.8], [22.4, 15.0], [24.8, 17.7]], { sprint: true, passTol: 0.25, tol: 0.15, timeout: 30 });
  } else if (R === 'A') {
    // ---- Round the trolley to the stair's foot.
    await path([[12.4, 7.2], [14.0, 6.5], [14.62, 6.5]], { sneak: true, passTol: 0.15, tol: 0.08 });
    await turnTo(P / 2);
    await levelCamera(0.18);
    await S.shot(`${pre}_stair`);
    // ---- Five hops up the pallet stacks, one onto the tarped load.
    for (let i = 0; i < 5; i++) await hop(`A: stack ${i + 1}`, 15.25 + i, 6.5, +(0.4 * (i + 1)).toFixed(3));
    await S.shot(`${pre}_stair_top`);
    await hop('A: the load', 20.25, 6.5, 2.0);
    // ---- East along the first band (balance).
    await goto(21.12, 6.5, { tol: 0.04, sneak: true, minY: 1.9 });
    await S.shot(`${pre}_load_w`);
    const tE = now();
    let onE = false;
    let shotE = false;
    for (let i = 0; i < 6000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onE = true;
      if (onE && mode() === 'ground' && player().grounded && p[0] > 25.45) break;
      if (p[1] < 1.8) return fail(`A: fell off the first band (${modesSince(tE).join(' ')})`);
      if (onE && !shotE && p[0] > 23) {
        shotE = true;
        await S.shot(`${pre}_band_e`);
      }
      D.input('sneak', true);
      move(1, (6.5 - p[2]) * 4, 0.8);
      await S.frames(1);
    }
    D.input('sneak', false);
    stop();
    if (!onE) return fail(`A: never on the first band (${modesSince(tE).join(' ')})`);
    note(`A: over the first band in ${(now() - tE).toFixed(2)} s`);
    await goto(26.0, 6.5, { tol: 0.05, sneak: true, minY: 1.9 });
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_load_e`);
    // ---- North along the second.
    await goto(26.0, 7.02, { tol: 0.04, sneak: true, minY: 1.9 });
    const tN = now();
    let onN = false;
    let shotN = false;
    for (let i = 0; i < 6000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onN = true;
      if (onN && mode() === 'ground' && player().grounded && p[2] > 11.15) break;
      if (p[1] < 1.8) return fail(`A: fell off the second band (${modesSince(tN).join(' ')})`);
      if (onN && !shotN && p[2] > 9) {
        shotN = true;
        await S.shot(`${pre}_band_n`);
      }
      D.input('sneak', true);
      move((26.0 - p[0]) * 4, 1, 0.8);
      await S.frames(1);
    }
    D.input('sneak', false);
    stop();
    if (!onN) return fail(`A: never on the second band (${modesSince(tN).join(' ')})`);
    note(`A: over the second band in ${(now() - tN).toFixed(2)} s`);
    await goto(26.0, 11.9, { tol: 0.05, sneak: true, minY: 1.9 });
    await S.shot(`${pre}_load_n`);
    // ---- Soft drops down the bales, the floor, the door.
    await goto(26.0, 12.22, { tol: 0.04, sneak: true, minY: 1.9 });
    await dropTo('A: the high bale', 0, 1, 1.2, { sneak: true, mag: 0.5 });
    await goto(26.0, 13.22, { tol: 0.04, sneak: true, minY: 1.1 });
    await dropTo('A: the low bale', 0, 1, 0.6, { sneak: true, mag: 0.5 });
    await goto(26.0, 14.22, { tol: 0.04, sneak: true, minY: 0.5 });
    await dropTo('A: the floor', 0, 1, 0, { sneak: true, mag: 0.5 });
    await path([[25.4, 16.0], [24.8, 17.7]], { sneak: true, passTol: 0.15, tol: 0.1 });
  } else {
    // ---- A sprint north to the forklift, a hop onto the pallet on its forks.
    await path([[12.4, 12.0], [13.1, 15.0], [13.1, 15.72]], { sprint: true, passTol: 0.2, tol: 0.08 });
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_forks`);
    await hop('B: the forks', 13.1, 16.34, 0.293);
    await goto(12.62, 16.6, { tol: 0.03, mag: 0.6, minY: 0.2 });
    await turnTo(-P / 2);
    await levelCamera(0.25);
    await S.shot(`${pre}_mast`);
    // ---- Up the lift cylinder (a pole): the stick pushed into it, then up to the rail.
    const tM = now();
    for (let i = 0; i < 600 && !/climb|pole/.test(mode()); i++) {
      sample();
      move(-1, 0, 0.7);
      await S.frames(1);
    }
    if (!/climb|pole/.test(mode())) return fail(`B: never took the cylinder (${modesSince(tM).join(' ')}) at ${r2(pos())}`);
    let shotM = false;
    for (let i = 0; i < 1800; i++) {
      sample();
      if (mode() === 'ground' && player().grounded && pos()[1] > 3.0) break;
      D.input('move', [0, 1]);
      if (!shotM && pos()[1] > 1.7) {
        shotM = true;
        await S.shot(`${pre}_climb`);
      }
      await S.frames(1);
    }
    stop();
    if (!(pos()[1] > 3.0)) return fail(`B: not up the cylinder (${modesSince(tM).join(' ')}) at ${r2(pos())}`);
    note(`B: up the cylinder in ${(now() - tM).toFixed(2)} s (${modesSince(tM).join(' ')})`);
    await S.waitSim(0.2);
    await turnTo(P / 2);
    await levelCamera(0.25);
    await S.shot(`${pre}_rail`);
    // ---- A sprint along the steel, a sprint jump over the gap, on to its end.
    await goto(15.2, 16.6, { sprint: true, keep: true, tol: 0.1, minY: 3.0, timeout: 12 });
    const tG = now();
    let air = false;
    for (let i = 0; i < 900; i++) {
      sample();
      const p = pos();
      if (p[1] < 2.9) return fail(`B: fell at the gap ${r2(p)} (${modesSince(tG).join(' ')})`);
      if (p[0] > 18.42 && mode() === 'ground' && player().grounded) break;
      D.input('sprint', true);
      move(1, (16.6 - p[2]) * 5, 1);
      if (air === false && p[0] > 17.27) {
        D.input('jump', true);
        air = now();
      } else if (air && now() - air > 0.3) D.input('jump', false);
      await S.frames(1);
    }
    D.input('jump', false);
    D.input('sprint', false);
    if (!(pos()[0] > 18.4)) return fail(`B: not over the gap ${r2(pos())}`);
    note(`B: over the gap (${modesSince(tG).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    await goto(21.9, 16.6, { sprint: true, keep: true, tol: 0.1, minY: 3.0, timeout: 12 });
    await goto(22.43, 16.6, { tol: 0.03, sneak: true, minY: 3.0, timeout: 12 });
    await S.shot(`${pre}_rail_end`);
    // ---- Onto the riser (sneak into it), down it, off its foot south.
    const tH = now();
    for (let i = 0; i < 600 && !/climb|pole/.test(mode()); i++) {
      sample();
      D.input('sneak', true);
      move(1, 0, 0.5);
      await S.frames(1);
    }
    D.input('sneak', false);
    if (!/climb|pole/.test(mode())) return fail(`B: never took the riser (${modesSince(tH).join(' ')}) at ${r2(pos())}`);
    for (let i = 0; i < 1800; i++) {
      sample();
      if (mode() === 'ground' && player().grounded && pos()[1] < 0.05) break;
      D.input('move', [0, -1]);
      await S.frames(1);
    }
    stop();
    if (!(pos()[1] < 0.05)) return fail(`B: not down the riser (${modesSince(tH).join(' ')}) at ${r2(pos())}`);
    note(`B: down the riser in ${(now() - tH).toFixed(2)} s (${modesSince(tH).join(' ')})`);
    await goto(22.6, 16.2, { tol: 0.1 });
    await path([[23.9, 16.6], [24.8, 17.7]], { sprint: true, passTol: 0.2, tol: 0.1 });
  }
  const door = anchor(GOAL);
  sample();
  if (Math.hypot(pos()[0] - door[0], pos()[2] - door[2]) > 0.3) return fail(`not at the door: ${r2(pos())}`);
  const sec = +(now() - t0).toFixed(2);
  await turnTo(0);
  await levelCamera(0.12);
  await S.shot(`${pre}_end`);
  if (DOCKS) {
    summary.gusts = gustLog;
    summary.deck = +pos()[1].toFixed(3);
  }
  summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
  summary.time = sec;
  summary.loudest = loudest(t0);
  const hisState = (D.region('aiState') || []).find((g) => g.id === WORKER);
  summary.detections = states.length;
  summary.states = states;
  summary.peakMeter = +peak.meter.toFixed(3);
  summary.topState = peak.top;
  summary.worker = hisState ? { state: hisState.state, pos: hisState.pos ? r2(hisState.pos) : null } : null;
  if (DOCKS) {
    if (Math.abs(pos()[1] - 1.48) > 0.05) return fail(`not on the boat deck: ${r2(pos())}`);
    if (!summary.modes.includes('balance')) return fail(`no rope (modes ${summary.modes.join(' ')})`);
    if (!summary.modes.some((m) => /climb|pole/.test(m))) return fail(`no pole (modes ${summary.modes.join(' ')})`);
  }
  if (R === 'C') {
    if (summary.loudest.radius < 2) return fail(`C: quieter than steel tops should be: ${JSON.stringify(summary.loudest)}`);
  } else if (R === 'D') {
    if (states.length > 0) return fail(`D: noticed: ${states.join(', ')}`);
    if (summary.loudest.radius > 1.5) return fail(`D: too loud for the hidden route: ${JSON.stringify(summary.loudest)}`);
  } else if (R === 'F') {
    if (peak.rank < 3) return fail(`F: no alert on a rat running the open floor (top state ${peak.top}, peak meter ${summary.peakMeter})`);
  } else if (R === 'A') {
    if (!summary.modes.includes('balance')) return fail(`A: no balance (modes ${summary.modes.join(' ')})`);
    if (states.length > 0) return fail(`A: the worker noticed: ${states.join(', ')}`);
    if (summary.loudest.radius > 1.5) return fail(`A: too loud for the quiet route: ${JSON.stringify(summary.loudest)}`);
  } else {
    if (!summary.modes.some((m) => /climb|pole/.test(m))) return fail(`B: no pole (modes ${summary.modes.join(' ')})`);
    if (summary.loudest.radius < 2) return fail(`B: quieter than a steel rail should be: ${JSON.stringify(summary.loudest)}`);
    if (peak.rank >= 3) return fail(`B: an alert (${states.join(', ')}): the rail must beat the open floor`);
  }
  note(`summary ${JSON.stringify(summary)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
