// P4-050: the frame time at a run time actor spawn (MissionDef.runtimeActors: the bodies are meshed in workers from the run's
// start and drawn once as parked stand-ins in the region load's warm up). Page-side: the body of an async function
// (lockstep). One case per scenario (window.__hitchCase):
//   m23     M23 from cp_tunnel (the tunnel's mouth): the camera on the north fox statue, m23_tunnel then m23_capsule forced
//           done (staging), so m23_home starts with the rat west of the appearance line and the white cat appears on the
//           statue at the next step (shiro_appears). Then his hunt is started (staged: region('shiro', {op: 'hunt'})),
//           which builds the cat nav. Shot spawn_hitch_m23 (the cat on the statue).
//   m24     M24 from cp_alley (the back alley; the kitten is spawned in its basket as the alley is set up): the frames after
//           the load up to 1 s after the spawn. Shot spawn_hitch_m24.
//   m17     M17 from cp_tracks: the rat placed 0.6 m short of the lane line (staging), settled, then walks east over it
//           (input only): the Dobu-kai ambusher steps out (dobu_cornered). Shot spawn_hitch_m17.
//   m28     M28 from its fresh start (P4-032): the flood boards, the pups and the drain's current laid after the card, and
//           the water's first showing over the floor. Shot spawn_hitch_m28.
//   m20     M20 from cp_ambush (at the staff door): the rat walks east through it into the staff corridor (input only) and
//           the three grunts step out (ambush). Shot spawn_hitch_m20.
// Frames are timed by a requestAnimationFrame recorder on the wall clock. Checks: the longest frame within 1 s of the spawn
// (and of the hunt start) under LIMIT_MS, and the load held the stand-ins. The baseline is the median frame of the 1.5 s
// before the trigger in the same page (the machine may be shared: both are logged). The load is logged too: debug.ui
// loadingLast (loadMs) and region('loadProfile') (shapeWaitMs: the wait for the shape workers, standIns: what was held,
// warm: the warm up draw that compiled them).
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__hitchCase || 'm23';
const LIMIT_MS = 100;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const raised = (type) => D.events().some((e) => e.type === 'mission:event' && e.data.type === type);
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// The recorder: [wall time at the frame, ms since the frame before].
const frames = [];
let alive = true;
let last = performance.now();
const tick = (t) => {
  frames.push([t, t - last]);
  last = t;
  if (alive) requestAnimationFrame(tick);
};
const window1 = (t0, before = 0, after = 1000) => frames.filter(([t]) => t >= t0 - before && t <= t0 + after).map(([, d]) => d);
const worst = (ds) => ds.reduce((m, d) => Math.max(m, d), 0);
const r1 = (n) => Math.round(n * 10) / 10;
const over = (ds) => ds.filter((d) => d > 34).map((d) => Math.round(d)).join(',') || 'none';

async function started(id, cp) {
  await D.startMission(id, { checkpoint: cp });
  await S.until(`${id} running`, () => M().status === 'running', 30, { paused: true, wallMs: 60000 });
  await S.until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  const lp = D.region('loadProfile') || {};
  const ll = D.ui('state').loadingLast || {};
  summary.loadMs = ll.loadMs;
  summary.shapeWaitMs = lp.shapeWaitMs;
  summary.standInsMs = lp.standInsMs ?? 0;
  summary.warmMs = lp.warm;
  summary.standIns = typeof lp.standIns === 'string' ? lp.standIns : '';
  summary.rivalGridMs = lp.rivalGridMs ?? 0;
  note(`${id} cp ${cp} loaded: load ${ll.loadMs} ms (build ${lp.buildMs}, warm ${lp.warm}, shape wait ${lp.shapeWaitMs} ms, stand-ins '${summary.standIns}' built in ${summary.standInsMs} ms, rival grid ${summary.rivalGridMs} ms)`);
}

