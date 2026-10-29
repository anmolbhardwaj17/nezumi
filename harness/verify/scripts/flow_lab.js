// Currents and floating rafts (P5-005, GAME.md "Chapter 4 systems": Currents, Floating platforms). Page-side: the body of an
// async function. Rules (VERIFY.md autopilot): the rat moves only through debug.input (move, sprint, jump); staging is
// respawns on the region's anchors, region('rafts', {op: 'stage'}) to put a raft at an end of its path (with a pause there),
// and debug cameras for the stills. Region flow_lab: a channel with a 0.4 m/s current (west half) and a 0.8 m/s current
// (east half), both flowing east (+x); four rafts, `sinker` sinks.
//   A  Swim against: floating in each current facing upstream, the stick west for 3 s: the net speed (+ upstream) from 1.5 s
//      to 3 s. swim_against_04 is about 0.55 - 0.4 = 0.15 (moves on), swim_against_08 about -0.25 (carried back), the sprint
//      swim against 0.8 about 0 (holds). flow:enter fires for each current.
//   B  Swim across the 0.4 current: from the south bank edge, the stick north: in the water, carried east as he crosses, and
//      out onto the north bank (the climb out). Shot flow_lab_cross.
//   C  Ride the ferry: the crate lid waits at the south bank (staged at its first end, a 2.5 s pause); a hop onto it
//      (raft:board), the stick let go; it drifts across with him on it: his feet held at their place on the deck (the drift
//      error, max over the ride, under 0.05 m) while it bobs and sways; at the north bank a hop off onto the bank. Shot
//      flow_lab_ride.
//   D  The sinking raft: a hop onto `sinker` (staged at its first end, a long pause): raft:sink about 2.5 s after boarding,
//      the rat ends in the water swimming, no health pip lost; he swims back out onto the south bank; the raft is back up
//      (floating) about 4 s after he left it. Shots flow_lab_sink_0, _1, _2 (the dip and the splash, rat height).
//   E  Perf: drawStats with the cue sheet and the rafts hidden, then shown: they add at most 8 draw calls and 20k triangles.
//   Shots flow_lab_cues (rat height along the channel), flow_lab_swim_fast, flow_lab_overview.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);
const fail = (reason, extra = {}) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const clearInputs = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('jump', false);
};
const since = (t) => D.events().filter((e) => e.t > t);
const raft = (id) => D.region('rafts').rafts.find((r) => r.id === id);
const sum = (st) => Object.values(st.passes).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
const summary = {};
const shots = [];
const still = async (name, pose) => {
  if (pose) D.setCamera(pose);
  await S.frames(3);
  await S.shot(name);
  shots.push(name);
};
/** The rat's feet in a raft's own frame (x along its yaw, z across), the same as `systems/rafts.ts` `toLocal`. */
const local = (r, p) => {
  const dx = p[0] - r.pos[0];
  const dz = p[2] - r.pos[2];
  const c = Math.cos(r.yaw);
  const s = Math.sin(r.yaw);
  return [dx * c - dz * s, dx * s + dz * c, p[1] - r.top];
};

/** Floating at `anchor` facing west, the stick west for 3 s: the mean westward speed from 1.5 s to 3 s (+ upstream). */
async function swimAgainst(anchor, sprint) {
  clearInputs();
  await S.freshStart(anchor, 0.3);
  if (player().mode !== 'swim') throw new Error(`${anchor}: not swimming after the respawn (${player().mode})`);
  const t0 = S.clock().t;
  D.input('sprint', sprint);
  let a = null;
  let b = null;
  const modes = new Set();
  for (;;) {
    move(-1, 0);
    await S.frames(1);
    const t = S.clock().t - t0;
    modes.add(player().mode);
    if (a === null && t >= 1.5) a = { t, x: pos()[0] };
    if (t >= 3.0) {
      b = { t, x: pos()[0] };
      break;
    }
  }
  clearInputs();
  const v = (a.x - b.x) / (b.t - a.t);
  const flows = D.region('flows');
  return { anchor, sprint, v: r4(v), modes: [...modes], zone: flows.atRat ? flows.atRat.zone : null, enters: since(t0 - 0.5).filter((e) => e.type === 'flow:enter').map((e) => e.data.id) };
}

