// P5-083: the koban keypad camera keeps the alarm officer's torso in frame (scenario koban_alarm_cam). Page side: the body of an
// async function; lockstep. Staging: Haru fresh at the `keypad` anchor (the floor east of the evidence pad), the staff schedule
// live, the pad given a code (a fresh save has none until M26). After that the script drives the game ONLY through
// debug.input (the stick, sneak) and reads state, events and probes (region('heist'), region('kobanStaff'), region('aiState'),
// region('ratScreen'), region('screenOf'), region('cameraInfo')).
//   Haru sneaks onto the pad and stands still on #, *, # (three wrongs in a row: heist:alarm). The staff send the nearest officer
//   (koban/staff.ts, a search: a moving actor from off screen) to the pad. Haru waits on # (no look input) while he walks in
//   from the front counter, searches by the pad, and walks back out.
// Framing (the camera rule, Anmol 2026-10-29): every 0.25 s of sim from the alarm until the officer is back over 3.5 m away
// after his arrival (the whole walk in, the search and the walk out): Haru whole in the frame; once the officer is within 3 m
// (flat) his torso in the frame: his belt (1.0 m over his feet) and his chest (1.3 m) both on screen; the lens never inside
// him; he never hides Haru (a point of him on Haru's box nearer the lens than Haru). Arrival: within 0.45 m of `off_pad`
// with his legs still. Stills every 0.5 s (sheet_koban_alarm_cam).
// Negative control: NEZUMI_QUERY=kobanalarmneg=1 turns the pad camera's officer framing off (region('heist', {op: 'threatCam',
// on: false})): the camera keeps looking along the pad at the door, and the torso check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]kobanalarmneg=1/.test(location.search) || window.__kobanAlarmNeg === true;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const r3 = (n) => Math.round(n * 1000) / 1000;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const heist = () => D.region('heist');
const pad = () => heist().keypads[0];
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const why = () => `rat ${JSON.stringify(r2(pos()))} ${player().mode}`;
const until = (what, fn, simSec = 10) => S.until(what, fn, simSec, { ctx: why });
const summary = { neg: NEG };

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
  const w0 = performance.now();
  D.input('sneak', !!o.sneak);
  try {
    for (;;) {
      const p = pos();
      const d = Math.hypot(x - p[0], z - p[2]);
      if (d <= tol) break;
      if (now() - t0 > 20 || performance.now() - w0 > 90000) throw new Error(`goto ${x.toFixed(2)},${z.toFixed(2)} timed out (${why()})`);
      D.input('move', stickFor(x - p[0], z - p[2], d < 0.12 ? 0.35 : 1));
      await S.frames(1);
    }
  } finally {
    D.input('move', [0, 0]);
    D.input('sneak', false);
  }
};
const plateOf = (key) => pad().plates.find((p) => p.key === key);
/** Stands still on plate `key` until the pad answers: returns that event. */
const stepOn = async (key) => {
  const pl = plateOf(key);
  if (!pl) throw new Error(`no plate ${key}`);
  const t0 = now();
  await goto(pl.pos[0], pl.pos[2], { tol: 0.03, sneak: true });
  return until(`the pad to answer ${key}`, () => since(t0).find((x) => x.type === 'keypad:digit' || x.type === 'keypad:wrong'), 3);
};

// ---- The framing samples ------------------------------------------------------------------------------------------------
const NEAR = 3;
const rows = [];
const problems = [];
const stills = [];
let lastStill = -Infinity;
const off = { id: null, samples: 0, near: 0, torso: 0, firstNear: null, arrived: null, minDist: Infinity, minLens: Infinity, states: [] };
const officerInfo = () => (off.id ? (D.region('aiState', { id: off.id }) || [])[0] || null : null);
const sample = async (tA) => {
  const t = now();
  const o = officerInfo();
  const rs = D.region('ratScreen');
  const ci = D.region('cameraInfo') || {};
  // The officer (a 1.7 m man beside a 0.2 m rat): shins (0.25 m), belt (1.0 m), chest (1.3 m) over his feet.
  const pts = o ? [0.25, 1.0, 1.3].map((h) => [o.pos[0], o.pos[1] + h, o.pos[2]]) : [];
  const sc = D.region('screenOf', { points: [...pts, pos()] });
  const W = sc.w;
  const H = sc.h;
  const hb = rs && rs.visible ? rs : null;
  const haru = !!hb && hb.x0 >= 0 && hb.y0 >= 0 && hb.x1 <= W && hb.y1 <= H;
  const row = { t: r3(t - tA), rat: r2(pos()), haru, box: hb ? [hb.x0, hb.y0, hb.x1, hb.y1].map(Math.round) : null, cam: { yaw: r3(ci.camYaw ?? 0), arm: r3(ci.length ?? 0) }, officer: null };
  if (!haru) problems.push(`+${row.t} s Haru not whole in the frame: ${JSON.stringify(row.box)}`);
  if (o) {
    const d = flat(o.pos, pos());
    const [shin, belt, chest] = sc.pts;
    const haruLens = sc.pts[sc.pts.length - 1].dist;
    off.samples++;
    off.minDist = Math.min(off.minDist, d);
    if (off.states[off.states.length - 1] !== o.state) off.states.push(o.state);
    const torso = belt.on && chest.on;
    if (d <= NEAR) {
      off.near++;
      if (off.firstNear === null) off.firstNear = row.t;
      if (torso) off.torso++;
      else problems.push(`+${row.t} s the officer ${d.toFixed(2)} m away, torso not in the frame (belt ${belt.on ? 'on' : 'off'} ${belt.x},${belt.y}; chest ${chest.on ? 'on' : 'off'} ${chest.x},${chest.y})`);
    }
    for (const p of [shin, belt, chest]) {
      off.minLens = Math.min(off.minLens, p.dist);
      if (p.front && p.dist < 0.3) problems.push(`+${row.t} s the lens is inside the officer (${p.dist} m)`);
      if (hb && p.on && p.x > hb.x0 && p.x < hb.x1 && p.y > hb.y0 && p.y < hb.y1 && p.dist < haruLens - 0.05) problems.push(`+${row.t} s the officer hides Haru`);
    }
    row.officer = { pos: r2(o.pos), d: r3(d), state: o.state, legs: o.legs, torso, belt: [belt.x, belt.y], chest: [chest.x, chest.y] };
  }
  rows.push(row);
  if (t - lastStill >= 0.499) {
    lastStill = t;
    const name = `koban_alarm_f_${String(stills.length).padStart(2, '0')}`;
    stills.push(name);
    await S.shot(name);
  }
};