/** Walks toward (x, z) by camera relative input until `done()` (sim seconds `sec`). */
async function walkUntil(x, z, done, sec = 8) {
  const t0 = S.clock().t;
  try {
    while (!done()) {
      if (S.clock().t - t0 > sec) throw new Error(`walk toward (${x}, ${z}) did not trigger the spawn in ${sec} s (rat at ${JSON.stringify(D.state().player.pos.map(r1))})`);
      const p = D.state().player.pos;
      const dx = x - p[0];
      const dz = z - p[2];
      const len = Math.hypot(dx, dz) || 1;
      const yaw = D.region('cameraYaw');
      const fwd = [Math.sin(yaw), Math.cos(yaw)];
      const right = [-Math.cos(yaw), Math.sin(yaw)];
      D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
      await S.frames(1);
    }
  } finally {
    D.input('move', [0, 0]);
  }
}

/** The ambush cases: records, walks over the trigger, judges the frames around the spawn. */
async function walkedSpawn(what, to, event, shot, standIn) {
  requestAnimationFrame(tick);
  await S.waitSim(1.5);
  const tTrig = performance.now();
  const base = median(window1(tTrig, 1500, 0));
  const mem0 = D.region('memory') || {};
  await walkUntil(to[0], to[1], () => raised(event));
  const tSpawn = performance.now();
  await S.waitSim(1.2);
  const around = window1(tSpawn, 1000, 1000);
  const spawnWorst = worst(around);
  // P7-185: where the long frames' CPU went (the loop's parts) and the programs made in the window (a first use compiles).
  const mem1 = D.region('memory') || {};
  const had = new Set(mem0.programKeys || []);
  summary.newPrograms = (mem1.programKeys || []).filter((k) => !had.has(k)).length;
  summary.longCpu = ((D.region('renderTimes') || {}).cpu || []).filter((f) => f.ms > 20).map((f) => Object.entries(f).map(([k, v]) => `${k} ${v}`).join(' ')).join(' / ') || 'none';
  note(`programs made ${summary.newPrograms}; frames over 20 ms of CPU: ${summary.longCpu}`);
  // P7-185: every rat that stepped out is drawn by now (a new rat waits hidden only until its settle frame).
  const rats = (D.region('rivals') || {}).rats || [];
  summary.hidden = rats.filter((r) => r.shown === false && r.mode !== 'gone').map((r) => r.id).join(',');
  summary.baseMs = r1(base);
  summary.spawnWorstMs = r1(spawnWorst);
  note(`baseline median ${r1(base)} ms; ${what}: longest frame within 1 s ${r1(spawnWorst)} ms (${around.length} frames; over 34 ms: ${over(around)})`);
  await S.shot(shot);
  alive = false;
  if (spawnWorst >= LIMIT_MS) return fail(`a ${r1(spawnWorst)} ms frame within 1 s of ${what} (limit ${LIMIT_MS}, baseline ${r1(base)})`);
  if (!summary.standIns.includes(standIn)) return fail(`the load held no ${standIn} stand-in ('${summary.standIns}')`);
  if (rats.length === 0) return fail('no rival rats after the spawn');
  if (summary.hidden) return fail(`rats still hidden 1.2 s after the spawn: ${summary.hidden}`);
  return null;
}

