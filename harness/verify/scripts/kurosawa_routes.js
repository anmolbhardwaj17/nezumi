// P6-027: the Kurosawa roof's two routes (regions.json kurosawa_hq notes, layout.ts ROUTES), one per scenario (window.__kurosawaRoute = 'A' | 'B'),
// driven end to end with real input only, roof_door to roof_sign, in the typhoon. Page side: the body of an async function; the scenario runs in
// lockstep. Staging: Haru starts fresh at roof_door, one man walks a short post by the plant (aiSpawn, the listener: M49 has no humans up here,
// M48 does); after that the script drives the game ONLY through debug.input and reads state, events and probes.
//   A "the tank ladder" (quiet, slower): a sneak south of the skylight to roof_tank, the ladder, along the gallery, the lagged feed pipe down onto
//     the catwalk, a sneak along it to the bolts.
//   B "the guy wire" (fast, loud steel): a sprint north of the skylight, a hop onto the guy block, up the steel wire across the wind, the collar
//     deck, a drop onto the catwalk, a sprint along the steel.
// A real player sees the warning (the howl, the arrow): the bot reads the zone's phase the same way and braces (sneak) through each gust.
// FAILS when the route does not reach the goal, a move does not happen, the rat falls off a high part, A is noticed or loud, B is not loud or
// not faster than A by a third. Quotes (summary): the time, the loudest noise (radius, surface), the man's detections and peak meter, the gusts
// braced, the moves. Shots kurosawa_route_<r>_*.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__kurosawaRoute || 'A').toUpperCase();
const pre = `kurosawa_route_${R.toLowerCase()}`;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { route: R };
const P = Math.PI;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const fail = (reason) => {
  const odd = D.events().filter((e) => /^(ai:state|player:mode|player:blocked|player:hurt|player:blown_off)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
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
const noises = [];
const blown = [];
const seenEv = new Set();
const harvest = () => {
  for (const e of D.events()) {
    const k = `${e.t}:${e.type}:${JSON.stringify(e.data ?? {}).slice(0, 60)}`;
    if (seenEv.has(k)) continue;
    seenEv.add(k);
    if (e.type === 'noise:emit' && (!e.data.source || e.data.source === 'player') && e.data.kind !== 'squeak') noises.push({ t: e.t, radius: e.data.radius, surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos });
    else if (e.type === 'player:blown_off') blown.push(e.t);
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
const onTop = (h, tol = 0.04) => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
// ---- The typhoon as a player meets it: the warning and the push are read like the howl and the arrow; the rat braces through them.
const gustNow = () => {
  const g = D.region('gusts');
  const z = g && g.zones ? g.zones[0] : null;
  return { phase: z ? z.phase : 'quiet', shelter: !!(g && g.atRat && g.atRat.shelter) };
};
const gustLog = { braced: 0, gusts: 0 };
let lastPhase = 'quiet';
const seen = (phase) => {
  if (phase !== lastPhase) {
    if (phase === 'gust') gustLog.gusts++;
    lastPhase = phase;
  }
};
/** Holds the rat braced (sneak, stick let go) while a gust is on; on a line it keeps moving on the sneak. */
const brace = async (keepMoving) => {
  let g = gustNow();
  seen(g.phase);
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
    seen(g.phase);
  }
  D.input('sneak', false);
  return true;
};
/**
 * P7-340: waits (braced when exposed, standing still when sheltered) until the zone is quiet, a frame every pass: `brace`
 * returns at once in shelter, so `while (phase !== 'quiet') await brace()` spun on microtasks and froze the page (the same
 * loop hung harbor_route_d).
 */
const waitQuiet = async (simSec = 30) => {
  const t0 = S.clock().t;
  while (gustNow().phase !== 'quiet') {
    if (S.clock().t - t0 > simSec) throw new Error(`the gust never went quiet in ${simSec} s of sim (phase ${gustNow().phase})`);
    sample();
    if (!(await brace())) {
      stop();
      await S.frames(1);
    }
  }
};
/** Steers toward (x, z), bracing at each warning unless `noBrace` (`sneak` keeps the sneak on: a sneaking rat need not stop). */
const goto = async (x, z, o = {}) => {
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
    if (now() - t0 > (o.timeout ?? 60)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
    if (!o.sneak && !o.noBrace && (await brace())) continue;
    seen(gustNow().phase);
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
const path = async (pts, o = {}) => {
  for (const [i, [x, z]] of pts.entries()) await goto(x, z, { ...o, tol: i === pts.length - 1 ? (o.tol ?? 0.08) : (o.passTol ?? 0.14), keep: i < pts.length - 1 || o.keep });
};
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
  await S.waitSim(0.12);
};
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
  await S.waitSim(0.15);
};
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
  await S.waitSim(0.12);
};
const alongLine = async (label, tx, tz, done, o = {}) => {
  const t0 = now();
  let on = false;
  for (let i = 0; i < 9000; i++) {
    sample();
    const p = pos();
    if (mode() === 'balance') on = true;
    if (on && mode() === 'ground' && player().grounded && done(p)) break;
    if (on && mode() === 'air' && p[1] < (o.minY ?? -9)) throw new Error(`${label}: fell off the line at ${JSON.stringify(r2(p))} (${modesSince(t0).join(' ')})`);
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`${label}: timed out at ${JSON.stringify(r2(p))} ${mode()}`);
    if (o.brace) {
      const steer = () => move(tx - pos()[0], tz - pos()[2], 0.8);
      if (await brace(steer)) continue;
    }
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint);
    move(tx - p[0], tz - p[2], 0.95);
    await S.frames(1);
  }
  D.input('sneak', false);
  D.input('sprint', false);
  stop();
  if (!on) throw new Error(`${label}: never on the line (${modesSince(t0).join(' ')})`);
  const sec = +(now() - t0).toFixed(2);
  note(`${label}: done in ${sec} s at ${JSON.stringify(r2(pos()))}`);
  await S.waitSim(0.1);
  return sec;
};
const loudest = (t0) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const n of noises) if (n.t > t0 && n.radius > best.radius) best = { radius: +n.radius.toFixed(3), surface: n.surface, kind: n.kind, at: n.at ? r2(n.at) : null };
  return best;
};

