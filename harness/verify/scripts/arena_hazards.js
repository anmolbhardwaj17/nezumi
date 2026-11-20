// P5-027: Gonzo's arena hazards, the world side (src/world/regions/storm_drains/arenaHazards.ts). Page side (async function body),
// lockstep, night storm. Haru is driven by debug.input only (the stick and a held interact); the dummies (two grunts standing
// aware with a long stare down, Gonzo walking or staggered) are staged with region('rivals') and region('gonzo').
//   1. Valve A: Haru walks onto its painted ring, faces the wheel and HOLDS interact: `valve:turn` at the press, `valve:open`
//      3.0 s later (the sim time held quoted), the wheel turned (its angle quoted). The low ring floods: the level read every
//      1 s from the open (0 to 0.06 over 6 s, a wade) and Haru's swim flag on the walkway (never).
//   2. Framing (the camera rule, Anmol 2026-10-29), every 0.25 s of sim from the press until 1.5 s after the open: Haru whole in
//      the frame, the wheel on screen, every AI rat within 3 m of Haru on screen (his body's middle and back) and not hidden
//      behind the world (a sight ray from the lens), the lens never inside one. The actors: grunt_plat (on platform 5 past the
//      walkway's end), grunt_low (on the low ring below) and Gonzo, who walks in across the low ring from off screen (from
//      over 4 m away). Stills every 0.5 s (sheet_arena_hazards).
//   3. Valve B (Haru walks round the walkway to it, holds 3 s): the current comes on (`arena:current`, its zone 0.9 m/s east in
//      the live water). A staggered Gonzo (a perfect block's 2.0 s stagger) 5 m upstream of the outflow wall in its path is
//      caught (`gonzo:swept`) and carried into the wall: `gonzo:slam` quoted, he is knocked out (the fall). Three stills
//      (arena_hz_slam_1..3: caught, carried, against the wall).
//   4. An unstaggered Gonzo at the same spot: no sweep, no slam, he stays put (3 s); walking downstream in the current he goes at
//      x0.5 of his walk (speed quoted).
// Negative control: NEZUMI_QUERY=arenahazneg=1 turns the valve camera off (region('arena', {op: 'valveCam', on: false})): the
// camera stays behind Haru facing the wall, the grunts and Gonzo are off screen, and the framing check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]arenahazneg=1/.test(location.search) || window.__arenaHazNeg === true;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const r3 = (n) => Math.round(n * 1000) / 1000;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const P = Math.PI;
const DEG = P / 180;
const arena = () => D.region('arena');
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const why = () => `rat ${JSON.stringify(r2(pos()))} ${mode()}`;
const until = (what, fn, simSec = 10) => S.until(what, fn, simSec, { ctx: why });
const summary = { neg: NEG };
let C = [0, 0];
const at = (r, a, y = 0) => [C[0] + r * Math.sin(a * DEG), y, C[1] + r * Math.cos(a * DEG)];

