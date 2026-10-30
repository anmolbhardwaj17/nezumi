// P5-010 M31 framing (the camera rule, Anmol 2026-10-29: every actor, the whole duration, actors that move). Page-side: the body
// of an async function; the scenario runs in lockstep. Staging: the debug start of M31 (the Chapter 4 card marked seen) and a
// respawn on the south quay at the ferry's end (reach_quay); then input only: the hop onto the ferry when it waits there, the
// ride up the whole canal past both sentry towers, the hop off onto the north quay, the walk to the canal's head and the swim
// down the current to the south quay.
// Sampled every 0.25 s of sim from the hop to the climb out (the region's `screenOf` projects world points with the live
// camera; `ratScreen` is Haru's drawn box):
//   - Haru: his box whole in the frame (all samples, from the first input of the hop: the landing on the lid's south edge with
//     the quay face behind him is sampled too, P5-010 attempt 2) and never under the subtitle box (subtitles on).
//   - The arm (cameraInfo.length) read every frame from the landing on: never under 0.5 m (P5-060, CAMERA.rim).
//   - The ferry: its deck's middle on screen on 95% or more of the ride samples.
//   - The lamp cones: a sentry lamp's lens or its lit spot on the shelf on screen on 50% or more of the ride samples while the
//     ferry is between the towers (z -6.5 to -13).
//   - Every camp rat (the sentries and the moving patrol pair): projected each sample; one that comes into the lens from off
//     screen is counted (quoted); none may hold the lens inside it (0.12 m) or hide Haru (on his box and nearer the lens).
// Negative control: NEZUMI_QUERY=m31frameneg=1 holds the camera on the east wall all ride long: the lamps leave the lens and
// the check must FAIL. Stills m31_frame_<nn> every 1 s; sheet sheet_m31_framing.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const NEG = new URLSearchParams(location.search).get('m31frameneg') === '1';
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-5).join(' / ')}`, log, summary: { ...summary, sheets: sheets() } });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r3 = (n) => Math.round(n * 1000) / 1000;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const move = (dx, dz, mag = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx / len) * right[0] + (dz / len) * right[1]) * mag, ((dx / len) * fwd[0] + (dz / len) * fwd[1]) * mag]);
};
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && pos().map(r3))} ${player() && mode()}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const raft = (id) => (D.region('rafts').rafts || []).find((r) => r.id === id);
const camp = () => D.region('camp') || { rats: [] };
let lookSign = 0;
const lookStep = (target) => {
  const d = wrap(target - D.region('cameraYaw'));
  D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, d * 3)), 0]);
  return Math.abs(d) < 0.06;
};
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = D.region('cameraYaw');
    D.input('look', [1, 0]);
    await S.frames(6);
    D.input('look', [0, 0]);
    await S.frames(4);
    lookSign = Math.sign(wrap(D.region('cameraYaw') - y0)) || 1;
  }
  for (let i = 0; i < 300 && !lookStep(target); i++) await S.frames(1);
  D.input('look', [0, 0]);
  await S.frames(6);
};

// ---- The samples.
const rows = [];
const shots = { board: [], ride: [], swim: [] };
const seen = new Map();
const entered = [];
const problems = [];
let lastShot = -Infinity;
let shotN = 0;
// P5-060: the arm (pivot to lens, cameraInfo.length) every frame from the landing on the ferry: never under ARM.
const ARM = 0.5;
let armOn = false;
let minArm = Infinity;
let minArmAt = null;
const armFrame = (leg) => {
  if (!armOn) return;
  const ci = D.region('cameraInfo');
  if (ci.length < minArm) {
    minArm = ci.length;
    minArmAt = { leg, t: r3(S.clock().t), rat: pos().map(r3), mode: mode(), cam: ci.pos.map(r3), lift: r3(ci.lift), rim: ci.rim };
  }
};
const sample = async (leg) => {
  const t = S.clock().t;
  const rs = D.region('ratScreen');
  const box = D.region('ratBox');
  const f = raft('ferry');
  const rats = camp().rats;
  const lamps = rats.filter((r) => r.lamp && r.lamp.lens);
  const pts = [f ? [f.pos[0], f.pos[1], f.pos[2]] : [0, -50, 0], ...lamps.flatMap((r) => [r.lamp.lens, r.lamp.aim]), ...rats.map((r) => [r.pos[0], r.pos[1] + 0.05, r.pos[2]]), pos()];
  const sc = D.region('screenOf', { points: pts });
  const P = sc.pts;
  const ferryOn = !!f && P[0].on;
  const lampOn = lamps.some((_, i) => P[1 + i * 2].on || P[2 + i * 2].on);
  const ratPts = P.slice(1 + lamps.length * 2, 1 + lamps.length * 2 + rats.length);
  const haruDist = P[P.length - 1].dist;
  const W = sc.w;
  const H = sc.h;
  const hb = rs && rs.visible ? rs : null;
  const inFrame = !!hb && hb.x0 >= 0 && hb.y0 >= 0 && hb.x1 <= W && hb.y1 <= H;
  const sub = document.querySelector('.subtitle-box');
  const q = sub && !sub.hidden ? sub.getBoundingClientRect() : null;
  const subOver = !!(q && hb && hb.x0 < q.right - 2 && hb.x1 > q.left + 2 && hb.y0 < q.bottom - 2 && hb.y1 > q.top + 2);
  const row = { leg, t: r3(t), z: r3(pos()[2]), mode: mode(), arm: r3(D.region('cameraInfo').length), inFrame, subOver, ferryOn, lampOn, ratsOn: [] };
  rats.forEach((r, i) => {
    const p = ratPts[i];
    const was = seen.get(r.id) ?? null;
    if (p.on) row.ratsOn.push(r.id);
    if (was === false && p.on) entered.push({ id: r.id, t: r3(t), leg });
    seen.set(r.id, p.on);
    if (p.front && p.dist < 0.12) problems.push(`${t.toFixed(2)} s the lens is inside ${r.id} (${p.dist} m)`);
    if (hb && p.on && p.x > hb.x0 && p.x < hb.x1 && p.y > hb.y0 && p.y < hb.y1 && p.dist < haruDist - 0.05) problems.push(`${t.toFixed(2)} s ${r.id} hides Haru`);
  });
  if (!inFrame) problems.push(`${t.toFixed(2)} s Haru not whole in the frame: ${JSON.stringify(hb || box)} rat ${JSON.stringify(pos().map(r3))} ${mode()} cam ${JSON.stringify(D.region('cameraInfo')).slice(0, 700)}`);
  if (subOver) problems.push(`${t.toFixed(2)} s the subtitle box is over Haru`);
  rows.push(row);
  if (t - lastShot >= 0.999) {
    lastShot = t;
    const name = `m31_frame_${String(shotN++).padStart(2, '0')}`;
    shots[leg].push(name);
    await S.shot(name);
  }
};
/** Waits `sec` of sim, sampling every 0.25 s; `fn` runs each frame (steering), and ends the wait early when it returns true. */
const sampled = async (leg, sec, fn) => {
  const t0 = S.clock().t;
  let next = t0;
  for (;;) {
    const now = S.clock().t;
    armFrame(leg);
    if (now >= next) {
      await sample(leg);
      next += 0.25;
    }
    if (fn && fn()) return true;
    if (now - t0 > sec) return false;
    await S.frames(1);
  }
};
function sheets() {
  const all = [...shots.board.map((n) => ['board', n]), ...shots.ride.map((n) => ['ride', n]), ...shots.swim.map((n) => ['swim', n])];
  const out = [];
  for (let i = 0; i < all.length; i += 10) {
    const part = all.slice(i, i + 10);
    const legs = [...new Set(part.map(([l]) => l))].join(', ');
    out.push({ label: `${i}-${i + part.length - 1} s (${legs})`, shots: part.map(([, n]) => n) });
  }
  return out.length ? [{ name: 'sheet_m31_framing', title: `M31 framing${NEG ? ' (negative control: camera held on the east wall)' : ''}`, subtitle: 'a still every 1 s of sim; every 0.25 s sampled in the summary', times: Array.from({ length: 10 }, (_, k) => `+${k} s`), tile: [320, 180], rows: out }] : [];
}

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M31');
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  D.region('aiCones', { on: false });
  D.respawn('reach_quay');
  await S.frames(20);
  await until('standing on the south quay', () => mode() === 'ground' && player().grounded, 4);
  await turnTo(Math.PI);

  // ---- The hop onto the ferry when it waits at the quay.
  await until('the ferry waiting at the south quay', () => {
    const f = raft('ferry');
    return !!f && f.s < 0.02 && f.dwell > 0.75;
  }, 90);
  // P5-060: sampled from the first input of the hop (the landing on the lid's south edge, the quay face right behind Haru,
  // is where the arm used to collapse), through the walk to the deck's middle.
  let fr = 0;
  let landedAt = null;
  const onDeck = await sampled('board', 6, () => {
    fr++;
    if (fr <= 9) {
      move(0, -1);
      D.input('jump', fr > 4);
      return false;
    }
    D.input('jump', false);
    if (!landedAt) {
      move(0, -1, 0.5);
      if (raft('ferry').rider && mode() === 'ground') {
        landedAt = { t: r3(S.clock().t), rat: pos().map(r3) };
        armOn = true;
      }
      return false;
    }
    // On to the deck's middle, then still for 0.5 s.
    const f = raft('ferry');
    if (pos()[2] >= f.pos[2] + 0.02) {
      move(f.pos[0] - pos()[0], -1, 0.6);
      landedAt.mid = null;
      return false;
    }
    D.input('move', [0, 0]);
    if (landedAt.mid === undefined || landedAt.mid === null) landedAt.mid = S.clock().t;
    return S.clock().t - landedAt.mid > 0.5;
  });
  D.input('move', [0, 0]);
  if (!landedAt || !onDeck) return fail(`the hop did not land on the ferry and reach its middle (${JSON.stringify(pos().map(r3))} ${mode()})`);
  summary.landed = { t: landedAt.t, rat: landedAt.rat };
  note(`landed on the ferry at ${JSON.stringify(landedAt.rat)}, on its middle at ${JSON.stringify(pos().map(r3))}${NEG ? ' (negative control: the camera to the east wall)' : ''}`);

  // ---- The ride, sampled.
  const EAST = Math.PI / 2;
  const tR = S.clock().t;
  await sampled('ride', 120, () => {
    if (pos()[1] < 0.06) throw new Error(`fell off the ferry at ${JSON.stringify(pos().map(r3))}`);
    if (NEG) lookStep(-EAST);
    const f = raft('ferry');
    return f.s > f.len - 0.02 && f.dwell > 0.3;
  });
  D.input('look', [0, 0]);
  summary.ride = r3(S.clock().t - tR);
  // Off the deck north onto the quay.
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
  await until('on the north quay', () => {
    move(0, -1, 0.6);
    return mode() === 'ground' && player().grounded && pos()[2] < -14.02 && Math.abs(pos()[1] - 0.14) < 0.03;
  }, 4);
  D.input('move', [0, 0]);
  note(`on the north quay at ${JSON.stringify(pos().map(r3))} after a ${summary.ride} s ride`);

  // ---- To the canal's head, then the swim down the current, sampled from the first stroke to the climb out.
  const tW = S.clock().t;
  for (;;) {
    const p = pos();
    if (Math.hypot(-0.02 - p[0], -14.3 - p[2]) < 0.06) break;
    if (S.clock().t - tW > 15) throw new Error(`the walk to the canal's head timed out at ${JSON.stringify(p.map(r3))}`);
    move(-0.02 - p[0], -14.3 - p[2], 0.7);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.2);
  note(`at the canal's head ${JSON.stringify(pos().map(r3))}`);
  await turnTo(0);
  await until('in the water', () => {
    move(0, 1);
    return mode() === 'swim';
  }, 4);
  const tS = S.clock().t;
  let swum = false;
  const out = await sampled('swim', 60, () => {
    const p = pos();
    if (mode() === 'swim') swum = true;
    move(-0.02 - p[0], 1.0);
    return swum && mode() === 'ground' && player().grounded && p[1] > 0.12 && p[2] > -5.42;
  });
  D.input('move', [0, 0]);
  summary.swim = r3(S.clock().t - tS);
  if (!out) return fail(`the swim home did not reach the south quay (${JSON.stringify(pos().map(r3))} ${mode()})`);

  // ---- The verdict.
  const ride = rows.filter((r) => r.leg === 'ride');
  const between = ride.filter((r) => r.z < -6.5 && r.z > -13);
  const share = (rs, k) => (rs.length ? rs.filter((r) => r[k]).length / rs.length : 0);
  summary.samples = { all: rows.length, board: rows.filter((r) => r.leg === 'board').length, ride: ride.length, swim: rows.filter((r) => r.leg === 'swim').length, between: between.length };
  summary.minArm = r3(minArm);
  summary.minArmAt = minArmAt;
  summary.haruInFrame = r3(share(rows, 'inFrame'));
  summary.subtitleOverHaru = rows.filter((r) => r.subOver).length;
  summary.ferryInView = r3(share(ride, 'ferryOn'));
  summary.lampInView = r3(share(between, 'lampOn'));
  summary.actorsEntered = entered;
  summary.actorsSeen = [...new Set(rows.flatMap((r) => r.ratsOn))];
  summary.problems = problems.slice(0, 12);
  summary.firstLast = [rows[0] && rows[0].t, rows.at(-1) && rows.at(-1).t];
  summary.sheets = sheets();
  note(`samples ${JSON.stringify(summary.samples)} min arm ${summary.minArm} haru ${summary.haruInFrame} ferry ${summary.ferryInView} lamps ${summary.lampInView} entered ${entered.length} problems ${problems.length}`);
  if (problems.length) return fail(`framing: ${problems.slice(0, 3).join('; ')}`);
  if (minArm < ARM) return fail(`the arm went down to ${r3(minArm)} m (${JSON.stringify(minArmAt)})`);
  if (summary.ferryInView < 0.95) return fail(`the ferry was in view on only ${summary.ferryInView} of the ride samples`);
  if (summary.lampInView < 0.5) return fail(`a sentry lamp was in view on only ${summary.lampInView} of the samples between the towers`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String((e && e.message) || e));
} finally {
  D.input('move', [0, 0]);
  D.input('jump', false);
  D.input('look', [0, 0]);
}
