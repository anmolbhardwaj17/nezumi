// P5-017: the koban's three routes (regions.json koban notes, layout.ts ROUTES), one per scenario (window.__kobanRoute = 'A' |
// 'B' | 'C'), driven end to end with real input only. Page side: the body of an async function; the scenario runs in lockstep.
// Staging: Haru starts fresh at station_vent (the alley nook) with the cameras live (four since P5-018; no officers yet: P5-019 spawns them);
// after that the script drives the game ONLY through debug.input and reads state, events and probes (region('cctv')).
//   A "ceiling duct and pipe" (high, quiet; the cameras see only the stairs): the conduit (a pole climb) to vent A, the mantle
//     into it, east along the insulated duct's top through the wall into the lobby, south along the ceiling pipe (balance) over
//     the stairs, waiting at its end for the lobby camera to sweep away, the drop onto the stair, down the stairs, the lobby door,
//     hall_end.
//   B "under the desks" (low, slow, hidden): vent B (a squeeze beside the radiator's pipe), across the interrogation room, out
//     of its door under the hall's west camera, the office, under the desk island, the file aisle, a hop over the file boxes,
//     the lobby door, under the bench, the lobby's door to the hall, hall_end.
//   C "camera room" (blind the cameras, then walk the halls): vent B, the transfer grille (a squeeze) into the camera room, a hop
//     onto the recorder rack, the feed cable gnawed (every camera off: ai:camera off reason feed), down, out of the camera
//     room's door, east down the hall, hall_end.
// FAILS when the route does not reach hall_end, a move of the route does not happen (pole climb, balance, squeeze, jump, gnaw),
// the rat falls off the high part (A), B is seen by a camera (any camera going suspicious), or C does not turn every
// camera off with the feed. Quotes (summary): the time, the loudest noise, the camera detections (ai:camera state changes to
// suspicious or more), the cameras' peak meters, the moves, C's off events. Shots: koban_route_<r>_<n> and _end (rat height).
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__kobanRoute || 'A').toUpperCase();
const pre = `koban_route_${R.toLowerCase()}`;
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
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const cams = () => {
  const c = D.region('cctv') || [];
  return Array.isArray(c) ? c : [c];
};
const fail = (reason) => {
  try {
    summary.staff = staffSummary(0);
  } catch {
    /* before the staff helpers */
  }
  const odd = D.events().filter((e) => /^(ai:camera|ai:state|ai:patrol|player:mode|player:blocked|gnaw|squeeze)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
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

// P5-019: the station's staff (three officers on foot and Mori, koban/staff.ts) are live: their state changes to suspicious or
// more, their peak meters and any catch are quoted; an officer or Mori going alert (or a catch) fails the route.
const STAFF_IDS = ['off_desk', 'off_hall_a', 'off_hall_b', 'off_door', 'mori'];
const staffMeters = {};
const sampleStaff = () => {
  for (const g of D.region('aiState') || []) if (STAFF_IDS.includes(g.id)) staffMeters[g.id] = Math.max(staffMeters[g.id] ?? 0, g.meter ?? 0);
};
const staffDetections = (t0) => since(t0, 'ai:state').filter((e) => STAFF_IDS.includes(e.data.id) && ['suspicious', 'investigate', 'alert'].includes(e.data.to)).map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to} (${e.data.reason})`);
const staffSeen = (t0) => since(t0).filter((e) => (e.type === 'ai:state' && STAFF_IDS.includes(e.data.id) && e.data.to === 'alert') || e.type === 'ai:caught').map((e) => `${(e.t - t0).toFixed(1)} ${e.type} ${e.data.id} ${e.data.to ?? e.data.how ?? ''}`);
const staffSummary = (t0) => ({
  detect: staffDetections(t0),
  meters: Object.fromEntries(Object.entries(staffMeters).map(([k, v]) => [k, +v.toFixed(3)])),
  patrol: since(t0, 'ai:patrol').map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.phase}`),
  clock: (D.region('kobanStaff') || {}).clock,
});
const meters = {};
const sample = () => {
  for (const c of cams()) meters[c.id] = Math.max(meters[c.id] ?? 0, c.meter ?? 0);
  sampleStaff();
  if (typeof modesSince === 'function') modesSince(now() - 3);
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
const path = async (pts, o = {}) => {
  for (const [i, [x, z]] of pts.entries()) await goto(x, z, { ...o, tol: i === pts.length - 1 ? (o.tol ?? 0.06) : (o.passTol ?? 0.12), keep: i < pts.length - 1 || o.keep });
};
const onTop = (h, tol = 0.04) => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
const loudest = (t0, t1 = Infinity) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events()) {
    if (e.t <= t0 || e.t > t1 || e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: r2(e.data.pos) };
  }
  return best;
};
// P5-019: every mode seen is kept here as well (the debug event log is a ring of 600: with the staff live a long route's first
// climb falls out of it before the end).
const modesSeen = new Map();
const modesSince = (t0) => {
  const evs = since(t0, 'player:mode');
  for (const e of evs) modesSeen.set(`${e.t}:${e.data.to}`, { t: e.t, m: `${e.data.to}:${e.data.reason}` });
  return evs.map((e) => `${e.data.to}:${e.data.reason}`);
};
/** Every mode since `t0`: the log's and the ones kept from earlier reads. */
const allModesSince = (t0) => {
  modesSince(t0);
  return [...modesSeen.values()].filter((x) => x.t > t0).sort((a, b) => a.t - b.t).map((x) => x.m);
};
/** Pushes into a squeeze mouth along (dx, dz) until the crawl, then on until `done` (standing past the far mouth). */
const squeezeThrough = async (label, dx, dz, done) => {
  const t0 = now();
  for (let i = 0; i < 600 && mode() !== 'squeeze'; i++) {
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  if (mode() !== 'squeeze') throw new Error(`never squeezed into ${label} (${JSON.stringify(r2(pos()))} ${mode()})`);
  for (let i = 0; i < 4000 && !(mode() === 'ground' && done(pos())); i++) {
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
  if (!onTop(h, 0.03)) throw new Error(`${label}: not on the top at ${h} (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`${label}: up at ${JSON.stringify(r2(pos()))} (${modesSince(t0).join(' ')})`);
};
const toHallEnd = async () => {
  const he = anchor('hall_end');
  const door = [11.15, 5.25];
  await path([door, [11.15, 5.85], [he[0], he[2]]], { passTol: 0.1, tol: 0.06, sneak: R !== 'C' });
  await turnTo(0.4);
  await levelCamera(0.12);
  await S.shot(`${pre}_end`);
};
const detections = (t0) => since(t0, 'ai:camera').filter((e) => e.data.phase === 'state' && ['suspicious', 'investigating', 'alert'].includes(e.data.to)).map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to}`);

try {
  if (D.state().region !== 'koban') return fail('region is not koban');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  await S.freshStart('station_vent', 0.5);
  D.region('aiCones', { on: false });
  const t0 = now();
  summary.cameras = cams().map((c) => `${c.id}:${c.state}`);
  // P5-018: four cameras (the evidence room's over its door joined the three of part 1).
  if (cams().length !== 4) return fail(`expected 4 cameras, got ${cams().length}`);
  // The start view looks up the nook toward the station wall's vents and the conduit (facing the wall square on showed
  // only blank block).
  await turnTo(P - 0.35);
  await levelCamera(0.2);
  await S.shot(`${pre}_1`);
  if (R === 'A') {
    // ---- To the conduit's foot (south side), the climb, the mantle into vent A.
    const va = anchor('vent_a');
    await path([[-0.75, 6.0], [-0.45, 5.1], [va[0], va[2]]], { passTol: 0.1, tol: 0.04 });
    await turnTo(0);
    await levelCamera(-0.3);
    await S.shot(`${pre}_2`);
    const tC = now();
    let grab = null;
    for (let i = 0; i < 300 && mode() !== 'climb'; i++) {
      grab = stickFor(0.15, 1);
      D.input('move', grab);
      await S.frames(1);
    }
    if (mode() !== 'climb') return fail('A: never climbed the conduit');
    let shotClimb = false;
    for (let i = 0; i < 2400; i++) {
      sample();
      if (mode() === 'ground' && player().grounded && pos()[1] > 2.45) break;
      D.input('move', grab);
      if (!shotClimb && pos()[1] > 1.3 && mode() === 'climb') {
        shotClimb = true;
        await S.shot(`${pre}_climb`);
      }
      await S.frames(1);
    }
    stop();
    if (!(pos()[1] > 2.45)) return fail(`A: not up in vent A (${modesSince(tC).join(' ')})`);
    note(`A: up the conduit into vent A (${modesSince(tC).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
    // ---- East along the duct's top (sneak), through the wall into the lobby.
    await goto(1.3, 5.0, { tol: 0.05, sneak: true, minY: 2.4 });
    await turnTo(P / 2);
    await levelCamera(0.2);
    await S.shot(`${pre}_3`);
    await path([[3.0, 5.0], [6.0, 5.0], [9.5, 5.0]], { passTol: 0.1, sneak: true, minY: 2.4, keep: true });
    await S.shot(`${pre}_4`);
    await path([[11.1, 5.0], [11.1, 4.9]], { passTol: 0.08, tol: 0.04, sneak: true, minY: 2.4 });
    // ---- South along the ceiling pipe (balance) to its end over the stairs.
    await turnTo(P);
    await levelCamera(0.25);
    const tB = now();
    let onLine = false;
    for (let i = 0; i < 3000; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onLine = true;
      if (onLine && p[2] < 1.95) break;
      if (p[1] < 2.3) return fail(`A: fell off before the pipe's end (${modesSince(tB).join(' ')})`);
      D.input('sneak', true);
      move((11.1 - p[0]) * 4, -1, 0.8);
      await S.frames(1);
    }
    stop();
    D.input('sneak', false);
    if (!onLine) return fail(`A: never on the ceiling pipe (${modesSince(tB).join(' ')})`);
    await S.shot(`${pre}_pipe`);
    // ---- Wait at the pipe's end until the lobby camera looks toward the front door, then down the stairs.
    const lc = () => cams().find((c) => c.id === 'cam_lobby');
    const mid = [11.1, 3.0];
    const away = () => {
      const c = lc();
      if (!c || c.state === 'off') return true;
      const b = Math.atan2(mid[0] - c.pos[0], mid[1] - c.pos[2]);
      return Math.abs(wrap(c.yaw - b)) > 0.95 && c.state === 'unaware';
    };
    const tW = now();
    await until('the lobby camera looking away from the stairs', () => {
      sample();
      return away();
    }, 20);
    summary.waitedForCam = +(now() - tW).toFixed(2);
    const tS = now();
    // Off the pipe's end (south) onto the stair under it, then north down the stairs, step by step.
    let onStair = false;
    let shotStairs = false;
    const steps = [];
    for (let i = 0; i < 2400; i++) {
      sample();
      const p = pos();
      if (!onStair && mode() === 'ground' && player().grounded && p[1] < 2.3 && p[1] > 1.5) {
        onStair = true;
        steps.push(+p[1].toFixed(2));
        note(`A: on the stair at ${JSON.stringify(r2(p))}`);
      }
      if (onStair && mode() === 'ground' && player().grounded && steps[steps.length - 1] - p[1] > 0.15) steps.push(+p[1].toFixed(2));
      if (onStair && mode() === 'ground' && player().grounded && p[1] < 0.05 && p[2] > 4.65) break;
      if (!onStair && p[1] < 1.5) return fail(`A: missed the stair off the pipe's end (${modesSince(tS).join(' ')})`);
      if (now() - tS > 14) return fail('A: down the stairs timed out');
      if (onStair && !shotStairs && p[1] < 1.2) {
        shotStairs = true;
        await S.shot(`${pre}_stairs`);
      }
      move((11.1 - p[0]) * 3, onStair ? 1 : -1, onStair ? 1 : 0.6);
      await S.frames(1);
    }
    stop();
    summary.stairsSec = +(now() - tS).toFixed(2);
    summary.stairSteps = steps;
    note(`A: down the stairs in ${summary.stairsSec} s, feet on ${steps.join(' > ')} (${modesSince(tS).join(' ')})`);
    if (steps.length < 6) return fail(`A: not down the stairs step by step (${steps.join(' > ')})`);
    summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
    for (const k of ['climb', 'balance']) if (!summary.modes.includes(k)) return fail(`A: no ${k} (modes ${summary.modes.join(' ')})`);
  } else {
    // ---- B and C: to vent B's gap, the squeeze beside the radiator's pipe into the interrogation room.
    const vb = anchor('vent_b');
    await path([[-0.6, 8.1], [-0.55, 9.0], [vb[0], vb[2]]], { passTol: 0.1, tol: 0.04 });
    await turnTo(P / 2);
    await levelCamera(0.1);
    await S.shot(`${pre}_2`);
    await squeezeThrough('vent B (the radiator pipe)', 1, 0, (p) => p[0] > 0.1);
    await goto(0.4, 9.0, { tol: 0.06, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.12);
    await S.shot(`${pre}_3`);
    if (R === 'B') {
      // Across the room, round the open door's panel, out under the west camera, into the office.
      await path([[0.6, 7.6], [2.0, 7.6], [2.5, 6.2], [3.35, 6.15], [3.95, 6.15], [4.45, 5.8], [4.45, 5.2], [4.45, 4.3], [3.2, 3.75]], { passTol: 0.1, sneak: true, keep: true });
      await S.shot(`${pre}_4`);
      // Round the desk island's west end and east under it.
      await path([[0.45, 3.75], [0.45, 1.88], [1.4, 1.88]], { passTol: 0.1, sneak: true });
      await turnTo(P / 2);
      await levelCamera(0.06);
      await S.shot(`${pre}_desks`);
      await path([[3.3, 1.88], [5.3, 1.88], [5.3, 4.475], [7.15, 4.475]], { passTol: 0.1, sneak: true });
      await turnTo(P / 2);
      await levelCamera(0.15);
      await S.shot(`${pre}_aisle`);
      // A hop over the file boxes across the aisle's end, down by the lobby door.
      await hop('B: the file boxes', 7.65, 4.475, 0.3);
      const tD = now();
      await until('B: down off the boxes', () => {
        move(1, -0.1, 0.7);
        return mode() === 'ground' && player().grounded && pos()[1] < 0.05 && pos()[0] > 7.9;
      }, 4);
      stop();
      note(`B: off the boxes (${modesSince(tD).join(' ')})`);
      // Into the lobby, under the bench.
      await path([[8.05, 4.35], [8.6, 4.3], [8.8, 5.18], [9.3, 5.18]], { passTol: 0.1, sneak: true });
      await turnTo(P / 2);
      await levelCamera(0.06);
      await S.shot(`${pre}_bench`);
      await path([[9.75, 5.18]], { sneak: true });
      summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
      if (!summary.modes.includes('squeeze')) return fail(`B: no squeeze (modes ${summary.modes.join(' ')})`);
    } else {
      // ---- C: to the transfer grille, through it into the camera room.
      await path([[0.6, 10.3], [3.3, 10.3], [3.5, 10.3]], { passTol: 0.1, tol: 0.04 });
      await squeezeThrough('the transfer grille', 1, 0, (p) => p[0] > 3.8);
      await path([[4.4, 9.2], [5.6, 8.83]], { passTol: 0.1, tol: 0.04 });
      await turnTo(P / 2);
      await levelCamera(0.2);
      await S.shot(`${pre}_4`);
      // Onto the rack, to the bite, gnaw through the feed cable.
      await hop('C: the recorder rack', 6.15, 8.83, 0.36);
      await goto(6.2, 8.83, { tol: 0.04, minY: 0.3, mag: 0.5 });
      await turnTo(P / 2);
      await levelCamera(0.25);
      const tG = now();
      D.input('gnaw', true);
      await until('every camera off', () => cams().every((c) => c.state === 'off'), 10);
      D.input('gnaw', false);
      summary.gnawSec = +(now() - tG).toFixed(2);
      summary.offs = since(tG, 'ai:camera').filter((e) => e.data.phase === 'off').map((e) => `${e.data.id}:${e.data.reason}`);
      note(`C: the feed cut after ${summary.gnawSec} s: ${summary.offs.join(', ')}`);
      // P5-018: four on the feed (the evidence room's camera too).
      if (summary.offs.length !== 4 || !summary.offs.every((s) => s.endsWith(':feed'))) return fail(`C: the feed did not blind all four (${summary.offs.join(', ')})`);
      await S.shot(`${pre}_gnawed`);
      // Down, out of the camera room's door, east down the hall.
      const tD = now();
      await until('C: down off the rack', () => {
        move(-1, 0, 0.7);
        return mode() === 'ground' && player().grounded && pos()[1] < 0.05;
      }, 4);
      stop();
      note(`C: off the rack (${modesSince(tD).join(' ')})`);
      await path([[5.75, 8.6], [5.8, 7.55], [5.8, 6.95], [7.6, 6.4]], { passTol: 0.1 });
      await turnTo(P / 2);
      await levelCamera(0.1);
      await S.shot(`${pre}_hall`);
      await path([[10.5, 6.4]], { passTol: 0.1 });
      summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
      if (!summary.modes.includes('squeeze')) return fail(`C: no squeeze (modes ${summary.modes.join(' ')})`);
    }
  }
  await toHallEnd();
  const he = anchor('hall_end');
  if (Math.hypot(pos()[0] - he[0], pos()[2] - he[2]) > 0.12) return fail('did not reach hall_end');
  summary.totalSec = +(now() - t0).toFixed(2);
  summary.loudest = loudest(t0);
  const det = detections(t0);
  summary.detections = det.length;
  summary.detect = det;
  summary.meters = Object.fromEntries(Object.entries(meters).map(([k, v]) => [k, +v.toFixed(3)]));
  summary.alerts = since(t0, 'ai:camera').filter((e) => e.data.phase === 'spotted').length;
  if (R === 'B' && det.length > 0) return fail(`B: seen by a camera: ${det.join('; ')}`);
  summary.staff = staffSummary(t0);
  const seenBy = staffSeen(t0);
  if (seenBy.length > 0) return fail(`seen by the staff: ${seenBy.join('; ')}`);
  note(`summary ${JSON.stringify(summary)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