/** From a bank anchor facing north: walk north and hop (a tap jump) until the rat stands on raft `id`. */
async function boardRaft(anchor, id) {
  clearInputs();
  await S.freshStart(anchor, 0.3);
  const t0 = S.clock().t;
  for (let i = 0; i < 5; i++) {
    move(0, 1);
    await S.frames(1);
  }
  D.input('jump', true);
  for (let i = 0; i < 5; i++) {
    move(0, 1);
    await S.frames(1);
  }
  D.input('jump', false);
  let boarded = null;
  for (let i = 0; i < 90 && !boarded; i++) {
    move(0, 1);
    await S.frames(1);
    boarded = since(t0).find((e) => e.type === 'raft:board' && e.data.id === id) || null;
  }
  if (!boarded) throw new Error(`no raft:board ${id}: ${S.where()} raft ${JSON.stringify(raft(id))}`);
  // Walk on toward the middle of the deck (a hop lands near its near edge), then let go: he comes to a stop on it.
  for (let i = 0; i < 40; i++) {
    const r = raft(id);
    if (pos()[2] > r.pos[2] - 0.06) break;
    move(0, 1);
    await S.frames(1);
  }
  clearInputs();
  await S.frames(2);
  return { boarded, t0 };
}

/** A hop north off a raft (walk a few frames, a tap jump) until the rat stands off it north of `z`. */
async function hopNorth(zMin) {
  for (let i = 0; i < 4; i++) {
    move(0, 1);
    await S.frames(1);
  }
  D.input('jump', true);
  for (let i = 0; i < 5; i++) {
    move(0, 1);
    await S.frames(1);
  }
  D.input('jump', false);
  for (let i = 0; i < 90; i++) {
    move(0, 1);
    await S.frames(1);
    const p = player();
    if (p.mode === 'ground' && p.grounded && p.pos[2] > zMin && Math.abs(p.pos[1]) < 0.01) break;
  }
  clearInputs();
  await S.frames(10);
}