try {
  if (D.state().region !== 'kurosawa_hq') return fail('region is not kurosawa_hq');
  D.ui('setting', { path: 'access.subtitles', value: false });
  clear();
  await S.freshStart('roof_door', 0.5);
  const spec = { id: 'roof_guard', archetype: 'kujo_staff', route: [{ anchor: 'post_w', wait: 2 }, { anchor: 'post_e', wait: 2 }] };
  if (!D.region('aiSpawn', { spec })) return fail('the man did not spawn');
  D.region('aiCones', { on: false });
  D.region('gusts', { seek: 'quiet' });
  const t0 = now();
  await turnTo(P / 2);
  await levelCamera(0.15);
  await S.shot(`${pre}_1`);
  const tGo = now();
  if (R === 'A') {
    await path([[7.3, 5.5], [13.7, 4.0]], { sneak: true, passTol: 0.2, tol: 0.05, timeout: 90 });
    await turnTo(P);
    await levelCamera(0.2);
    await S.shot(`${pre}_ladder`);
    await climbPole('A: the ladder', 13.7, 3.775, 1.2);
    await turnTo(P / 2);
    await levelCamera(0.2);
    await S.shot(`${pre}_gallery`);
    await goto(15.92, 3.46, { sneak: true, tol: 0.03, minY: 1.2 });
    await turnTo(0.25);
    await levelCamera(0.28);
    await S.shot(`${pre}_pipe`);
    summary.pipe = await alongLine('A: the feed pipe', 16.27, 4.85, (p) => p[1] < 1.0, { sneak: true, minY: 0.7 });
    // P6-031: stay braced on the catwalk's open south end: past the sign's edge a gust blows a standing rat off it.
    D.input('sneak', true);
    await turnTo(0);
    await levelCamera(0.2);
    await S.shot(`${pre}_catwalk`);
    await goto(16.38, 7.1, { sneak: true, tol: 0.08, minY: 0.8 });
  } else {
    await path([[7.3, 9.1], [14.6, 9.6]], { sprint: true, passTol: 0.25, tol: 0.06 });
    await turnTo(P / 2);
    await levelCamera(0.14);
    await S.shot(`${pre}_foot`);
    await waitQuiet();
    await hop('B: the guy block', 15.05, 9.6, 0.34);
    await goto(15.05, 9.56, { tol: 0.03, sneak: true, minY: 0.3, timeout: 6 });
    await turnTo(0.14);
    await levelCamera(0.25);
    await S.shot(`${pre}_wire_foot`);
    // Wait out a gust in the block's corner: a run up the wire is 2 to 3 s, a gust at its middle throws a gallop off.
    await waitQuiet();
    summary.wire = await alongLine('B: the guy wire', 15.66, 13.85, (p) => p[1] > 1.7, { sprint: true, brace: true, minY: 0.3 });
    await S.shot(`${pre}_collar`);
    await goto(16.1, 13.85, { tol: 0.06, minY: 1.7, noBrace: true });
    await dropTo('B: the catwalk', 1, 0, 0.9, { mag: 0.8 });
    await turnTo(P);
    await levelCamera(0.2);
    await S.shot(`${pre}_catwalk`);
    await goto(16.38, 7.1, { sprint: true, tol: 0.1, minY: 0.8 });
  }
  summary.seconds = +(now() - tGo).toFixed(2);
  sample();
  await turnTo(P / 2);
  await levelCamera(0.2);
  await S.shot(`${pre}_end`);
  const end = pos();
  const dist = Math.hypot(end[0] - 16.38, end[2] - 7.1);
  if (dist > 0.3 || Math.abs(end[1] - 0.9) > 0.04) return fail(`not at roof_sign (${dist.toFixed(2)} m off)`);
  summary.loudest = loudest(t0);
  summary.meterPeak = +peak.meter.toFixed(3);
  summary.topState = peak.top;
  summary.detections = states.length;
  summary.states = states.slice(0, 8);
  summary.gusts = gustLog;
  summary.blownOff = blown.length;
  const moves = allModesSince(t0);
  summary.moves = [...new Set(moves)];
  if (R === 'A') {
    if (peak.rank >= 2) return fail(`A was noticed (${states.join(', ')})`);
    // A sneak on steel rings 2.1 m (the gallery, the catwalk): half of B's gallop, and it is the only way onto the catwalk.
    if (summary.loudest.radius > 2.5) return fail(`A was loud: ${JSON.stringify(summary.loudest)}`);
    for (const m of ['climb', 'balance']) if (!moves.some((x) => x.startsWith(m))) return fail(`A: no ${m} move (${moves.join(' ')})`);
  } else {
    if (summary.loudest.radius < 3.5) return fail(`B was not loud: ${JSON.stringify(summary.loudest)}`);
    if (summary.loudest.surface !== 'metal') return fail(`B's loudest was not steel: ${JSON.stringify(summary.loudest)}`);
    if (!moves.some((x) => x.includes('balance'))) return fail(`B: no balance move (${moves.join(' ')})`);
  }
  log.push(`SUMMARY ${JSON.stringify(summary)}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(`threw: ${e && e.message}`);
}
