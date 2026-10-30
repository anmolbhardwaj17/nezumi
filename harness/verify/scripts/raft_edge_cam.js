// P5-060 raft edge camera (the camera rule, Anmol 2026-10-29: every actor, the whole duration, actors that move). Page-side:
// the body of an async function; the scenario runs in lockstep. Staging: the debug start of M31 (the Chapter 4 card marked
// seen), the camp rats' cones off, a respawn on the south quay at the ferry's end (reach_quay); then input only.
//   Leg "board": a short hop from the quay's edge when the ferry waits there, so Haru lands on the lid's south edge with the
//     quay face (14 cm of brick over the deck) right behind him; then he stands still while the ferry pulls away north.
//   Leg "gap": the ferry gone, Haru walks off the quay's edge into the water beside the face and treads water there, then
//     swims a little west along the face (water next to a wall, the camera's worst spot).
// Sampled every 0.25 s of sim from the jump press to the end of each leg (the arm, cameraInfo.length, also read every frame):
//   - Haru: his drawn box whole in the frame on every sample.
//   - The arm (pivot to lens) never under 0.5 m on any frame from the landing on (the lens never pressed to the quay face).
//   - The ferry (the moving actor under him, then pulling away) and the camp rats are projected each sample: the lens is
//     never inside one (0.12 m), and none hides Haru.
// Negative control: NEZUMI_QUERY=raftcamneg=1 turns the rig's low rim lift (CAMERA.rim) off: the arm pulls in against the
// quay face and the check must FAIL. Stills raft_edge_<nn> every 0.5 s; sheet sheet_raft_edge_cam.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const NEG = new URLSearchParams(location.search).get('raftcamneg') === '1';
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
const shots = { board: [], gap: [] };
const problems = [];
const minArm = { board: Infinity, gap: Infinity };
const minAt = { board: null, gap: null };
const ARM = 0.5;
let lastShot = -Infinity;
let shotN = 0;
let armOn = false;
/** Every frame: the arm from the landing on (`armOn`), the worst one quoted with where the lens was. */
const armFrame = (leg) => {
  if (!armOn) return;
  const ci = D.region('cameraInfo');
  if (ci.length < minArm[leg]) {
    minArm[leg] = ci.length;
    minAt[leg] = { t: r3(S.clock().t), rat: pos().map(r3), mode: mode(), cam: ci.pos.map(r3), pivot: ci.pivot.map(r3), lift: r3(ci.lift), desired: r3(ci.desired), rim: ci.rim, through: ci.through };
  }
};
const sample = async (leg) => {
  const t = S.clock().t;
  const rs = D.region('ratScreen');
  const f = raft('ferry');
  const rats = camp().rats;
  const pts = [f ? [f.pos[0], f.pos[1], f.pos[2]] : [0, -50, 0], ...rats.map((r) => [r.pos[0], r.pos[1] + 0.05, r.pos[2]]), pos()];
  const sc = D.region('screenOf', { points: pts });
  const P = sc.pts;
  const W = sc.w;
  const H = sc.h;
  const hb = rs && rs.visible ? rs : null;
  const inFrame = !!hb && hb.x0 >= 0 && hb.y0 >= 0 && hb.x1 <= W && hb.y1 <= H;
  const haruDist = P[P.length - 1].dist;
  const ci = D.region('cameraInfo');
  const row = { leg, t: r3(t), rat: pos().map(r3), mode: mode(), arm: r3(ci.length), lift: r3(ci.lift), rim: ci.rim, pitch: r3(ci.pitch), drop: ci.framing.drop, anchor: ci.framing.anchor, guard: ci.framing.guard, over: ci.overlook, yaw: r3(ci.camYaw), inFrame, ferryOn: P[0].on, ferryDist: r3(P[0].dist) };
  if (f && P[0].front && P[0].dist < 0.12) problems.push(`${t.toFixed(2)} s the lens is inside the ferry (${P[0].dist} m)`);
  rats.forEach((r, i) => {
    const p = P[1 + i];
    if (p.front && p.dist < 0.12) problems.push(`${t.toFixed(2)} s the lens is inside ${r.id} (${p.dist} m)`);
    if (hb && p.on && p.x > hb.x0 && p.x < hb.x1 && p.y > hb.y0 && p.y < hb.y1 && p.dist < haruDist - 0.05) problems.push(`${t.toFixed(2)} s ${r.id} hides Haru`);
  });
  if (!inFrame) problems.push(`${t.toFixed(2)} s (${leg}) Haru not whole in the frame: ${JSON.stringify(hb)} rat ${JSON.stringify(pos().map(r3))} ${mode()} arm ${r3(ci.length)}`);
  rows.push(row);
  if (t - lastShot >= 0.499) {
    lastShot = t;
    const name = `raft_edge_${String(shotN++).padStart(2, '0')}`;
    shots[leg].push(name);
    await S.shot(name);
  }
};
/** Waits `sec` of sim, sampling every 0.25 s and the arm every frame; `fn` runs each frame and ends the wait when true. */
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
    if (fn && fn(now - t0)) return true;
    if (now - t0 > sec) return false;
    await S.frames(1);
  }
};
function sheets() {
  const all = [...shots.board.map((n) => ['board', n]), ...shots.gap.map((n) => ['gap', n])];
  const out = [];
  for (let i = 0; i < all.length; i += 8) {
    const part = all.slice(i, i + 8);
    const legs = [...new Set(part.map(([l]) => l))].join(', ');
    out.push({ label: `${(i / 2).toFixed(1)} s on (${legs})`, shots: part.map(([, n]) => n) });
  }
  return out.length ? [{ name: 'sheet_raft_edge_cam', title: `Raft edge camera${NEG ? ' (negative control: rim lift off)' : ''}`, subtitle: 'a still every 0.5 s of sim; every 0.25 s sampled, the arm every frame', times: Array.from({ length: 8 }, (_, k) => `+${(k / 2).toFixed(1)} s`), tile: [320, 180], rows: out }] : [];
}