try {
  if (D.state().region !== 'koban') throw new Error('region is not koban');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('movePreset', { name: 'weighty' });
  await S.freshStart('keypad', 0.5);
  D.region('heist', { op: 'reset' });
  D.region('heist', { op: 'code', code: '4821' });
  if (NEG) D.region('heist', { op: 'threatCam', on: false });
  const t0 = now();
  const wrongs = [];
  for (const k of ['#', '*', '#']) {
    const e = await stepOn(k);
    wrongs.push(`${e.type} ${e.data.key} w${e.data.wrongs}${e.data.alarm ? ' ALARM' : ''}`);
  }
  const alarm = await until('heist:alarm', () => since(t0, 'heist:alarm')[0], 1);
  const tA = now();
  summary.wrongs = wrongs;
  note(`heist:alarm ${JSON.stringify(alarm.data)}`);
  off.id = await until('an officer dispatched', () => (D.region('kobanStaff') || {}).dispatched, 1);
  note(`dispatched ${off.id} from ${JSON.stringify(r2(officerInfo().pos))} (${officerInfo().state})`);
  const stop = D.region('anchorPos', { name: 'off_pad' });
  // Haru waits on # (no input) from the alarm until the officer has come, searched and walked back out past 3.5 m.
  let next = tA;
  const w0 = performance.now();
  for (;;) {
    if (now() >= next) {
      next += 0.25;
      await sample(tA);
      const o = officerInfo();
      if (o && off.arrived === null && flat(o.pos, stop) < 0.45 && o.legs === 'idle') {
        off.arrived = r3(now() - tA);
        note(`the officer stopped at the pad ${JSON.stringify(r2(o.pos))} ${flat(o.pos, pos()).toFixed(2)} m from Haru`);
        await S.shot('koban_alarm_officer');
      }
      if (o && off.arrived !== null && flat(o.pos, pos()) > 3.5) break;
    }
    if (now() - tA > 30 || performance.now() - w0 > 240000) throw new Error(`the officer did not come and go in 30 s of sim (arrived ${off.arrived}, ${JSON.stringify(officerInfo() && r2(officerInfo().pos))})`);
    if (player().mode === 'caught') throw new Error('Haru was caught on the pad');
    await S.frames(1);
  }
  summary.officer = { ...off, minDist: r3(off.minDist), minLens: r3(off.minLens) };
  summary.problems = problems.slice(0, 12);
  summary.rows = rows;
  summary.sheets = sheets();
  note(`${rows.length} samples; officer within ${NEAR} m in ${off.near}, torso in frame in ${off.torso}; arrived +${off.arrived} s; closest ${off.minDist.toFixed(2)} m; states ${off.states.join(' > ')}`);
  if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 3).join('; ')}`, log, summary };
  if (off.arrived === null) return { ok: false, reason: 'the officer never stopped at the pad', log, summary };
  if (off.near < 8) return { ok: false, reason: `the officer was within ${NEAR} m only ${off.near} samples`, log, summary };
  return { ok: true, log, summary, metrics: { samples: rows.length, near: off.near, torso: off.torso, arrived: off.arrived, minDist: summary.officer.minDist } };
} catch (e) {
  summary.problems = problems.slice(0, 12);
  summary.rows = rows;
  summary.sheets = sheets();
  return { ok: false, reason: `${String((e && e.message) || e)} | ${log.slice(-3).join(' / ')}`, log, summary };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  if (NEG) D.region('heist', { op: 'threatCam', on: true });
}

function sheets() {
  const out = [];
  for (let i = 0; i < stills.length; i += 8) out.push({ label: `+${(i / 2).toFixed(0)} s`, shots: stills.slice(i, i + 8) });
  return out.length ? [{ name: 'sheet_koban_alarm_cam', title: `Koban keypad alarm: the officer framing${NEG ? ' (negative control: officer framing off)' : ''}`, subtitle: 'a still every 0.5 s of sim from the alarm (every 0.25 s sampled): the officer walks in, searches by the pad, walks out', times: Array.from({ length: 8 }, (_, k) => `+${(k / 2).toFixed(1)} s`), tile: [320, 180], rows: out }] : [];
}