try {
  if (D.state().region !== 'flow_lab') return fail(`region is ${D.state().region}, not flow_lab`);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.hud(false);
  D.timeScale(1);
  await S.until('player on the ground', () => D.state().player && D.state().player.grounded, 16);
  const tStart = S.clock().t;
  const pips0 = player().health.pips;

  // ---- A. Swim against each current (the probe numbers).
  const s04 = await swimAgainst('s_flow04', false);
  note(`A swim_against_04 ${JSON.stringify(s04)}`);
  const s08 = await swimAgainst('s_flow08', false);
  note(`A swim_against_08 ${JSON.stringify(s08)}`);
  await still('flow_lab_swim_fast', { pos: [2.55, 0.14, -1.2], target: [2.05, -0.1, -0.05] });
  const s08s = await swimAgainst('s_flow08', true);
  note(`A swim_against_08_sprint ${JSON.stringify(s08s)}`);
  summary.swim_against_04 = s04.v;
  summary.swim_against_08 = s08.v;
  summary.swim_against_08_sprint = s08s.v;
  for (const r of [s04, s08, s08s]) if (r.modes.length !== 1 || r.modes[0] !== 'swim') return fail(`A: ${r.anchor} left the water: ${JSON.stringify(r)}`);
  if (s04.zone !== 'slow' || !s04.enters.includes('slow')) return fail(`A: no flow:enter / not in the slow current: ${JSON.stringify(s04)}`);
  if (s08.zone !== 'fast' || !s08.enters.includes('fast')) return fail(`A: no flow:enter / not in the fast current: ${JSON.stringify(s08)}`);
  if (!(s04.v > 0.12 && s04.v < 0.17)) return fail(`A: swim_against_04 ${s04.v} m/s, want about 0.55 - 0.4 = 0.15 (0.12 to 0.17)`);
  if (!(s08.v < -0.2 && s08.v > -0.3)) return fail(`A: swim_against_08 ${s08.v} m/s, want carried back at about 0.25 (-0.3 to -0.2)`);
  if (!(Math.abs(s08s.v) < 0.04)) return fail(`A: the sprint swim against 0.8 moves ${s08s.v} m/s, want it to hold (under 0.04)`);

  // ---- B. Swim across the 0.4 current, carried east, out onto the north bank.
  clearInputs();
  await S.freshStart('cross_start', 0.3);
  const tB = S.clock().t;
  const xB = pos()[0];
  const modesB = new Set();
  let crossShot = false;
  for (let i = 0; i < 60 * 12; i++) {
    move(0, 1);
    await S.frames(1);
    const p = player();
    modesB.add(p.mode);
    if (!crossShot && p.mode === 'swim' && p.pos[2] > -0.15) {
      crossShot = true;
      clearInputs();
      await still('flow_lab_cross', { pos: [p.pos[0] + 0.55, 0.15, -1.05], target: [p.pos[0], -0.08, p.pos[2]] });
    }
    if (p.mode === 'ground' && p.pos[2] > 0.95 && modesB.has('swim')) break;
  }
  clearInputs();
  await S.frames(10);
  const endB = player();
  const evB = since(tB);
  const cross = { modes: [...modesB], end: endB.pos.map(r4), mode: endB.mode, drift: r4(endB.pos[0] - xB), secs: r4(S.clock().t - tB), enters: evB.filter((e) => e.type === 'flow:enter').map((e) => e.data.id) };
  note(`B cross ${JSON.stringify(cross)}`);
  summary.cross = cross;
  if (!cross.modes.includes('swim') || endB.mode !== 'ground' || endB.pos[2] < 0.95) return fail(`B: did not swim across onto the north bank: ${JSON.stringify(cross)}`);
  if (cross.drift < 0.6) return fail(`B: the 0.4 current did not carry him east while crossing (drift ${cross.drift} m)`);
  if (!cross.enters.includes('slow')) return fail(`B: no flow:enter slow while crossing`);

  // ---- C. Ride the ferry across, then hop off onto the north bank.
  D.region('rafts', { op: 'stage', id: 'ferry', end: 'a', dir: 1, dwell: 2.5, reset: true });
  const { boarded } = await boardRaft('ferry_board', 'ferry');
  note(`C boarded ${JSON.stringify(boarded.data)}`);
  await S.frames(36);
  const r0 = raft('ferry');
  const l0 = local(r0, pos());
  let err = 0;
  let maxYaw = r0.yaw;
  let minYaw = r0.yaw;
  let rideShot = false;
  let reachedB = false;
  for (let i = 0; i < 60 * 12; i++) {
    await S.frames(1);
    const r = raft('ferry');
    const p = player();
    const l = local(r, p.pos);
    err = Math.max(err, Math.hypot(l[0] - l0[0], l[1] - l0[1]), Math.abs(l[2] - l0[2]));
    maxYaw = Math.max(maxYaw, r.yaw);
    minYaw = Math.min(minYaw, r.yaw);
    if (p.mode !== 'ground') return fail(`C: fell off the ferry (${p.mode}) at ${JSON.stringify(p.pos)}; raft ${JSON.stringify(r)}`);
    if (!rideShot && r.s > r.len * 0.5) {
      rideShot = true;
      await still('flow_lab_ride', { pos: [r.pos[0] + 0.85, 0.2, r.pos[2] - 0.55], target: [r.pos[0], r.top + 0.02, r.pos[2]] });
    }
    if (r.s >= r.len - 1e-3) {
      reachedB = true;
      break;
    }
  }
  const rB = raft('ferry');
  const ride = { driftError: r4(err), local0: l0.map(r4), yawSwing: r4(maxYaw - minYaw), raft: { s: rB.s, len: rB.len, pos: rB.pos }, rat: pos().map(r4) };
  note(`C ride ${JSON.stringify(ride)}`);
  summary.ride = ride;
  if (!reachedB) return fail(`C: the ferry did not reach the far end: ${JSON.stringify(ride)}`);
  if (!(err < 0.05)) return fail(`C: raft carry drift error ${r4(err)} m (want under 0.05)`);
  await hopNorth(0.95);
  const off = player();
  summary.hopOff = { pos: off.pos.map(r4), mode: off.mode };
  note(`C hop off ${JSON.stringify(summary.hopOff)}`);
  if (off.mode !== 'ground' || off.pos[2] < 0.95 || Math.abs(off.pos[1]) > 0.01) return fail(`C: did not hop off onto the north bank: ${JSON.stringify(summary.hopOff)}`);

  // ---- D. The sinking raft.
  D.region('rafts', { op: 'stage', id: 'sinker', end: 'a', dir: 1, dwell: 12, reset: true });
  const tD0 = S.clock().t;
  const b2 = await boardRaft('sink_board', 'sinker');
  const tBoard = b2.boarded.t;
  let sinkEv = null;
  for (let i = 0; i < 60 * 4 && !sinkEv; i++) {
    await S.frames(1);
    sinkEv = since(tD0).find((e) => e.type === 'raft:sink' && e.data.id === 'sinker') || null;
  }
  if (!sinkEv) return fail(`D: no raft:sink within 4 s of boarding: ${JSON.stringify(raft('sinker'))} ${S.where()}`);
  const sinkAfter = r4(sinkEv.t - tBoard);
  note(`D raft:sink ${r4(sinkAfter)} s after boarding`);
  const sinkPose = { pos: [1.75, 0.15, -1.32], target: [0.92, -0.06, -0.6] };
  const tSink = sinkEv.t;
  await still('flow_lab_sink_0', sinkPose);
  await S.until('0.45 s into the sink', () => S.clock().t >= tSink + 0.45, 2);
  await still('flow_lab_sink_1', sinkPose);
  await S.until('1.2 s into the sink', () => S.clock().t >= tSink + 1.2, 2);
  await still('flow_lab_sink_2', sinkPose);
  await S.until('the sink to finish', () => S.clock().t >= tSink + 1.6, 2);
  const swimEv = since(tSink).find((e) => e.type === 'player:swim' && e.data.swimming) || null;
  const swamAt = swimEv ? swimEv.t : null;
  const sunk = raft('sinker');
  note(`D sunk ${JSON.stringify({ phase: sunk.phase, depth: sunk.depth, top: sunk.top })} swimming ${swamAt !== null ? r4(swamAt - tSink) : null} s after the sink`);
  if (swamAt === null) return fail(`D: the rat is not swimming after the raft sank: ${S.where()}`);
  // Swim back out onto the south bank.
  for (let i = 0; i < 60 * 6; i++) {
    move(0, -1);
    await S.frames(1);
    const p = player();
    if (p.mode === 'ground' && p.pos[2] < -0.95) break;
  }
  clearInputs();
  const outD = player();
  note(`D out ${JSON.stringify({ pos: outD.pos.map(r4), mode: outD.mode })}`);
  if (outD.mode !== 'ground' || outD.pos[2] > -0.95) return fail(`D: did not climb back out onto the south bank: ${S.where()}`);
  // The raft comes back up 4 s after he left it (left: seconds since he was last on it), then rises over 1.5 s.
  let backAt = null;
  let leftAtRise = null;
  for (let i = 0; i < 60 * 9 && backAt === null; i++) {
    await S.frames(1);
    const r = raft('sinker');
    if (leftAtRise === null && r.phase === 'rising') leftAtRise = r.left;
    if (r.phase === 'float') backAt = S.clock().t;
  }
  const pipsEnd = player().health.pips;
  const damage = since(tStart).filter((e) => e.type === 'player:damage');
  summary.sink = { sinkAfter, swimAfterSink: swamAt !== null ? r4(swamAt - tSink) : null, depth: sunk.depth, riseAfterLeft: leftAtRise !== null ? r4(leftAtRise) : null, floatAgain: backAt !== null, pips: [pips0, pipsEnd], damage: damage.length };
  note(`D ${JSON.stringify(summary.sink)}`);
  if (!(sinkAfter >= 2.4 && sinkAfter <= 2.7)) return fail(`D: raft:sink ${sinkAfter} s after boarding, want 2.5`);
  if (!(Math.abs(sunk.depth - 0.3) < 0.01 || sunk.phase === 'sinking')) return fail(`D: sunk depth ${sunk.depth}, want 0.3`);
  if (leftAtRise === null || Math.abs(leftAtRise - 4) > 0.1) return fail(`D: the raft rose ${leftAtRise} s after the rat left it, want 4`);
  if (backAt === null) return fail(`D: the raft did not come back up`);
  if (pipsEnd !== pips0 || damage.length > 0) return fail(`D: a pip was lost (${pips0} -> ${pipsEnd}, ${damage.length} damage events)`);

  // ---- Stills: the cues at rat height along the channel and the overview.
  clearInputs();
  await S.freshStart('cross_start', 0.3);
  await still('flow_lab_cues', { pos: [-2.05, 0.14, -1.38], target: [0.8, -0.06, -0.05] });
  await still('flow_lab_overview', { pos: [-1.0, 1.55, -2.3], target: [-1.0, -0.1, 0.25] });

  // ---- E. Perf: the cue sheet and the four rafts hidden, then shown (a camera behind the south wall frames the whole
  // channel: no occlusion culling, so every draw in the frustum counts).
  const perfView = { pos: [0, 1.6, -7.2], target: [0, -0.2, 0.2] };
  D.setCamera(perfView);
  D.region('flows', { show: false });
  D.region('rafts', { show: false });
  await S.frames(3);
  const base = await D.region('drawStats');
  D.region('flows', { show: true });
  D.region('rafts', { show: true });
  await S.frames(3);
  const withFx = await D.region('drawStats');
  const a = sum(base);
  const bsum = sum(withFx);
  const fx = withFx.rows.filter((r) => /flow_cues|raft:/.test(r.label));
  summary.perf = { base: a, with: bsum, addedCalls: bsum.calls - a.calls, addedTriangles: bsum.triangles - a.triangles, rows: fx.map((r) => `${r.pass} ${r.label} ${r.calls}/${r.triangles}`) };
  note(`E perf ${JSON.stringify(summary.perf)}`);
  if (summary.perf.addedCalls > 8) return fail(`E: two currents and four rafts add ${summary.perf.addedCalls} draw calls (budget 8)`);
  if (summary.perf.addedTriangles > 20000) return fail(`E: they add ${summary.perf.addedTriangles} triangles (budget 20k)`);
  if (summary.perf.addedCalls < 5) return fail(`E: only ${summary.perf.addedCalls} draw calls added: a raft or the cue sheet is not drawn`);
  return { ok: true, summary, shots, log, metrics: { swim_against_04: summary.swim_against_04, swim_against_08: summary.swim_against_08, raft_drift_error: summary.ride.driftError, added_calls: summary.perf.addedCalls } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  clearInputs();
}
