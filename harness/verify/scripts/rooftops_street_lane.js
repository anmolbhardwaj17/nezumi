// P4-019 (M27): the rooftops' street canyon. Page-side script (async function body), rooftops at dusk clear. The rat stands
// on route C's first lagged line over the canyon (anchor c_canyon_line, its head past the line, looking down). A pedestrian
// (P4-013 crowd, one walker on lane canyon_e) is staged at the lane's start in the west doorway and walks it end to end, round
// the corner into the cross street. Every 1.2 s of sim his chest is sampled and the line from the rat's eye to it is tested
// against the region's colliders (`region('rooftopsLine')`): the clear samples are quoted. Then Mori (P4-013 tail spawn,
// `mori`) walks his way home on the canyon's human navmesh, mori_lane_0 (the alley's mouth) to mori_door.
// FAILS when the walker does not reach the lane's end, fewer than 6 samples are in clear view, or Mori does not reach his
// door. Shots rt_lane_1 to _3 (from behind the rat, the walker below at the start, the middle and the far end), rt_lane_mori.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (n) => Math.round(n * 100) / 100;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'rooftops') return fail('region is not rooftops');
  for (const id of ['crow_a', 'crow_b']) D.region('crows', { op: 'remove', id });
  if (!D.respawn('c_canyon_line')) return fail('no c_canyon_line anchor');
  await S.waitSim(0.8);
  const rat = D.state().player.pos;
  const eye = [rat[0], rat[1] + 0.05, rat[2] + 0.05];
  note(`the rat on the canyon line at ${JSON.stringify(rat.map(r2))} (${D.state().player.mode}), eye ${JSON.stringify(eye.map(r2))}`);
  const crowd = D.region('crowd');
  const lane = (crowd.lanes || []).find((l) => l.id === 'canyon_e');
  if (!lane) return fail(`no canyon_e lane (${JSON.stringify((crowd.lanes || []).map((l) => l.id))})`);
  const spawned = D.region('crowd', { op: 'spawn', count: 1, lanes: [lane], seed: 'street_lane' });
  const id = spawned && spawned.ids && spawned.ids[0];
  if (!id) return fail(`the walker did not spawn: ${JSON.stringify(spawned)}`);
  D.region('crowd', { op: 'stage', id, s: 0 });
  const walker = () => (D.region('crowd').walkers || []).find((w) => w.id === id);
  const samples = [];
  let shots = 0;
  const t0 = S.clock().t;
  let lastS = -1;
  let ended = false;
  for (;;) {
    await S.waitSim(1.2);
    const w = walker();
    if (!w) return fail('the walker vanished');
    if (w.away || (lastS >= 0 && w.s < lastS - 1)) {
      ended = true;
      note(`the walker reached the lane's end (away ${w.away}, s ${w.s})`);
      break;
    }
    lastS = w.s;
    const chest = [w.pos[0], w.pos[1] + 1.3, w.pos[2]];
    const line = D.region('rooftopsLine', { from: eye, to: chest });
    samples.push({ s: r2(w.s), at: w.pos.map(r2), clear: !!(line && line.clear), by: line && line.by });
    if ((shots === 0 && w.s > 1) || (shots === 1 && w.s > 12) || (shots === 2 && w.s > 22)) {
      shots++;
      // From over the canyon at roof height down at the walker (the rat's line along the canyon's south side).
      D.setCamera({ pos: [w.pos[0] - 4.5, 0.6, 15.4], target: [w.pos[0], w.pos[1] + 0.9, w.pos[2]] });
      await S.frames(3);
      await S.shot(`rt_lane_${shots}`);
    }
    if (S.clock().t - t0 > 60) return fail(`the walker did not finish the lane in 60 s (s ${w.s})`);
  }
  const clear = samples.filter((x) => x.clear);
  note(`samples ${samples.length}, clear ${clear.length}: ${JSON.stringify(samples)}`);
  if (!ended) return fail('the walker did not reach the end of the lane');
  if (clear.length < 6) return fail(`only ${clear.length} clear sight lines to the lane`);
  D.region('crowd', { op: 'clear' });
  // Mori's walk home on the human navmesh (P4-013 tail spawn: his own walk, the tail meter running).
  const route = ['mori_lane_0', 'mori_lane_1', 'mori_lane_2', 'mori_lane_3', 'mori_door'];
  if (!D.region('aiSpawn', { spec: { id: 'mori', archetype: 'mori', route, tail: { seed: 'street_lane' } } })) return fail('Mori did not spawn');
  const door = D.region('anchorPos', { name: 'mori_door' });
  const nav = D.region('navInfo');
  note(`navmesh ${JSON.stringify(nav && { present: nav.present, polys: nav.polys ?? nav.polyCount })}`);
  D.timeScale(3);
  const tM = S.clock().t;
  let mori = null;
  let moriShot = false;
  for (;;) {
    await S.waitSim(1.0);
    mori = (D.region('aiState') || []).find((g) => g.id === 'mori');
    if (!mori) return fail('Mori vanished');
    if (!moriShot && mori.pos[2] > 14.5 && mori.pos[0] > 27) {
      moriShot = true;
      D.timeScale(1);
      D.setCamera({ pos: [mori.pos[0] - 4.5, 0.6, 15.4], target: [mori.pos[0], mori.pos[1] + 0.9, mori.pos[2]] });
      await S.frames(3);
      await S.shot('rt_lane_mori');
      D.timeScale(3);
    }
    if (Math.hypot(mori.pos[0] - door[0], mori.pos[2] - door[2]) < 0.6) break;
    if (S.clock().t - tM > 90) return fail(`Mori did not reach his door: at ${JSON.stringify(mori.pos.map(r2))} state ${mori.state}`);
  }
  D.timeScale(1);
  note(`Mori at his door after ${r2(S.clock().t - tM)} s at ${JSON.stringify(mori.pos.map(r2))} (${mori.state})`);
  return { ok: true, log, summary: { clear: clear.length, samples: samples.length } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.timeScale(1);
}