const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  try {
    for (;;) {
      const p = pos();
      const d = Math.hypot(x - p[0], z - p[2]);
      if (d <= tol) break;
      if (p[1] < 0.5) throw new Error(`fell off the walkway going to ${x.toFixed(2)},${z.toFixed(2)} (${why()})`);
      if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto ${x.toFixed(2)},${z.toFixed(2)} timed out (${why()})`);
      D.input('move', stickFor(x - p[0], z - p[2], d < 0.15 ? 0.5 : (o.mag ?? 1)));
      await S.frames(1);
    }
  } finally {
    if (!o.keep) D.input('move', [0, 0]);
  }
};
/** At a valve: onto its painted ring, a nudge out to the wall (the wheel's collider stops the nose), the prompt focused. */
const toValve = async (id) => {
  const v = D.region('anchorPos', { name: id });
  await goto(v[0], v[2], { tol: 0.04, mag: 0.7, timeout: 12 });
  const a = Math.atan2(v[0] - C[0], v[2] - C[1]);
  for (let i = 0; i < 12; i++) {
    D.input('move', stickFor(Math.sin(a), Math.cos(a), 0.35));
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.25);
  await until(`${id} focused`, () => player().focus === id, 2);
};
/** Holds interact on the focused valve until `valve:open` (or 4.5 s): returns {t0, open, held}. `each(t)` runs every frame. */
const lvTrack = [];
const holdValve = async (id, each) => {
  const t0 = now();
  D.input('interact', true);
  let open = null;
  try {
    for (;;) {
      if (each) await each(t0);
      open = open ?? since(t0, 'valve:open').find((e) => e.data.id === id) ?? null;
      if (open) {
        const w = D.region('water');
        lvTrack.push([r3(now() - open.t), w.rising ? w.rising.level : null]);
      }
      if (open && (!each || now() - open.t >= 1.5)) break;
      if (now() - t0 > 6) break;
      await S.frames(1);
    }
  } finally {
    D.input('interact', false);
  }
  const turn = since(t0 - 1e-3, 'valve:turn').find((e) => e.data.id === id) ?? null;
  return { t0, turn, open, held: open && turn ? r3(open.t - turn.t) : null };
};

// ---- The framing samples (part 2) -----------------------------------------------------------------------------------------
const NEAR = 3.0;
const rows = [];
const problems = [];
const stills = [];
let lastStill = -Infinity;
const actors = {};
/** The AI rats now: id -> {pos, yaw, big}. */
const rats = () => {
  const out = {};
  for (const r of (D.region('rivals') || {}).rats || []) if (r.mode !== 'gone') out[r.id] = { pos: r.pos, yaw: r.yaw, big: false };
  const g = D.region('gonzo');
  if (g) out[g.id] = { pos: g.pos, yaw: g.yaw, big: true };
  return out;
};
const sample = async (t0, wheelAt) => {
  const t = now();
  const rs = D.region('ratScreen');
  const all = rats();
  const ids = Object.keys(all);
  // Each rat: its body's middle and its back (Gonzo is 2.0 x a rat, P7-147).
  const pts = [wheelAt];
  for (const id of ids) {
    const a = all[id];
    const h = a.big ? 2.0 : 1;
    pts.push([a.pos[0], a.pos[1] + 0.06 * h, a.pos[2]], [a.pos[0], a.pos[1] + 0.12 * h, a.pos[2]]);
  }
  const sc = D.region('screenOf', { points: pts });
  const W = sc.w;
  const H = sc.h;
  const hb = rs && rs.visible ? rs : null;
  const haru = !!hb && hb.x0 >= 0 && hb.y0 >= 0 && hb.x1 <= W && hb.y1 <= H;
  const wheel = sc.pts[0];
  const row = { t: r3(t - t0), haru, box: hb ? [hb.x0, hb.y0, hb.x1, hb.y1].map(Math.round) : null, wheel: wheel.on, guide: arena().hazards.guide, rats: {} };
  if (!haru) problems.push(`+${row.t} s Haru not whole in the frame: ${JSON.stringify(row.box)}`);
  if (!wheel.on) problems.push(`+${row.t} s the wheel off screen (${wheel.x}, ${wheel.y})`);
  ids.forEach((id, i) => {
    const a = all[id];
    const mid = sc.pts[1 + i * 2];
    const top = sc.pts[2 + i * 2];
    const d = flat(a.pos, pos());
    const st = (actors[id] = actors[id] ?? { samples: 0, near: 0, onNear: 0, minDist: Infinity, firstNear: null, offFar: 0 });
    st.samples++;
    st.minDist = Math.min(st.minDist, d);
    const on = mid.on && top.on;
    // Hidden behind the world: both points' sight rays from the lens blocked before them.
    const hidden = on && [mid, top].every((p, k) => {
      const q = k === 0 ? [a.pos[0], a.pos[1] + 0.06 * (a.big ? 1.55 : 1), a.pos[2]] : [a.pos[0], a.pos[1] + 0.12 * (a.big ? 1.55 : 1), a.pos[2]];
      const r = D.region('sightRay', { from: sc.lens, to: q });
      return r && r.clear === false && r.toi < p.dist - 0.05;
    });
    if (d <= NEAR) {
      st.near++;
      if (st.firstNear === null) st.firstNear = row.t;
      if (on && !hidden) st.onNear++;
      else problems.push(`+${row.t} s ${id} ${d.toFixed(2)} m from Haru ${hidden ? 'hidden behind the world' : `off screen (middle ${mid.on ? 'on' : 'off'} ${mid.x},${mid.y}; back ${top.on ? 'on' : 'off'})`}`);
    } else if (!on) st.offFar++;
    if (mid.front && mid.dist < 0.12) problems.push(`+${row.t} s the lens inside ${id} (${mid.dist} m)`);
    row.rats[id] = { d: r3(d), on, hidden, px: [Math.round(mid.x), Math.round(mid.y)] };
  });
  rows.push(row);
  if (t - lastStill >= 0.499) {
    lastStill = t;
    const name = `arena_hz_f_${String(stills.length).padStart(2, '0')}`;
    stills.push(name);
    await S.shot(name);
  }
};

try {
  if (D.state().region !== 'storm_drains') throw new Error('region is not storm_drains');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('movePreset', { name: 'weighty' });
  D.region('rivals', { op: 'remove' });
  D.region('gonzo', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  D.region('waterZone', { remove: 'arena_current' });
  for (const k of ['move', 'interact', 'sneak', 'sprint']) D.input(k, k === 'move' ? [0, 0] : false);
  await S.freshStart('valve_a', 0.5);
  C = arena().center;
  if (NEG) D.region('arena', { op: 'valveCam', on: false });
  const wheelA = arena().wheels.find((w) => w.id === 'valve_a').at;

  // ---- 1 + 2. Valve A with the dummies about.
  D.region('rivals', {
    op: 'spawn',
    rats: [
      { id: 'grunt_plat', at: at(6.0, 326, 0.9), yaw: 200 * DEG, aware: true, hold: 120 },
      { id: 'grunt_low', at: at(4.6, 318), yaw: 150 * DEG, aware: true, hold: 120 },
    ],
  });
  // Gonzo from the low ring's far side (over 4.5 m away, off the frame's left) to the walkway's foot near Haru.
  const gFrom = at(2.6, 355);
  const gTo = at(4.9, 310);
  D.region('gonzo', { op: 'spawn', at: gFrom, yaw: Math.atan2(gTo[0] - gFrom[0], gTo[2] - gFrom[2]) });
  summary.dummies = { grunt_plat: r2(at(6.0, 326, 0.9)), grunt_low: r2(at(4.6, 318)), gonzoFrom: r2(gFrom), gonzoTo: r2(gTo) };
  await toValve('valve_a');
  // Let the valve camera settle on the ring (the guide eases in) before the press.
  await S.waitSim(1.2);
  const wheel0 = arena().valves.find((v) => v.id === 'valve_a').wheelTurn;
  summary.focus = player().focus;
  note(`at valve A ${JSON.stringify(r2(pos()))}, focus ${player().focus}, prompt ${JSON.stringify(D.events().filter((e) => e.type === 'interact:focus').pop()?.data?.prompt ?? null)}`);
  // Gonzo sets off across the low ring (from over 3 m away, off screen) as Haru takes the wheel.
  D.region('gonzo', { op: 'walk', to: gTo });
  let next = -Infinity;
  const holdA = await holdValve('valve_a', async (t0) => {
    if (now() >= next - 1e-6) {
      next = (next === -Infinity ? now() : next) + 0.25;
      await sample(t0, wheelA);
    }
  });
  const wheel1 = arena().valves.find((v) => v.id === 'valve_a').wheelTurn;
  summary.valveA = { turn: holdA.turn ? r2(holdA.turn.data.pos) : null, opened: !!holdA.open, held: holdA.held, wheel: [wheel0, wheel1], turns: r3(Math.abs(wheel1 - wheel0) / (2 * P)) };
  note(`valve A: turn ${!!holdA.turn}, open ${!!holdA.open} after ${holdA.held} s held, the wheel ${wheel0} > ${wheel1}`);
  summary.actors = Object.fromEntries(Object.entries(actors).map(([k, v]) => [k, { ...v, minDist: r3(v.minDist) }]));
  summary.samples = rows.length;
  summary.problems = problems.slice(0, 14);
  summary.rows = rows;
  summary.sheets = sheets();
  const framingBad = problems.length > 0;
  const g = actors.gonzo;
  if (!holdA.turn) throw new Error('no valve:turn at the press');
  if (!holdA.open) throw new Error('valve A did not open within 6 s of holding');
  if (Math.abs(holdA.held - 3.0) > 0.06) throw new Error(`valve A opened after ${holdA.held} s held (want 3.0)`);
  if (Math.abs(wheel1 - wheel0) < 2 * P) throw new Error(`the wheel turned only ${r3(Math.abs(wheel1 - wheel0))} rad`);
  // The wheel turned, close: from the walkway beside it, Haru at it.
  const wp = at(6.15, 296, 0.95);
  D.setCamera({ pos: wp, target: [wheelA[0], wheelA[1] - 0.12, wheelA[2]] });
  await S.waitSim(0.1);
  await S.shot('arena_hz_wheel');

  // The flood: the level every 1 s from the open.
  const levels = [];
  const tOpen = holdA.open.t;
  for (let k = 0; k <= 7; k++) {
    // The first ones from the frames read while the hold's samples ran on (the open's own step and after).
    const early = lvTrack.find(([t]) => t >= k - 1e-6 && t < k + 0.1);
    if (early) {
      levels.push({ t: early[0], level: early[1] });
      continue;
    }
    await until(`${k} s after the open`, () => now() >= tOpen + k - 1e-6, 3);
    const w = D.region('water');
    levels.push({ t: r3(now() - tOpen), level: w.rising ? w.rising.level : null });
  }
  summary.levels = levels;
  summary.flood = since(tOpen - 0.05, 'arena:flood').map((e) => e.data);
  summary.haruSwims = player().swim === true || mode() === 'swim';
  note(`levels ${levels.map((l) => `${l.t}:${l.level}`).join(' ')}`);
  const lastLv = levels[levels.length - 1].level;
  if (Math.abs(lastLv - 0.06) > 1e-3) throw new Error(`the ring flooded to ${lastLv} (want 0.06)`);
  if (!(levels[3].level > 0.025 && levels[3].level < 0.035)) throw new Error(`the rise is not straight: ${JSON.stringify(levels)}`);
  // The grunts and Gonzo wading now: their speed factor in the flood (the x0.6 rule, Gonzo's walk measured).
  D.region('rivals', { op: 'remove' });
  const gw = D.region('gonzo');
  const wadeFrom = at(3.0, 320);
  D.region('gonzo', { op: 'place', at: wadeFrom, yaw: 0 });
  D.region('gonzo', { op: 'walk', to: at(3.0, 350) });
  await S.waitSim(0.6);
  const w0 = D.region('gonzo').pos;
  const tw0 = now();
  await S.waitSim(1.0);
  const w1 = D.region('gonzo').pos;
  summary.gonzoWade = { speed: r3(flat(w0, w1) / (now() - tw0)), walk: 0.9, feetY: gw ? gw.pos[1] : null };
  note(`Gonzo wading at ${summary.gonzoWade.speed} m/s (walk 0.9)`);
  D.setCamera('arena_flood');
  await S.waitSim(0.3);
  await S.shot('arena_hz_flooded');
  // The same view dry (the drawn 0.02 sheet only) for the level change.
  D.region('water', { level: 0 });
  await S.waitSim(0.2);
  await S.shot('arena_hz_dry');
  D.region('water', { level: 0.06 });
  await S.waitSim(0.1);
  D.region('gonzo', { op: 'remove' });

  // ---- 3. Valve B: Haru round the walkway to it (the follow camera back), the hold, the current.
  const here = pos();
  D.region('cameraPlace', { feet: here, yaw: 250 * DEG, pitch: 0.2 });
  await S.waitSim(0.4);
  // Route A's line inside the west stand and its junk steps.
  for (const [r, a] of [[6.2, 296], [6.0, 284], [5.8, 272], [5.8, 262], [5.8, 252], [6.2, 246]]) {
    const p = at(r, a);
    await goto(p[0], p[2], { tol: 0.14, keep: true, timeout: 10 });
  }
  D.input('move', [0, 0]);
  await toValve('valve_b');
  await S.waitSim(0.6);
  const holdB = await holdValve('valve_b', null);
  if (!holdB.open) throw new Error('valve B did not open within 6 s of holding');
  const curOn = since(holdB.t0, 'arena:current').find((e) => e.data.on === true);
  const zone = (D.region('water').zones || []).find((z) => z.id === 'arena_current');
  summary.valveB = { held: holdB.held, current: !!curOn, zone: zone ? { strength: zone.strength, dir: zone.dir, depth: r3(zone.depth) } : null };
  note(`valve B: open after ${holdB.held} s, current ${!!curOn}, zone ${JSON.stringify(summary.valveB.zone)}`);
  if (!curOn || !zone || Math.abs(zone.strength - 0.9) > 1e-6 || zone.dir[0] !== 1) throw new Error(`the current did not come on: ${JSON.stringify(summary.valveB)}`);
  D.setCamera('arena_current');
  await S.waitSim(0.6);
  await S.shot('arena_hz_current');

  // ---- 3b. The slam: a staggered Gonzo 5 m upstream of the outflow wall in the current's path. Each still from about 1.1 m south
  // of him, a little upstream and over the water (his size: frame him from 1 to 2 m), the wall in the last one.
  const slamShot = async (name) => {
    await S.holdNow();
    const g = D.region('gonzo');
    D.setCamera({ pos: [Math.min(g.pos[0] - 0.45, C[0] + 4.95), 0.4, g.pos[2] + 1.0], target: [g.pos[0] + 0.1, 0.07, g.pos[2]] });
    await S.frames(1);
    try {
      await S.shot(name);
    } finally {
      S.release();
    }
  };
  const face = C[0] + Math.sqrt(5.6 * 5.6);
  const x0 = face - 0.14 - 5.0;
  const lane = [x0, 0, C[1] + 0.05];
  D.region('gonzo', { op: 'spawn', at: lane, yaw: -0.5 });
  await S.waitSim(0.3);
  const ts = now();
  D.region('gonzo', { op: 'react', kind: 'stagger', sec: 2.0, parried: true });
  const swept = await until('gonzo:swept', () => since(ts, 'gonzo:swept')[0], 1.5);
  await slamShot('arena_hz_slam_1');
  const track = [];
  const slam = await until('gonzo:slam', () => {
    const gi = D.region('gonzo');
    if (gi) track.push([r3(now() - swept.t), r3(gi.pos[0] - x0)]);
    return since(ts, 'gonzo:slam')[0];
  }, 6).catch(() => null);
  summary.slam = { swept: swept.data, slam: slam ? slam.data : null, after: slam ? r3(slam.t - swept.t) : null, track: track.filter((_, i) => i % 6 === 0) };
  if (!slam) throw new Error(`no gonzo:slam (track ${JSON.stringify(track.slice(-4))})`);
  await slamShot('arena_hz_slam_3');
  const gi = D.region('gonzo');
  summary.slam.gonzo = gi ? { act: gi.act, alive: gi.alive, pos: r2(gi.pos) } : null;
  note(`slam ${JSON.stringify(slam.data)} after ${summary.slam.after} s; Gonzo ${JSON.stringify(summary.slam.gonzo)}`);
  if (!(slam.data.carried > 4.8 && slam.data.carried < 5.2)) throw new Error(`carried ${slam.data.carried} m (want about 5)`);
  if (!gi || gi.act !== 'fall' || gi.alive) throw new Error(`Gonzo not knocked out: ${JSON.stringify(summary.slam.gonzo)}`);
  // The middle frame: the same carry staged again, shot at half way.
  D.region('gonzo', { op: 'spawn', at: lane, yaw: -0.5 });
  await S.waitSim(0.3);
  const ts2 = now();
  D.region('gonzo', { op: 'react', kind: 'stagger', sec: 2.0, parried: true });
  await until('the carry half way', () => {
    const g2 = D.region('gonzo');
    return g2 && g2.pos[0] - x0 >= 2.5;
  }, 4);
  await slamShot('arena_hz_slam_2');
  const slam2 = await until('the second gonzo:slam', () => since(ts2, 'gonzo:slam')[0], 4);
  summary.slam.second = slam2.data;

  // ---- 4. Not staggered: the current only slows him.
  D.region('gonzo', { op: 'spawn', at: lane, yaw: -0.5 });
  await S.waitSim(0.2);
  const tu = now();
  const u0 = D.region('gonzo').pos;
  await S.waitSim(3.0);
  const u1 = D.region('gonzo').pos;
  const sweptU = since(tu, 'gonzo:swept').length + since(tu, 'gonzo:slam').length;
  D.region('gonzo', { op: 'walk', to: [x0 + 3, 0, lane[2]] });
  await S.waitSim(0.6);
  const v0 = D.region('gonzo').pos;
  const tv = now();
  await S.waitSim(1.0);
  const v1 = D.region('gonzo').pos;
  summary.unstaggered = { moved: r3(flat(u0, u1)), events: sweptU, act: D.region('gonzo').act, walkInCurrent: r3(flat(v0, v1) / (now() - tv)) };
  note(`unstaggered: moved ${summary.unstaggered.moved} m in 3 s, sweep/slam events ${sweptU}, walking in the current ${summary.unstaggered.walkInCurrent} m/s`);
  if (sweptU > 0 || summary.unstaggered.moved > 0.02) throw new Error(`an unstaggered Gonzo was carried: ${JSON.stringify(summary.unstaggered)}`);
  D.region('gonzo', { op: 'remove' });

  note(`${rows.length} framing samples; ${Object.entries(actors).map(([k, v]) => `${k} near ${v.near} on ${v.onNear} min ${v.minDist.toFixed(2)} m`).join('; ')}`);
  if (framingBad) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 3).join('; ')}`, log, summary };
  if (!g || g.near < 3 || g.firstNear === null || g.firstNear <= 0) return { ok: false, reason: `Gonzo never walked in from over ${NEAR} m (${JSON.stringify(g)})`, log, summary };
  return { ok: true, log, summary, metrics: { samples: rows.length, held: holdA.held, level: lastLv, carried: slam.data.carried } };
} catch (e) {
  summary.problems = problems.slice(0, 14);
  summary.rows = rows;
  summary.sheets = sheets();
  return { ok: false, reason: `${String((e && e.message) || e)} | ${log.slice(-3).join(' / ')}`, log, summary };
} finally {
  for (const k of ['interact', 'sneak', 'sprint']) D.input(k, false);
  D.input('move', [0, 0]);
  if (NEG) D.region('arena', { op: 'valveCam', on: true });
}

function sheets() {
  const out = [];
  for (let i = 0; i < stills.length; i += 5) out.push({ label: `+${(i / 2).toFixed(1)} s`, shots: stills.slice(i, i + 5) });
  return out.length ? [{ name: 'sheet_arena_hazards', title: `Arena valve A: the valve camera${NEG ? ' (negative control: valve camera off)' : ''}`, subtitle: 'a still every 0.5 s of sim from the press to 1.5 s after the open (sampled every 0.25 s): the wheel, Haru, two grunts, Gonzo walking in', times: Array.from({ length: 5 }, (_, k) => `+${(k / 2).toFixed(1)} s`), tile: [320, 180], rows: out }] : [];
}
