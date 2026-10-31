// P5-018: the koban's evidence wing routes (layout.ts EVIDENCE_ROUTES, regions.json koban notes), one per scenario
// (window.__kobanEvidence = 'A' | 'B' | 'C'), from the hall (hall_end) to the exit vent, driven end to end with real input only.
// Page side: the body of an async function; the scenario runs in lockstep. Staging: Haru starts fresh at hall_end with the
// four cameras live (no officers yet: P5-019), the magnet charm in the gadget slot (save stage) and the keypad given the save's
// code (M26's page; a fresh save has none, so the scenario stages one and says so). After that the script drives the game ONLY
// through debug.input and reads state, events and probes (region('heist'), region('magnet'), region('cctv')).
//   A "the long way": the lobby, the office, Mori's drawer (interact), back to the hall, the corridor, the code on the pad
//     (standing still on each plate), into the evidence room under its camera, along the north shelf to the corner, the floor
//     pull through the capsule locker's door grille (gadget), out, the lobby, the office, the hall's west end, the interrogation
//     room, vent B (a squeeze), the nook, exit_vent.
//   B "the ceiling tiles": the corridor, up the lagged riser (a pole) onto the valve box, the heating pipe (a balance line), a
//     drop by the pad, the code, the floor pull from inside the door, out, the office and Mori's drawer, vent B, exit_vent.
//   C "the cable run": the corridor, the code, inside the door, up the camera's cable conduit (a pole) onto the north shelf,
//     the corner shelf, a sprint jump into the fan's pull chain (a swing), onto the west lockers' top, the capsule locker's top,
//     the pull through its top grille, back to the corner shelf (a jump), a drop by the door, out, the drawer, vent B, exit_vent.
// FAILS when the route does not reach exit_vent, a move of the route does not happen (drawer:open, keypad:ok, magnet:pull
// with the tube in the mouth, the squeeze; B: climb and balance; C: climb and swing), the rat falls off a high part, or the
// exit vent's link is not there. Quotes (summary): the time, the loudest noise (and where), the camera detections (states
// suspicious or more, by camera), the cameras' peak meters, the pull's distance and way (grille). Shots koban_evidence_<r>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__kobanEvidence || 'A').toUpperCase();
const pre = `koban_evidence_${R.toLowerCase()}`;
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
const heist = () => D.region('heist');
const pad = () => heist().keypads[0];
const fail = (reason) => {
  try {
    summary.staff = staffSummary(0);
  } catch {
    /* before the staff helpers */
  }
  const odd = D.events().filter((e) => /^(ai:camera|ai:state|ai:patrol|player:mode|player:blocked|magnet|keypad|drawer|squeeze)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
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
  for (const k of ['sneak', 'sprint', 'jump', 'interact', 'gnaw', 'gadget']) D.input(k, false);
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
const detections = (t0) => since(t0, 'ai:camera').filter((e) => e.data.phase === 'state' && ['suspicious', 'investigating', 'alert'].includes(e.data.to)).map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to}`);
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
/** Up a pole: pushes along (dx, dz) into it until the climb, holds it until standing on the top at `h`. */
const climbPole = async (label, dx, dz, h) => {
  const t0 = now();
  const grab = stickFor(dx, dz);
  for (let i = 0; i < 300 && mode() !== 'climb'; i++) {
    D.input('move', grab);
    await S.frames(1);
  }
  if (mode() !== 'climb') throw new Error(`${label}: never climbed (${modesSince(t0).join(' ')})`);
  let shot = false;
  for (let i = 0; i < 2400; i++) {
    sample();
    if (mode() === 'ground' && player().grounded && pos()[1] > h - 0.05) break;
    D.input('move', grab);
    if (!shot && pos()[1] > 1.2 && mode() === 'climb') {
      shot = true;
      await S.shot(`${pre}_climb`);
    }
    await S.frames(1);
  }
  stop();
  if (!(pos()[1] > h - 0.05)) throw new Error(`${label}: not up on the top at ${h} (${modesSince(t0).join(' ')})`);
  note(`${label}: up (${modesSince(t0).join(' ')}) at ${JSON.stringify(r2(pos()))}`);
};

// ---- The heist verbs ---------------------------------------------------------------------------------------------------
const pullDrawer = async () => {
  const t0 = now();
  const md = anchor('mori_desk');
  await goto(md[0], md[2] - 0.05, { tol: 0.04, sneak: true });
  // Face the drawer (north): a short push toward it.
  for (let i = 0; i < 12 && player().focus !== 'drawer:mori'; i++) {
    move(0, 1, 0.3);
    await S.frames(2);
  }
  stop();
  await until('the Pull prompt', () => player().focus === 'drawer:mori', 3);
  await S.shot(`${pre}_drawer`);
  D.input('interact', true);
  await S.frames(3);
  D.input('interact', false);
  const open = await until('drawer:open', () => since(t0, 'drawer:open')[0], 3);
  await S.waitSim(0.6);
  await S.shot(`${pre}_drawer_open`);
  note(`drawer:open ${JSON.stringify(open.data)}`);
  summary.drawer = { item: open.data.item, at: +(open.t - tStart).toFixed(2) };
};
const plateOf = (key) => pad().plates.find((p) => p.key === key);
const stepOn = async (key) => {
  const pl = plateOf(key);
  if (!pl) throw new Error(`no plate ${key}`);
  if (pad().down === key) {
    await goto(pl.pos[0] + 0.116, pl.pos[2] - 0.116, { tol: 0.025, sneak: true });
    await until('the plate up', () => pad().down === null, 2);
  }
  const t0 = now();
  await goto(pl.pos[0], pl.pos[2], { tol: 0.03, sneak: true, settle: 0.05 });
  const e = await until(`the pad to answer ${key}`, () => since(t0).find((x) => x.type === 'keypad:digit' || x.type === 'keypad:wrong'), 3);
  if (e.type === 'keypad:wrong') throw new Error(`plate ${key} was wrong: ${JSON.stringify(e.data)}`);
  return e;
};
const enterCode = async (code) => {
  const t0 = now();
  const k = anchor('keypad');
  await goto(k[0], k[2], { tol: 0.05, sneak: true });
  await turnTo(-P / 2);
  await levelCamera(0.2);
  await S.shot(`${pre}_pad`);
  for (const d of code) await stepOn(d);
  const ok = await until('keypad:ok', () => since(t0, 'keypad:ok')[0], 2);
  await S.waitSim(1.4);
  await S.shot(`${pre}_pad_open`);
  summary.keypad = { code, presses: pad().presses, wrongs: pad().wrongs, open: pad().open, sec: +(ok.t - t0).toFixed(2) };
  note(`keypad:ok after ${summary.keypad.sec} s`);
};
const tubeAim = () => (D.region('magnet') || {}).aim || null;
/** Turns the rat toward the capsule locker's tubes (short taps of the stick) until the magnet aims, then pulls one. */
const magnetPull = async (label, toward) => {
  const t0 = now();
  for (let i = 0; i < 30 && !tubeAim(); i++) {
    const p = pos();
    move(toward[0] - p[0], toward[2] - p[2], 0.25);
    await S.frames(2);
    stop();
    await S.frames(4);
  }
  const aim = tubeAim();
  if (!aim) throw new Error(`${label}: the magnet aims at nothing (${JSON.stringify(D.region('magnet'))})`);
  await S.shot(`${pre}_aim`);
  await S.press('gadget');
  const pull = await until('magnet:pull', () => since(t0, 'magnet:pull')[0], 2);
  await until('the tube in the mouth', () => player().carrying && String(player().carrying).length > 0, 3);
  summary.pull = { from: label, id: pull.data.id, dist: pull.data.dist, via: pull.data.via, range: pull.data.range, carrying: player().carrying };
  note(`${label}: magnet:pull ${JSON.stringify(pull.data)}; carrying ${player().carrying}`);
  await S.waitSim(0.3);
  await S.shot(`${pre}_pulled`);
};

// ---- Legs ----------------------------------------------------------------------------------------------------------------
const LOBBY_N = [11.15, 5.85];
const LOBBY_S = [11.15, 5.25];
const BENCH_E = [9.75, 5.18];
const BENCH_W = [8.8, 5.18];
const OL_LOBBY = [8.6, 4.3];
const OL_OFFICE = [8.05, 4.3];
const hallToOfficeDoor = () => path([LOBBY_N, LOBBY_S, BENCH_E, BENCH_W, OL_LOBBY, OL_OFFICE], { passTol: 0.1, tol: 0.05, sneak: true });
const officeDoorToHall = () => path([OL_LOBBY, BENCH_W, BENCH_E, LOBBY_S, LOBBY_N, (() => { const h = anchor('hall_end'); return [h[0], h[2]]; })()], { passTol: 0.1, tol: 0.06, sneak: true });
// P5-019: Mori sits at his desk by the drawer and hears it pulled. Just inside the office door (the file rows' east end hides the
// rat from his chair, the door's jamb from the counter) the bot waits, still, until he is up and 1 m from his chair (his coffee
// run to the kettle), then goes for the drawer. A read of where he is, like a player watching him; no staging.
const waitForMori = async () => {
  const seat = anchor('mori_seat');
  const mori = () => (D.region('aiState') || []).find((g) => g.id === 'mori');
  const t0 = now();
  const away = () => {
    sample();
    const m = mori();
    return !m || Math.hypot(m.pos[0] - seat[0], m.pos[2] - seat[2]) > 1.0;
  };
  if (!away()) await until('Mori up for his coffee', away, 100);
  summary.waitedForMori = (summary.waitedForMori || 0) + +(now() - t0).toFixed(2);
  note(`Mori away from his desk after ${(now() - t0).toFixed(2)} s (${JSON.stringify(r2(mori()?.pos ?? [0, 0, 0]))})`);
};
const toDesk = async () => {
  await hallToOfficeDoor();
  await waitForMori();
  await path([[8.05, 3.3], [8.0, 0.76]], { passTol: 0.1, tol: 0.05, sneak: true });
  await pullDrawer();
  await path([[8.0, 0.76]], { tol: 0.06, sneak: true });
};
const hallToPad = async () => {
  await path([[11.0, 7.75], [11.0, 9.0]], { passTol: 0.1, tol: 0.06, sneak: true });
};
const intoRoom = async () => {
  const d = anchor('ev_door');
  const e = anchor('evidence_room');
  await path([[d[0], d[2]], [e[0], e[2]]], { passTol: 0.08, tol: 0.05, sneak: true });
  await S.shot(`${pre}_room`);
};
const roomToHall = async () => {
  const d = anchor('ev_door');
  const h = anchor('hall_end');
  await path([[d[0], d[2]], [11.0, 9.0], [11.0, 7.75], [h[0], h[2]]], { passTol: 0.1, tol: 0.06, sneak: true });
};
const officeToExit = async (fromDesk) => {
  if (!fromDesk) await path([[8.05, 3.3]], { tol: 0.06, sneak: true });
  await path([[8.0, 2.3], [5.25, 2.3], [5.25, 4.6], [4.6, 5.25], [4.6, 5.8], [3.95, 6.15], [3.4, 6.15]], { passTol: 0.1, tol: 0.06, sneak: true });
  const it = anchor('interrogation');
  const vb = anchor('vent_b_in');
  await path([[it[0], it[2]], [vb[0], vb[2]], [0.1, 9.0]], { passTol: 0.1, tol: 0.04, sneak: true });
  await turnTo(-P / 2);
  await levelCamera(0.1);
  await S.shot(`${pre}_vent_b`);
  await squeezeThrough('vent B (out)', -1, 0, (p) => p[0] < -0.2);
  const ev = anchor('exit_vent');
  await path([[-0.6, 9.7], [ev[0], ev[2]]], { passTol: 0.1, tol: 0.08 });
  await turnTo(0);
  await levelCamera(0.12);
  await S.shot(`${pre}_end`);
};

const tStart = now();
try {
  if (D.state().region !== 'koban') return fail('region is not koban');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  await S.freshStart('hall_end', 0.5);
  D.region('aiCones', { on: false });
  D.region('gadget', { owned: ['thread_line', 'bottlecap_shield', 'magnet_charm'], equipped: 'magnet_charm', upgrades: { magnet_strong: 0 } });
  const save = D.mission('save');
  const saved = save && save.codes ? save.codes.evidence_room : null;
  const code = /^\d{4}$/.test(String(saved)) ? String(saved) : '4821';
  summary.code = { code, from: saved ? 'save' : 'staged (a fresh save has none until M26)' };
  D.region('heist', { op: 'reset' });
  D.region('heist', { op: 'code', code });
  if (cams().length !== 4) return fail(`expected 4 cameras, got ${cams().length}`);
  const t0 = now();
  summary.cameras = cams().map((c) => `${c.id}:${c.state}`);
  await turnTo(0.2);
  await levelCamera(0.12);
  await S.shot(`${pre}_1`);
  if (R === 'A') {
    await toDesk();
    await path([[8.05, 3.3]], { tol: 0.06, sneak: true });
    await path([OL_OFFICE], { tol: 0.05, sneak: true });
    await officeDoorToHall();
    await hallToPad();
    await enterCode(code);
    await intoRoom();
    const pull = anchor('evidence_room');
    await path([[8.3, 10.42], [7.62, 10.42]], { passTol: 0.08, tol: 0.04, sneak: true });
    await magnetPull('the far corner (floor, door grille)', [8.7, 0.08, 7.93]);
    await path([[pull[0], pull[2]]], { tol: 0.06, sneak: true });
    await roomToHall();
    await hallToOfficeDoor();
    await officeToExit(false);
  } else if (R === 'B') {
    await path([[11.0, 7.75], [11.25, 8.35], [11.42, 7.75], [11.42, 7.52]], { passTol: 0.08, tol: 0.03, sneak: true });
    await climbPole('B: the lagged riser', 1, 0.05, 2.35);
    await S.waitSim(0.3);
    await goto(11.49, 7.72, { tol: 0.04, sneak: true, minY: 2.25 });
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_valve`);
    const tB = now();
    let onLine = false;
    let shotPipe = false;
    for (let i = 0; i < 3600; i++) {
      sample();
      const p = pos();
      if (mode() === 'balance') onLine = true;
      if (onLine && p[1] < 0.1 && mode() === 'ground' && player().grounded) break;
      if (!onLine && p[1] < 2.2) return fail(`B: fell before the pipe (${modesSince(tB).join(' ')})`);
      if (onLine && !shotPipe && p[2] > 8.6) {
        shotPipe = true;
        stop();
        await S.waitSim(0.2);
        await S.shot(`${pre}_pipe`);
      }
      if (now() - tB > 30) return fail('B: the pipe timed out');
      D.input('sneak', true);
      move((11.49 - p[0]) * 4, 1, 0.8);
      await S.frames(1);
    }
    stop();
    D.input('sneak', false);
    if (!onLine) return fail(`B: never balanced on the pipe (${modesSince(tB).join(' ')})`);
    const land = player().lastLanding;
    summary.drop = { at: r2(pos()), landing: land ? land.kind : null, height: land ? land.height : null };
    note(`B: dropped off the pipe's end: ${JSON.stringify(summary.drop)}`);
    await S.waitSim(0.4);
    await enterCode(code);
    await intoRoom();
    await magnetPull('inside the door (floor, door grille)', [8.7, 0.08, 7.93]);
    await roomToHall();
    await toDesk();
    await officeToExit(true);
  } else {
    await hallToPad();
    await enterCode(code);
    await intoRoom();
    // Up the camera's cable conduit by the door (the rat on its south side) onto the north shelf's top.
    await path([[9.15, 10.5]], { tol: 0.03, sneak: true });
    await climbPole("C: the camera's cable conduit", 0, 1, 2.0);
    await S.waitSim(0.3);
    await path([[8.6, 10.8], [7.08, 10.8], [7.08, 10.7]], { passTol: 0.08, tol: 0.04, sneak: true, minY: 1.9 });
    await turnTo(P);
    await levelCamera(0.15);
    await S.shot(`${pre}_shelf`);
    // A sprint south off the corner shelf's end into the fan's pull chain.
    const swingNow = () => (D.region('swing') || {}).swing || null;
    const tJ = now();
    let jumped = false;
    for (let i = 0; i < 600; i++) {
      const p = pos();
      if (mode() === 'swing' || swingNow()) break;
      if (jumped && mode() === 'ground' && player().grounded && now() - tJ > 0.5 && p[1] < 1.9) return fail(`C: missed the chain, landed at ${JSON.stringify(r2(p))}`);
      if (now() - tJ > 6) return fail('C: the run at the chain timed out');
      D.input('sprint', true);
      move((7.08 - p[0]) * 3, -1);
      if (!jumped && p[2] <= 10.34 && mode() === 'ground') {
        D.input('jump', true);
        jumped = true;
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    D.input('jump', false);
    const grab = { at: r2(pos()), t: +(now() - t0).toFixed(2) };
    const tGrab = now();
    let lastW = 0;
    let release = null;
    let arcMax = 0;
    let shot = false;
    for (let i = 0; i < 900; i++) {
      const sw = swingNow();
      if (!sw) return fail(`C: fell off the swing: mode ${mode()} at ${JSON.stringify(pos())}`);
      arcMax = Math.max(arcMax, Math.abs(sw.theta));
      if (!shot && now() - tGrab > 1.0 && Math.abs(sw.theta) < 12) {
        shot = true;
        await S.shot(`${pre}_swing`);
      }
      const peak = lastW > 0 && sw.omega <= 0 && sw.theta > 0;
      if (now() - tGrab >= 1.6 && peak) {
        stop();
        D.input('jump', true);
        release = { theta: +sw.theta.toFixed(1), arc: sw.arc, at: r2(pos()) };
        break;
      }
      const s = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
      move(Math.sin(sw.yaw) * s, Math.cos(sw.yaw) * s);
      lastW = sw.omega;
      await S.frames(1);
    }
    if (!release) return fail('C: never reached a forward peak to let go at');
    await S.waitSim(0.15);
    D.input('jump', false);
    await until('C: landed', () => mode() === 'ground' && player().grounded, 4);
    await S.waitSim(0.4);
    summary.swing = { grab, pumped: +(now() - tGrab).toFixed(2), arcMax: +arcMax.toFixed(1), release, land: r2(pos()) };
    note(`C: swing ${JSON.stringify(summary.swing)}`);
    if (!onTop(1.8, 0.05)) return fail(`C: the swing did not land on the lockers' top: ${JSON.stringify(r2(pos()))}`);
    await path([[6.98, 7.62], [8.7, 7.6], [8.7, 7.52]], { passTol: 0.08, tol: 0.03, sneak: true, minY: 1.7 });
    await turnTo(0);
    await levelCamera(0.4);
    await magnetPull("the capsule locker's top (top grille)", [8.7, 0.08, 7.93]);
    // Back along the tops behind the boxes, a jump onto the corner shelf past the chain, along the north shelf, a drop.
    await path([[6.86, 7.6], [6.86, 8.5]], { passTol: 0.08, tol: 0.04, sneak: true, minY: 1.7 });
    await turnTo(0);
    const tH = now();
    let hopped = -1;
    for (let i = 0; i < 600; i++) {
      const p = pos();
      if (onTop(2.0, 0.04) && p[2] > 10.3) break;
      if (hopped > 0 && now() - hopped > 3) return fail(`C: the jump onto the corner shelf failed (${modesSince(tH).join(' ')})`);
      if (mode() === 'swing') return fail('C: the jump back caught the chain');
      if (p[1] < 1.6) return fail(`C: fell short of the corner shelf (${JSON.stringify(r2(p))} ${modesSince(tH).join(' ')})`);
      // A running jump off the lockers' north end (sprint the last metre), across the gap past the chain, up onto the shelf.
      D.input('sprint', hopped < 0);
      move((6.84 - p[0]) * 3, 1);
      if (hopped < 0 && p[2] > 9.42) {
        D.input('jump', true);
        hopped = now();
      } else if (hopped > 0 && now() - hopped > 0.3) D.input('jump', false);
      await S.frames(1);
    }
    D.input('jump', false);
    D.input('sprint', false);
    summary.jumpBack = { land: r2(pos()), modes: modesSince(tH) };
    if (!onTop(2.0, 0.04)) return fail(`C: not on the corner shelf (${JSON.stringify(r2(pos()))} ${modesSince(tH).join(' ')})`);
    await path([[6.9, 10.8], [8.9, 10.8]], { passTol: 0.08, tol: 0.04, sneak: true, minY: 1.9 });
    const tD = now();
    for (let i = 0; i < 400 && !(mode() === 'ground' && player().grounded && pos()[1] < 0.1); i++) {
      D.input('sneak', true);
      move(0, -1, 0.6);
      await S.frames(1);
    }
    stop();
    D.input('sneak', false);
    if (pos()[1] > 0.1) return fail(`C: the drop by the door did not happen (${modesSince(tD).join(' ')})`);
    const land = player().lastLanding;
    note(`C: dropped by the door: ${land ? `${land.kind} ${land.height}` : '-'} at ${JSON.stringify(r2(pos()))}`);
    const e = anchor('evidence_room');
    await path([[e[0], e[2]]], { tol: 0.06, sneak: true });
    await roomToHall();
    await toDesk();
    await officeToExit(true);
  }
  // ---- The end: on the exit vent's spot, its link to the back alley there.
  const ev = anchor('exit_vent');
  const at = pos();
  if (Math.hypot(at[0] - ev[0], at[2] - ev[2]) > 0.3) return fail(`not at exit_vent: ${JSON.stringify(r2(at))} vs ${JSON.stringify(r2(ev))}`);
  const links = (D.region('linkSpots') || []).map((l) => `${l.via}>${l.to}`);
  if (!links.includes('exit_vent>back_alley')) return fail(`no exit_vent link: ${links}`);
  summary.sec = +(now() - t0).toFixed(2);
  summary.loudest = loudest(t0);
  summary.detections = detections(t0);
  summary.meters = Object.fromEntries(Object.entries(meters).map(([k, v]) => [k, +v.toFixed(3)]));
  summary.staff = staffSummary(t0);
  const seenBy = staffSeen(t0);
  if (seenBy.length > 0) return fail(`seen by the staff: ${seenBy.join('; ')}`);
  summary.modes = [...new Set(allModesSince(t0).map((m) => m.split(':')[0]))];
  summary.carrying = player().carrying;
  const need = { A: ['squeeze'], B: ['climb', 'balance', 'squeeze'], C: ['climb', 'swing', 'squeeze'] }[R];
  for (const k of need) if (!summary.modes.includes(k)) return fail(`${R}: no ${k} (modes ${summary.modes.join(' ')})`);
  if (!summary.drawer || !summary.keypad || !summary.pull) return fail(`${R}: missing a heist step ${JSON.stringify({ drawer: summary.drawer, keypad: summary.keypad, pull: summary.pull })}`);
  note(`end at exit_vent in ${summary.sec} s, loudest ${JSON.stringify(summary.loudest)}, detections ${JSON.stringify(summary.detections)}, meters ${JSON.stringify(summary.meters)}`);
  clear();
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
