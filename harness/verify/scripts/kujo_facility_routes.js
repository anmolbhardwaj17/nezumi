// P6-015: the Kujo facility's two routes (regions.json kujo_facility notes, layout.ts ROUTES), one per scenario
// (window.__kujoRoute = 'A' | 'B'), driven end to end with real input only. Page side: the body of an async function; the
// scenario runs in lockstep. Staging: Haru starts fresh at vent_route (on the trunk's top by the roof stack) with the three
// cameras live and the gas chambers cycling (no staff yet: M43 places them); after that the script drives the game ONLY
// through debug.input and reads state, events and probes (region('cctv'), region('gasCycle')).
//   A "ducts and cable trays" (hidden, quiet, slow): sneak east along the trunk, the lab wall's fire collar (a squeeze), on over
//     the corridor, through the cage room wall onto the fan box, the north tray's cable bundle (balance), the junction box, the
//     east tray (balance) off its end onto R3's wire tops (a drop), along them, off R3's east end (a drop), round Tetsu's table
//     in the east camera's blind ring to tetsu_cage.
//   B "the cage rack run" (fast, loud, seen): walk the trunk to the branch, off its open end onto the reagent shelf (a drop), the
//     bench (a drop: lab_bench), the floor, a sprint to the south chamber's mouth, waiting for its safe phase, a sprint through
//     it, the cage room, hops onto the crates and R2a's wire tops, a sprint along them and a sprint jump over the cross aisle
//     onto R2b, the wash hose down past its end (a pole), north to tetsu_cage.
//   P6-020, from cage_north to the roll door, in the night storm:
//   C "over the office" (hidden, slow): under R4 to the crates, hops up onto R4's tops, a hop onto the cable drum, a balance west
//     along the tray through the wall onto the monitor stand, a pole down its post, the floor slot (a squeeze), the hall's west side.
//   D "the conveyor rails" (fast, loud steel): hops onto the belt and its guard rail, a sprint along the steel through the curtain
//     past cam_hall, a drop off its end, the roll door.
//   E "the escort route": the prisoner line freed in the north aisle, called with a squeak, Haru hops on the belt and rides it, off
//     its end, on over the dock line to dock_lip: all eight board and leave the belt (prisoners:ride), never lost or blocked, none
//     left on the belt, no pole, line or cord asked of them.
// FAILS when the route does not reach tetsu_cage, a move of the route does not happen (A: squeeze, balance; B: the drops onto
// the shelf and the bench, the hops, the jump across the aisle, the hose climb), the rat falls off a high part, A is seen by
// a camera (any camera going suspicious or more), or B takes gas (a gas pip). Quotes (summary): the time, the loudest noise
// (radius, surface, where), the camera detections and peak meters, the moves, B's wait for the safe phase.
// Shots: kujo_route_<r>_<n> and _end (rat height).
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__kujoRoute || 'A').toUpperCase();
const pre = `kujo_route_${R.toLowerCase()}`;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { route: R };
const PART2 = R === 'C' || R === 'D' || R === 'E';
const GOAL = R === 'E' ? 'dock_lip' : PART2 ? 'loading_dock' : 'tetsu_cage';
const P = Math.PI;
const anchor = (name) => D.region('anchorPos', { name });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const cams = () => {
  const c = D.region('cctv') || [];
  return Array.isArray(c) ? c : [c];
};
const fail = (reason) => {
  const odd = D.events().filter((e) => /^(ai:camera|player:mode|player:blocked|player:hurt|squeeze|gas:phase)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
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
const meters = {};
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
const camStates = [];
const seenEv = new Set();
const harvest = () => {
  for (const e of D.events()) {
    const k = `${e.t}:${e.type}:${JSON.stringify(e.data ?? {}).slice(0, 60)}`;
    if (seenEv.has(k)) continue;
    seenEv.add(k);
    if (e.type === 'noise:emit' && (!e.data.source || e.data.source === 'player') && e.data.kind !== 'squeak') noises.push({ t: e.t, radius: e.data.radius, surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos });
    else if (e.type === 'player:hurt') hurts.push({ t: e.t, source: e.data.source });
    else if (e.type === 'ai:camera' && e.data.phase === 'state') camStates.push({ t: e.t, id: e.data.id, from: e.data.from, to: e.data.to });
  }
};
const staffPeak = {};
const sample = () => {
  for (const c of cams()) meters[c.id] = Math.max(meters[c.id] ?? 0, c.meter ?? 0);
  // P6-017 (window.__kujoMission): the run plays in M43: the staff's top meter on this route.
  if (window.__kujoMission) for (const g of (D.region('aiState') || []).filter((x) => x && x.pos)) staffPeak[g.id] = Math.max(staffPeak[g.id] ?? 0, g.meter ?? 0);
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
/** Pushes into a squeeze mouth along (dx, dz) until the crawl, then on until `done` (standing past the far mouth). */
const squeezeThrough = async (label, dx, dz, done) => {
  const t0 = now();
  for (let i = 0; i < 600 && mode() !== 'squeeze'; i++) {
    sample();
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  if (mode() !== 'squeeze') throw new Error(`never squeezed into ${label} (${JSON.stringify(r2(pos()))} ${mode()})`);
  for (let i = 0; i < 4000 && !(mode() === 'ground' && done(pos())); i++) {
    sample();
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  stop();
  if (!done(pos())) throw new Error(`stuck in ${label} (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`through ${label} in ${(now() - t0).toFixed(2)} s at ${JSON.stringify(r2(pos()))}`);
  await S.waitSim(0.2);
};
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
const detections = (t0) => camStates.filter((e) => e.t > t0 && ['suspicious', 'investigating', 'alert'].includes(e.to)).map((e) => `${(e.t - t0).toFixed(1)} ${e.id} ${e.from}>${e.to}`);
const loudest = (t0) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const n of noises) if (n.t > t0 && n.radius > best.radius) best = { radius: +n.radius.toFixed(3), surface: n.surface, kind: n.kind, at: n.at ? r2(n.at) : null };
  return best;
};
const toTetsu = async (pts, o) => {
  const tc = anchor('tetsu_cage');
  // P6-017: in M43 the mission's crate stands by the table; its step ends within 0.7 m of tetsu_cage.
  if (window.__kujoMission) {
    await path(pts.slice(0, -1), { passTol: 0.1, tol: 0.08, ...o });
    await until('the find Tetsu step done', () => D.mission('state').done.includes('m43_tetsu') || (move(tc[0] - pos()[0], tc[2] - pos()[2], 0.8), false), 12);
    stop();
    return;
  }
  await path([...pts, [tc[0], tc[2]]], { passTol: 0.1, tol: 0.05, ...o });
  await turnTo(P / 2);
  await levelCamera(0.15);
  await S.shot(`${pre}_end`);
};

try {
  if (D.state().region !== 'kujo_facility') return fail('region is not kujo_facility');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  if (window.__kujoMission) {
    // P6-017: M43 itself: the steps run as the rat moves, the staff are live. Karasu's brief skipped (staging).
    D.mission('skipDialogue');
    await until('the duct step', () => {
      D.mission('skipDialogue');
      return D.mission('state').objective?.id === 'm43_duct';
    }, 30);
  } else await S.freshStart(PART2 ? 'cage_north' : 'vent_route', 0.5);
  D.region('aiCones', { on: false });
  const t0 = now();
  summary.cameras = cams().map((c) => `${c.id}:${c.state}`);
  if (cams().length !== 4) return fail(`expected 4 cameras, got ${cams().length}`);
  await turnTo(P / 2);
  await levelCamera(0.25);
  await S.shot(`${pre}_1`);
  if (R === 'C') {
    // ---- Close under R4 to the crates, up them onto its tops, along to the drum, up onto it.
    await path([[17.9, 9.5], [19.3, 9.58]], { passTol: 0.1, tol: 0.05, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.15);
    await S.shot(`${pre}_crates`);
    await hop('C: the low crate', 19.85, 9.58, 0.4);
    await hop('C: the high crate', 19.85, 10.02, 0.8);
    await hop("C: R4's tops", 19.85, 10.55, 1.2);
    await goto(18.9, 10.55, { tol: 0.05, sneak: true, minY: 1.1 });
    await turnTo(-P / 2);
    await levelCamera(0.2);
    await S.shot(`${pre}_r4`);
    await hop('C: the cable drum', 18.42, 10.55, 1.58);
    await S.shot(`${pre}_drum`);
    // ---- West along the tray's bundle (balance), over the belt's head, through the wall onto the stand's shelf.
    const tW = now();
    let onW = false;
    let shotW = false;
    for (let i = 0; i < 6000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onW = true;
      if (onW && mode() === 'ground' && player().grounded && p[0] < 14.92) break;
      if (p[1] < 1.3) return fail(`C: fell off the west tray (${modesSince(tW).join(' ')})`);
      if (onW && !shotW && p[0] < 16.4) {
        shotW = true;
        await S.shot(`${pre}_tray`);
      }
      D.input('sneak', true);
      move(-1, (10.55 - p[2]) * 4, 0.8);
      await S.frames(1);
    }
    stop();
    D.input('sneak', false);
    if (!onW) return fail(`C: never on the west tray (${modesSince(tW).join(' ')})`);
    await goto(14.56, 10.55, { tol: 0.03, sneak: true, minY: 1.5 });
    note(`C: on the stand (${modesSince(tW).join(' ')})`);
    await turnTo(-P / 2);
    await levelCamera(0.3);
    await S.shot(`${pre}_stand`);
    // ---- Onto the post (sneak into it), down it, off its foot south (never into it).
    const tH = now();
    for (let i = 0; i < 600 && !/climb|pole/.test(mode()); i++) {
      sample();
      D.input('sneak', true);
      move(-1, 0, 0.5);
      await S.frames(1);
    }
    D.input('sneak', false);
    if (!/climb|pole/.test(mode())) return fail(`C: never took the post (${modesSince(tH).join(' ')})`);
    for (let i = 0; i < 1200; i++) {
      sample();
      if (mode() === 'ground' && player().grounded && pos()[1] < 0.05) break;
      D.input('move', [0, -1]);
      await S.frames(1);
    }
    stop();
    if (!(pos()[1] < 0.05)) return fail(`C: not down the post (${modesSince(tH).join(' ')})`);
    note(`C: down the post in ${(now() - tH).toFixed(2)} s (${modesSince(tH).join(' ')})`);
    await S.waitSim(0.2);
    await turnTo(0);
    await path([[14.46, 10.12], [13.6, 10.4], [13.6, 10.8]], { passTol: 0.1, tol: 0.05, sneak: true });
    await levelCamera(0.1);
    await S.shot(`${pre}_office`);
    await squeezeThrough('the floor slot', 0, 1, (p) => p[2] > 11.3);
    await S.shot(`${pre}_slot`);
    const dockC = anchor('loading_dock');
    await path([[14.5, 12.0], [14.5, 17.8], [dockC[0], dockC[2]]], { passTol: 0.15, tol: 0.08, sneak: true });
    await turnTo(0);
    await levelCamera(0.12);
    await S.shot(`${pre}_end`);
    summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
    for (const k of ['squeeze', 'balance']) if (!summary.modes.includes(k)) return fail(`C: no ${k} (modes ${summary.modes.join(' ')})`);
    if (!summary.modes.some((m) => /climb|pole/.test(m))) return fail(`C: no pole (modes ${summary.modes.join(' ')})`);
  } else if (R === 'D') {
    // ---- Sprint to the belt's head, a hop on, a hop on the guard, a sprint up the steel, a drop off its end, the door.
    const bh = anchor('belt_head');
    await goto(bh[0], bh[2], { tol: 0.06, sprint: true });
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_head`);
    await hop('D: the belt', 17.2, 9.95, 0.16);
    await hop('D: the guard rail', 17.54, 10.4, 0.56);
    await S.shot(`${pre}_guard`);
    const tR = now();
    let shotC = false;
    let shotH = false;
    for (let i = 0; i < 3000; i++) {
      sample();
      const p = pos();
      if (p[2] > 15.92) break;
      if (p[1] < 0.45) return fail(`D: fell off the guard at ${JSON.stringify(r2(p))} (${modesSince(tR).join(' ')})`);
      if (!shotC && p[2] > 10.7) {
        shotC = true;
        await S.shot(`${pre}_curtain`);
      }
      if (!shotH && p[2] > 13.0) {
        shotH = true;
        await S.shot(`${pre}_rail`);
      }
      D.input('sprint', true);
      move((17.54 - p[0]) * 3, 1);
      await S.frames(1);
    }
    D.input('sprint', false);
    summary.railSec = +(now() - tR).toFixed(2);
    await dropTo('D: off the guard', 0, 1, 0, {});
    const dockD = anchor('loading_dock');
    await path([[17.54, 16.8], [dockD[0], dockD[2]]], { passTol: 0.15, tol: 0.08, sprint: true });
    await turnTo(0);
    await levelCamera(0.12);
    await S.shot(`${pre}_end`);
    summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
  } else if (R === 'E') {
    // ---- The line: freed in the aisle, called, led onto the belt, carried through the curtain, off its end, out to the lip.
    const line = () => D.region('prisoners');
    const l0 = D.region('prisoners', { op: 'spawn', caged: true });
    if (!l0 || l0.pups.length !== 8) return fail(`no line of eight: ${JSON.stringify(l0)}`);
    if (!D.region('kujoPrisoners', {}).culled && D.region('kujoPrisoners', {}).prisoners[0].shown) return fail('the caged props are still shown beside the line');
    D.region('prisoners', { op: 'free' });
    await S.waitSim(0.4);
    await S.press('squeak');
    await until('all eight called', () => line().counts.with === 8, 12);
    await S.shot(`${pre}_line`);
    const watch = {};
    const see = () => {
      for (const q of line().pups) {
        const w = (watch[q.id] ??= { verbs: [], maxY: -9, minZ: q.pos[2] });
        if (w.verbs[w.verbs.length - 1] !== q.verb) w.verbs.push(q.verb);
        // The height it stands at: a hop's arc over the belt's end is not a height it has to reach.
        if (q.verb !== 'jump') w.maxY = Math.max(w.maxY, q.pos[1]);
        if (q.blockedBy && q.blockedBy.length > 0) w.blocked = q.blockedBy;
      }
    };
    const walk = async (x, z, o = {}) => {
      for (let i = 0; i < 4000; i++) {
        sample();
        see();
        const p = pos();
        if (Math.hypot(x - p[0], z - p[2]) <= (o.tol ?? 0.1)) break;
        move(x - p[0], z - p[2], o.mag ?? 0.7);
        await S.frames(1);
      }
      stop();
    };
    // A running hop onto the belt's end, from well back: from a stand at its end the jump comes out as a pull up over the edge (climb),
    // and the line cannot follow a climb (it waits there, blocked, until she comes back).
    await walk(17.2, 9.05, { tol: 0.06 });
    await turnTo(0);
    await levelCamera(0.2);
    const tE = now();
    const r0 = now();
    let boarded = false;
    for (let i = 0; i < 180 && !boarded; i++) {
      sample();
      see();
      const p = pos();
      move(17.2 - p[0], 1);
      D.input('jump', p[2] > 9.24 && i < 90);
      await S.frames(1);
      boarded = since(r0, 'belt:ride').some((e) => e.data.phase === 'board');
    }
    D.input('jump', false);
    stop();
    if (!boarded) return fail(`E: never boarded (${modesSince(r0).join(' ')})`);
    note(`E: on the belt at ${JSON.stringify(r2(pos()))} (${modesSince(r0).join(' ')})`);
    // She stands and rides: the belt carries her through the curtain, the line boards behind her.
    await until('Haru past the curtain', () => (sample(), see(), pos()[2] > 11.6), 12);
    await S.shot(`${pre}_ride`);
    await until('Haru at the belt end', () => (sample(), see(), pos()[2] > 15.9), 20);
    summary.rideSec = +(now() - tE).toFixed(2);
    await walk(17.2, 16.8, { tol: 0.08 });
    await S.shot(`${pre}_off`);
    const dockE = anchor('loading_dock');
    await walk(dockE[0], dockE[2], { tol: 0.1 });
    await S.shot(`${pre}_dock`);
    const lip = anchor('dock_lip');
    await walk(lip[0], lip[2], { tol: 0.08 });
    await S.until('the whole line off the belt', () => (see(), line().pups.every((q) => q.pos[2] > 16.45 && q.pos[1] < 0.1)), 40, { ctx: () => line().pups.map((q) => `${q.id} ${q.state}/${q.follower} ${q.verb} ${JSON.stringify(r2(q.pos))} gap ${q.gap} ${(q.blockedBy || []).join('|')}`).join('; ') });
    await S.waitSim(1.5);
    see();
    await turnTo(P);
    await levelCamera(0.2);
    await S.shot(`${pre}_end`);
    const rides = since(r0, 'prisoners:ride').map((e) => `${e.data.id}:${e.data.phase ?? e.data.ride ?? ''}`);
    const end = line();
    summary.counts = end.counts;
    summary.rides = rides.length;
    summary.tailZ = +Math.min(...end.pups.map((q) => q.pos[2])).toFixed(2);
    summary.verbs = Object.fromEntries(Object.entries(watch).map(([k, v]) => [k, v.verbs.join('>')]));
    const blocked = Object.entries(watch).filter(([, v]) => v.blocked).map(([k, v]) => `${k} ${v.blocked}`);
    if (blocked.length > 0) return fail(`E: blocked: ${blocked.join('; ')}`);
    if (end.counts.line !== 8) return fail(`E: the line is ${end.counts.line} of 8`);
    if (end.pups.some((q) => q.pos[2] < 16.45)) return fail(`E: a rat left on or short of the belt's end: ${end.pups.map((q) => q.pos[2].toFixed(2)).join(' ')}`);
    const up = Object.entries(watch).filter(([, v]) => v.maxY > 0.25).map(([k, v]) => `${k} ${v.maxY}`);
    if (up.length > 0) return fail(`E: a rat over 0.25 m: ${up.join('; ')}`);
    const asked = Object.entries(watch).filter(([, v]) => v.verbs.some((x) => /climb|balance|swing|hang/.test(x))).map(([k]) => k);
    if (asked.length > 0) return fail(`E: asked to climb or balance: ${asked.join(' ')}`);
    summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
  } else if (R === 'A') {
    // ---- East along the trunk (sneak), the fire collar, on over the corridor.
    await path([[4.6, 4.5], [8.85, 4.5]], { passTol: 0.1, tol: 0.05, sneak: true, minY: 3.2 });
    await S.shot(`${pre}_collar`);
    await squeezeThrough('the fire collar', 1, 0, (p) => p[0] > 9.2);
    await goto(11.5, 4.5, { tol: 0.06, sneak: true, minY: 3.2 });
    await turnTo(P / 2 - 0.25);
    await levelCamera(0.45);
    await S.shot(`${pre}_2`);
    await path([[14.6, 4.5], [15.6, 4.5], [16.0, 4.5], [16.0, 4.85]], { passTol: 0.1, tol: 0.04, sneak: true, minY: 3.2 });
    await turnTo(0);
    await levelCamera(0.3);
    await S.shot(`${pre}_3`);
    // ---- North along the tray's cable bundle (balance) onto the junction box.
    const tB = now();
    let onLine = false;
    for (let i = 0; i < 3000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onLine = true;
      if (onLine && mode() === 'ground' && p[2] > 6.55) break;
      if (p[1] < 3.2) return fail(`A: fell off the north tray (${modesSince(tB).join(' ')})`);
      D.input('sneak', true);
      move((16.0 - p[0]) * 4, 1, 0.8);
      await S.frames(1);
    }
    stop();
    if (!onLine) return fail(`A: never on the north tray (${modesSince(tB).join(' ')})`);
    await goto(16.0, 6.65, { tol: 0.04, sneak: true, minY: 3.2 });
    note(`A: on the junction box (${modesSince(tB).join(' ')})`);
    await turnTo(P / 2);
    await levelCamera(0.35);
    await S.shot(`${pre}_jbox`);
    // ---- East along the next tray (balance), off its end onto R3's tops (a drop).
    const tE = now();
    let onE = false;
    let shotTray = false;
    for (let i = 0; i < 6000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onE = true;
      if (onE && mode() === 'ground' && player().grounded && p[1] < 1.45) break;
      if (p[1] < 1.0) return fail(`A: missed R3 off the tray (${modesSince(tE).join(' ')})`);
      if (!onE && p[1] < 3.2) return fail(`A: fell off the junction box (${modesSince(tE).join(' ')})`);
      if (onE && !shotTray && p[0] > 19.0) {
        shotTray = true;
        await S.shot(`${pre}_tray`);
      }
      D.input('sneak', true);
      move(1, (6.65 - p[2]) * 4, 0.8);
      await S.frames(1);
    }
    stop();
    D.input('sneak', false);
    if (!onE) return fail(`A: never on the east tray (${modesSince(tE).join(' ')})`);
    note(`A: onto R3 at ${JSON.stringify(r2(pos()))} (${modesSince(tE).join(' ')})`);
    await S.waitSim(0.3);
    await goto(23.85, 6.65, { tol: 0.05, sneak: true, minY: 1.1 });
    await turnTo(P / 2);
    await levelCamera(0.2);
    await S.shot(`${pre}_r3`);
    await dropTo('A: off R3', 1, 0, 0, { sneak: true });
    await toTetsu([[24.4, 6.4], [24.4, 5.4], [23.98, 5.0]], { sneak: true });
    summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
    for (const k of ['squeeze', 'balance']) if (!summary.modes.includes(k)) return fail(`A: no ${k} (modes ${summary.modes.join(' ')})`);
  } else {
    // ---- Along the trunk to the branch, off its end onto the shelf, the bench, the floor.
    await path([[4.6, 4.5], [4.6, 5.3]], { passTol: 0.1, tol: 0.05, minY: 3.2 });
    await turnTo(0);
    await levelCamera(0.4);
    await S.shot(`${pre}_branch`);
    // Sneaked off (under 0.6 m/s: a crouch landing, no roll off the shelf's 0.4 m depth).
    await dropTo('B: off the branch onto the shelf', 0, 1, 1.95, { mag: 0.6, sneak: true });
    await dropTo('B: off the shelf onto the bench', 0, 1, 0.92, { mag: 0.6 });
    const lb = anchor('lab_bench');
    await goto(lb[0], lb[2], { tol: 0.06, minY: 0.85 });
    await turnTo(P / 2);
    await levelCamera(0.15);
    await S.shot(`${pre}_bench`);
    await dropTo('B: off the bench', 0, 1, 0, {});
    // ---- Across the lab, into the corridor, to the south chamber's mouth; wait for its safe phase; sprint through.
    await path([[6.5, 6.4], [8.3, 4.5], [9.65, 4.5], [9.75, 3.51]], { passTol: 0.15, tol: window.__kujoMission ? 0.3 : 0.06, sprint: true });
    await turnTo(P / 2);
    await levelCamera(0.1);
    const ch = () => (D.region('gasCycle')?.chambers || []).find((c) => c.id === 'gas_south');
    const tW = now();
    // Go at the start of the safe phase (the cycle as a player reads it from the lamp: dark and quiet again).
    await until('the south chamber safe again', () => {
      sample();
      const c = ch();
      return !!c && c.phase === 'safe' && c.left > 3.3;
    }, 16);
    summary.waitedForGas = +(now() - tW).toFixed(2);
    await S.shot(`${pre}_mouth`);
    const tG = now();
    await goto(14.75, 3.51, { tol: 0.1, sprint: true, keep: true });
    summary.crossSec = +(now() - tG).toFixed(2);
    const c1 = ch();
    note(`B: through the south chamber in ${summary.crossSec} s (it is now ${c1 ? `${c1.phase} ${c1.left.toFixed(2)} s left` : '?'})`);
    await path([[15.6, 3.6], [15.39, 3.15]], { passTol: 0.12, tol: 0.05 });
    await turnTo(P);
    await levelCamera(0.15);
    await S.shot(`${pre}_crates`);
    // ---- Up the crates onto R2a (hops), a sprint along its wire tops and a sprint jump across the cross aisle onto R2b.
    await hop('B: the low crate', 15.39, 2.5, 0.4);
    await hop('B: the high crate', 15.79, 2.38, 0.8);
    await hop("B: R2a's tops", 16.3, 2.35, 1.2);
    await turnTo(P / 2);
    await levelCamera(0.2);
    const tJ = now();
    let jumped = -1;
    let shotRun = false;
    for (let i = 0; i < 1800; i++) {
      sample();
      const p = pos();
      if (jumped > 0 && mode() === 'ground' && player().grounded && p[0] > 20.6) break;
      if (p[1] < 1.0) return fail(`B: fell into the cross aisle (${modesSince(tJ).join(' ')})`);
      if (!shotRun && p[0] > 18.0) {
        shotRun = true;
        await S.shot(`${pre}_run`);
      }
      D.input('sprint', true);
      move(1, (2.35 - p[2]) * 4);
      if (jumped < 0 && p[0] > 19.4) {
        D.input('jump', true);
        jumped = now();
      } else if (jumped > 0 && now() - jumped > 0.3) D.input('jump', false);
      await S.frames(1);
    }
    D.input('jump', false);
    if (!(pos()[0] > 20.6 && onTop(1.2, 0.05))) return fail(`B: not on R2b after the jump (${modesSince(tJ).join(' ')})`);
    note(`B: across the cross aisle onto R2b at ${JSON.stringify(r2(pos()))} (${modesSince(tJ).join(' ')})`);
    await goto(23.4, 2.35, { tol: 0.1, sprint: true, minY: 1.1, keep: true });
    await goto(23.95, 2.35, { tol: 0.04, sneak: true, minY: 1.1 });
    await S.shot(`${pre}_hose`);
    // ---- Onto the hose (sneak into it), down it (the stick held back: down on the climb), off its foot.
    const tH = now();
    for (let i = 0; i < 600 && !/climb|pole/.test(mode()); i++) {
      sample();
      D.input('sneak', true);
      move(1, 0, 0.5);
      await S.frames(1);
    }
    D.input('sneak', false);
    if (!/climb|pole/.test(mode())) return fail(`B: never took the hose (${modesSince(tH).join(' ')})`);
    for (let i = 0; i < 1200; i++) {
      sample();
      if (mode() === 'ground' && player().grounded && pos()[1] < 0.05) break;
      D.input('move', [0, -1]);
      await S.frames(1);
    }
    stop();
    if (!(pos()[1] < 0.05)) return fail(`B: not down the hose (${modesSince(tH).join(' ')})`);
    note(`B: down the hose in ${(now() - tH).toFixed(2)} s (${modesSince(tH).join(' ')})`);
    // Off its foot north (never east: that is into the hose, and the stick held into it takes it again).
    await toTetsu([[24.03, 3.15], [24.2, 3.6]], {});
    summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
    if (!summary.modes.some((m) => /climb|pole/.test(m))) return fail(`B: no hose climb (modes ${summary.modes.join(' ')})`);
    const gasHurts = hurts.filter((h) => h.t > t0 && /gas/.test(String(h.source)));
    if (gasHurts.length > 0) return fail(`B: took gas ${gasHurts.length} times`);
  }
  const tc = anchor(GOAL);
  if (!window.__kujoMission && Math.hypot(pos()[0] - tc[0], pos()[2] - tc[2]) > (PART2 ? 0.2 : 0.12)) return fail(`did not reach ${GOAL}`);
  harvest();
  summary.totalSec = +(now() - t0).toFixed(2);
  summary.loudest = loudest(t0);
  summary.noisesOver1m = noises.filter((n) => n.t > t0 && n.radius > 1).length;
  const det = detections(t0);
  summary.detections = det.length;
  summary.detect = det;
  summary.meters = Object.fromEntries(Object.entries(meters).map(([k, v]) => [k, +v.toFixed(3)]));
  summary.hurts = hurts.filter((h) => h.t > t0).map((h) => h.source);
  if ((R === 'A' || R === 'C') && det.length > 0) return fail(`${R}: seen by a camera: ${det.join('; ')}`);
  if (window.__kujoMission) {
    summary.staffPeak = Object.fromEntries(Object.entries(staffPeak).map(([k, v]) => [k, +v.toFixed(3)]));
    summary.steps = D.mission('state').done;
    summary.objective = D.mission('state').objective?.id;
    if (!Object.values(staffPeak).some((v) => v >= 0.1)) return fail(`no staff member noticed route ${R}: ${JSON.stringify(summary.staffPeak)}`);
    for (const id of ['m43_brief', 'm43_duct', 'm43_lab', 'm43_gas', 'm43_tetsu']) if (!summary.steps.includes(id)) return fail(`route ${R} skipped ${id}: done ${summary.steps.join(' ')}`);
  }
  note(`summary ${JSON.stringify(summary)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  // P6-017: staff catching the rat on a route that takes no care of them is the route being detected.
  const lost = D.events().filter((x) => /^(mission:fail|mission:caught|player:caught|ai:catch)/.test(x.type) || (x.type === 'mission:event' && /fail|caught/.test(String(x.data?.type))));
  note(`events: ${D.events().slice(-40).filter((x) => /^(ai:state|mission)/.test(x.type)).map((x) => `${x.t.toFixed(1)} ${x.type} ${JSON.stringify(x.data ?? {}).slice(0, 80)}`).join(' | ')}; status ${D.mission('state').status}`);
  if (window.__kujoMission && lost.length) {
    summary.caught = true;
    summary.staffPeak = staffPeak;
    note(`caught on route ${R}: ${String(e && e.message)}`);
    return { ok: true, reason: '', log, summary };
  }
  return fail(String(e && e.message ? e.message : e));
}