try {
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M31');
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  D.region('aiCones', { on: false });
  D.region('rimLiftOff', { on: NEG });
  D.respawn('reach_quay');
  await S.frames(20);
  await until('standing on the south quay', () => mode() === 'ground' && player().grounded, 4);
  await turnTo(Math.PI);
  // To the quay's very edge (the face is at z -5.4), so the hop is a short one onto the lid's south edge.
  for (let i = 0; i < 120 && pos()[2] > -5.36; i++) {
    move(0.42 - pos()[0], -1, 0.35);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.3);
  await turnTo(Math.PI);
  note(`at the quay's edge ${JSON.stringify(pos().map(r3))}${NEG ? ' (negative control: rim lift off)' : ''}`);

  // ---- Leg 1: the short hop onto the ferry's south edge.
  await until('the ferry waiting at the south quay', () => {
    const f = raft('ferry');
    return !!f && f.s < 0.02 && f.dwell > 0.6;
  }, 90);
  let pressed = 0;
  let landed = null;
  let lastTag = '';
  const okBoard = await sampled('board', 9, (dt) => {
    if (pressed < 3) {
      move(0, -1, 0.5);
      D.input('jump', pressed === 0 || pressed === 1);
      pressed++;
      return false;
    }
    D.input('jump', false);
    const fz = raft('ferry');
    const tag = `${mode()} g${player().grounded ? 1 : 0} r${fz.rider ? 1 : 0}`;
    if (tag !== lastTag) {
      lastTag = tag;
      note(`${tag} rat ${JSON.stringify(pos().map(r3))} ferry ${JSON.stringify(fz.pos.map(r3))} s ${r3(fz.s)}`);
    }
    if (!landed) {
      move(0, -1, 0.25);
      if (raft('ferry').rider && mode() === 'ground' && player().grounded) {
        landed = { t: r3(S.clock().t), rat: pos().map(r3) };
        armOn = true;
        D.input('move', [0, 0]);
      }
      if (dt > 2.5) throw new Error(`the hop never landed on the ferry (${JSON.stringify(pos().map(r3))} ${mode()})`);
      return false;
    }
    if (mode() === 'swim') throw new Error(`fell off the ferry at ${JSON.stringify(pos().map(r3))}`);
    // Still on the edge for 1.2 s (the ferry still waits), then a few steps in so the lid does not slide out from under him.
    const on = S.clock().t - landed.t;
    if (on > 1.2 && pos()[2] > fz.pos[2] + 0.12) move(fz.pos[0] - pos()[0], -1, 0.3);
    else D.input('move', [0, 0]);
    return on > 5;
  });
  D.input('move', [0, 0]);
  summary.landed = landed;
  note(`min arm at ${JSON.stringify(minAt.board)}`);
  note(`landed on the ferry at ${JSON.stringify(landed)}; min arm ${r3(minArm.board)}`);
  if (!okBoard || !landed) return fail('the board leg did not finish');
  summary.landedFromFace = r3(-5.4 - landed.rat[2]);

  // ---- Leg 2: back to the quay is not needed: respawn on it once the ferry has gone north, then walk off its edge into the water.
  armOn = false;
  D.respawn('reach_quay');
  await S.frames(20);
  await until('standing on the south quay again', () => mode() === 'ground' && player().grounded, 4);
  await until('the ferry well away north', () => raft('ferry').s > 1.2, 40);
  await turnTo(Math.PI);
  let wet = null;
  const okGap = await sampled('gap', 12, (dt) => {
    const p = pos();
    if (!wet) {
      move(0.3 - p[0], -1, 0.4);
      if (mode() === 'swim') {
        wet = { t: r3(S.clock().t), rat: p.map(r3) };
        armOn = true;
      }
      if (dt > 6) throw new Error(`never went into the water (${JSON.stringify(p.map(r3))} ${mode()})`);
      return false;
    }
    const since = S.clock().t - wet.t;
    // Tread water by the face for 2.5 s (still: the current pushes him back onto it), then swim west along it for 3 s.
    if (since < 2.5) D.input('move', [0, 0]);
    else move(-1, -0.1, 0.4);
    if (mode() !== 'swim' && since > 0.5) throw new Error(`left the water at ${JSON.stringify(p.map(r3))} ${mode()}`);
    return since > 5.5;
  });
  D.input('move', [0, 0]);
  summary.wet = wet;
  note(`min arm at ${JSON.stringify(minAt.gap)}`);
  if (!okGap || !wet) return fail('the gap leg did not finish');

  // ---- The verdict.
  summary.samples = { all: rows.length, board: rows.filter((r) => r.leg === 'board').length, gap: rows.filter((r) => r.leg === 'gap').length };
  summary.minArm = { board: r3(minArm.board), gap: r3(minArm.gap) };
  summary.minAt = minAt;
  summary.haruInFrame = r3(rows.filter((r) => r.inFrame).length / Math.max(1, rows.length));
  summary.ferryInView = r3(rows.filter((r) => r.leg === 'board' && r.ferryOn).length / Math.max(1, summary.samples.board));
  summary.arms = rows.map((r) => `${r.leg[0]}${r.t.toFixed(2)}:${r.arm.toFixed(2)}`).join(' ');
  summary.rows = rows;
  summary.problems = problems.slice(0, 12);
  note(`samples ${JSON.stringify(summary.samples)} min arm ${JSON.stringify(summary.minArm)} haru ${summary.haruInFrame} problems ${problems.length}`);
  if (problems.length) return fail(`framing: ${problems.slice(0, 3).join('; ')}`);
  for (const leg of ['board', 'gap']) {
    if (minArm[leg] < ARM) return fail(`the arm went down to ${r3(minArm[leg])} m on the ${leg} leg (${JSON.stringify(minAt[leg])})`);
  }
  summary.sheets = sheets();
  return { ok: true, log, summary };
} catch (e) {
  return fail(String((e && e.message) || e));
} finally {
  D.region('rimLiftOff', { on: false });
  D.input('move', [0, 0]);
  D.input('jump', false);
  D.input('look', [0, 0]);
}