try {
  if (C === 'm23') {
    await started('M23', 1);
    await S.waitSim(1.5);
    if (M().objective?.id !== 'm23_tunnel') return fail(`expected m23_tunnel first, got ${M().objective?.id}`);
    // Staging: the tunnel done (the rat stays at the mouth, west of the appearance line).
    D.mission('complete', { id: 'm23_tunnel' });
    await S.until('m23_capsule', () => M().objective?.id === 'm23_capsule', 3);
    // The camera on the fox statue, so the cat is drawn in the frame he appears in (his programs' first use).
    const perch = D.region('anchorPos', { name: 'm23_perch' });
    D.setCamera({ pos: [perch[0] + 1.6, perch[1] + 0.5, perch[2] - 1.6], target: [perch[0], perch[1] + 0.15, perch[2]] });
    requestAnimationFrame(tick);
    await S.waitSim(1.5);
    const walkerNow = () => (D.region('shiro').walkers || []).some((w) => w.id === 'shiro');
    if (walkerNow()) return fail('the white cat is there before the trigger');
    const tTrig = performance.now();
    const base = median(window1(tTrig, 1500, 0));
    // Staging: the capsule taken: m23_home starts with the rat west of x 7.4, the cat appears at the next step.
    D.mission('complete', { id: 'm23_capsule' });
    await S.until('the white cat on the statue', walkerNow, 3);
    const tSpawn = performance.now();
    await S.until('shiro_appears', () => raised('shiro_appears'), 2);
    await S.waitSim(1.2);
    const around = window1(tSpawn, 1000, 1000);
    const spawnWorst = worst(around);
    summary.baseMs = r1(base);
    summary.spawnWorstMs = r1(spawnWorst);
    note(`baseline median ${r1(base)} ms; spawn: longest frame within 1 s ${r1(spawnWorst)} ms (${around.length} frames; over 34 ms: ${over(around)})`);
    await S.shot('spawn_hitch_m23');
    // The hunt (staged): his brain and the cat nav, built on first use.
    const tHunt = performance.now();
    D.region('shiro', { op: 'hunt', state: 'stalk' });
    await S.until('the hunt on', () => (D.region('shiro').hunters || []).some((h) => h.id === 'shiro'), 2);
    await S.waitSim(1.2);
    const huntWorst = worst(window1(tHunt, 0, 1000));
    summary.huntWorstMs = r1(huntWorst);
    note(`hunt start: longest frame within 1 s ${r1(huntWorst)} ms`);
    alive = false;
    if (spawnWorst >= LIMIT_MS) return fail(`a ${r1(spawnWorst)} ms frame within 1 s of the white cat's appearance (limit ${LIMIT_MS}, baseline ${r1(base)})`);
    if (huntWorst >= LIMIT_MS) return fail(`a ${r1(huntWorst)} ms frame within 1 s of the hunt start (limit ${LIMIT_MS}, baseline ${r1(base)})`);
    if (summary.standIns !== 'cat:shiro') return fail(`the shrine's load held no white cat stand-in ('${summary.standIns}')`);
  } else if (C === 'm24') {
    // The kitten is spawned as the alley is set up: the recorder starts before the load.
    requestAnimationFrame(tick);
    await started('M24', 1);
    // After the load (its own long frames are behind the loading screen): a frame counts when its gap starts after this.
    const t0 = performance.now();
    const kittenNow = () => { const k = D.region('kitten'); return !!(k && k.state); };
    await S.until('the kitten in its basket', kittenNow, 5);
    const tSpawn = performance.now();
    await S.waitSim(1.2);
    const from = Math.max(t0, tSpawn - 1000);
    const around = frames.filter(([t, d]) => t - d >= from - 1 && t <= tSpawn + 1000).map(([, d]) => d);
    const base = median(frames.filter(([t]) => t > tSpawn + 1000).map(([, d]) => d));
    const spawnWorst = worst(around);
    summary.baseMs = r1(base);
    summary.spawnWorstMs = r1(spawnWorst);
    note(`kitten spawn: longest frame from the load's end to 1 s after it ${r1(spawnWorst)} ms (baseline after ${r1(base)} ms; over 34 ms: ${over(around)})`);
    await S.shot('spawn_hitch_m24');
    alive = false;
    if (spawnWorst >= LIMIT_MS) return fail(`a ${r1(spawnWorst)} ms frame within 1 s of the kitten's spawn (limit ${LIMIT_MS}, baseline ${r1(base)})`);
    if (summary.standIns !== 'cat:kit_shiro') return fail(`the alley's load held no kitten stand-in ('${summary.standIns}')`);
  } else if (C === 'm28') {
    // P4-032: M28 from its fresh start (the flashback card, then the script lays the flood boards, the four pups (carry
    // props of the den's prebuilt pup looks), the drain's foam and the current, and starts the flood): the frames from the
    // load's end to 1 s after the water first shows over the floor (the rising sheet's first use).
    requestAnimationFrame(tick);
    await started('M28', undefined);
    const t0 = performance.now();
    // P4-078: the programs and textures made in the window (a program first used there compiles in its frame).
    const mem0 = D.region('memory') || {};
    const setUp = () => (D.region('water').zones || []).some((z) => z.id === 'm28_drain_current');
    await S.until('the den set up (boards, pups, current)', setUp, 5);
    const tSet = performance.now();
    const shown = () => ((D.region('flood') || {}).rising || {}).shown > 0.002;
    await S.until('the water over the floor', shown, 8);
    const tFlood = performance.now();
    await S.waitSim(1.2);
    const around = frames.filter(([t, d]) => t - d >= t0 - 1 && t <= tFlood + 1000).map(([, d]) => d);
    const base = median(frames.filter(([t]) => t > tFlood + 1000).map(([, d]) => d));
    const spawnWorst = worst(around);
    summary.baseMs = r1(base);
    summary.spawnWorstMs = r1(spawnWorst);
    summary.setUpMs = r1(tSet - t0);
    // P4-078: each long frame with the wall ms its gap started at, from the load's end (the set up and the flood are logged).
    const longs = frames.filter(([t, d]) => t - d >= t0 - 1 && t <= tFlood + 1000 && d > 34).map(([t, d]) => `${Math.round(d)}@${Math.round(t - d - t0)}`).join(',') || 'none';
    summary.longFrames = longs;
    const mem1 = D.region('memory') || {};
    const had = new Set(mem0.programKeys || []);
    const newProgs = (mem1.programKeys || []).filter((k) => !had.has(k)).map((k) => String(k).split(',').slice(-2).join(',').slice(0, 40));
    summary.newPrograms = newProgs.join(',');
    summary.newTextures = (mem1.textures ?? 0) - (mem0.textures ?? 0);
    note(`made in the window: ${newProgs.length} program(s) [${summary.newPrograms}], ${summary.newTextures} texture(s)`);
    note(`set up ${r1(tSet - t0)} ms after the load, the water shown ${r1(tFlood - t0)} ms after: longest frame from the load's end to 1 s after the first flood ${r1(spawnWorst)} ms (baseline after ${r1(base)} ms; over 34 ms (ms@start): ${longs})`);
    await S.shot('spawn_hitch_m28');
    alive = false;
    if (spawnWorst >= LIMIT_MS) return fail(`a ${r1(spawnWorst)} ms frame within 1 s of the set up or the first flood (limit ${LIMIT_MS}, baseline ${r1(base)}; long frames ${longs}; programs made ${newProgs.length})`);
    // P4-078: the den's load drew stand-ins of the boards, the foam and the pups (M28's runtimeActors warm).
    if (!summary.standIns.split(',').includes('warm')) return fail(`the den's load held no stand-ins of the set up ('${summary.standIns}')`);
  } else if (C === 'm17') {
    await started('M17', 1);
    if (M().objective?.id !== 'm17_lane') return fail(`expected m17_lane, got ${M().objective?.id}`);
    // Staging: placed 0.6 m short of the lane line (x 7.9) on the fight anchor's line, facing east, then settled.
    const fight = D.region('anchorPos', { name: 'm17_fight' });
    D.region('cameraPlace', { feet: [7.3, 0.01, fight[2]], yaw: Math.PI / 2 });
    await S.waitSim(2.5);
    const r = await walkedSpawn('the ambusher stepping out', [9.5, fight[2]], 'dobu_cornered', 'spawn_hitch_m17', 'rival:grunt');
    if (r) return r;
  } else if (C === 'm20') {
    await started('M20', 1);
    if (M().objective?.id !== 'm20_ambush') return fail(`expected m20_ambush at cp_ambush, got ${M().objective?.id}`);
    // Straight east through the staff door (z 5.0 to 5.9) into the corridor (x 14.2 to 15.6).
    const door = D.region('anchorPos', { name: 'staff_door' });
    const r = await walkedSpawn('the three grunts stepping out', [14.9, door[2]], 'ambush', 'spawn_hitch_m20', 'rival:grunt');
    if (r) return r;
  } else {
    return fail(`unknown case ${C}`);
  }
  return { ok: true, log, summary };
} catch (e) {
  alive = false;
  return fail(String(e && e.message ? e.message : e));
}
