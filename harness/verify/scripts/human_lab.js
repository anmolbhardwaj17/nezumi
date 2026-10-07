// human_lab (P2-010): the human actor kit. Page-side script (async function body). Uses window.__nezumi.debug only.
// Budget (at most 3 draw calls and 25000 triangles per human, measured from the scene graph), bounds, foot plants with
// their sound ids and noise, the stomp timing, the bicycle, six humans at 60 fps, and the review shots.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 400) => { await sleep(wait); await window.__shot(name); };
const frames = (n) => new Promise((resolve) => { let i = 0; const f = () => (++i >= n ? resolve() : requestAnimationFrame(f)); requestAnimationFrame(f); });

try {
  // 1. Lineup: budget, bounds, sockets.
  await R('humanLineup', { view: 'rat', pose: 'idle' });
  const info = await R('humanInfo');
  need(info.humans.length === 6, `lineup has ${info.humans.length} humans, need 6`);
  for (const h of info.humans) {
    const id = h.variant;
    log.push(`${id}: ${h.measured.drawCalls} draw calls, ${h.measured.triangles} triangles, height ${h.stats.height.toFixed(3)}, shoe ${h.stats.shoeLength.toFixed(3)} x ${h.stats.shoeWidth.toFixed(3)}`);
    need(h.measured.drawCalls <= 3, `${id}: ${h.measured.drawCalls} draw calls (max 3)`);
    need(h.measured.triangles <= 25000, `${id}: ${h.measured.triangles} triangles (max 25000)`);
    need(h.stats.drawCalls <= 3 && h.stats.triangles <= 25000, `${id}: stats over budget`);
    need(h.stats.shoeLength >= 0.25 && h.stats.shoeLength <= 0.3, `${id}: shoe length ${h.stats.shoeLength}`);
    const want = id === 'mori' ? 1.78 : 1.7;
    need(Math.abs(h.stats.height - want) < 0.012, `${id}: height ${h.stats.height} (want ${want})`);
    for (const s of ['handL', 'handR', 'head', 'footL', 'footR']) need(h.sockets.includes(s), `${id}: missing socket ${s}`);
  }
  const byId = Object.fromEntries(info.humans.map((h) => [h.variant, h]));
  need(byId.mori.held.includes('flashlight') && byId.mori.held.includes('notebook'), 'mori holds a flashlight and a notebook');
  need(byId.night_cook.held.includes('mop'), 'night cook holds a mop');
  need(byId.sweeper.held.includes('hose'), 'sweeper holds a hose');
  need(byId.shopkeeper.held.includes('cup'), 'shopkeeper holds a cup');

  // 2. Review shots: rat height and from above, then the feet row.
  await shot('human_lineup_rat', 600);
  await R('humanLineup', { view: 'high', pose: 'idle' });
  await shot('human_lineup_high', 600);
  await R('humanLineup', { view: 'feet_row', pose: 'idle' });
  await shot('human_feet_row', 600);
  await R('humanLineup', { view: 'rat', pose: 'walk', steps: 200 });
  await shot('human_lineup_walk_rat', 600);

  // 2b. Character shots (P2-037): each variant full body, bust and face, for the side by side with portrait_human_* (node harness/bin/humansheet.mjs).
  await R('humanLights', { key: 0.8 });
  for (const v of ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger']) {
    for (const [view, name] of [['sheet', 'char'], ['bust', 'bust'], ['face', 'face'], ['shoulders', 'shoulders'], ['front', 'front']]) {
      await R('humanPose', { variant: v, pose: 'idle', view, hold: true });
      await shot(`human_${name}_${v}`, 350);
    }
  }
  await R('humanLights', { key: 1 });
  await R('humanLineup', { view: 'rat', pose: 'idle' });

  // 3. Foot plants: left at integer cycles, right at half, one sound id and one noise per plant, evenly spaced.
  await R('humanPose', { variant: 'officer', pose: 'walk', view: 'rat_side', speed: 1.1, radius: 1.6, steps: 30, hold: false });
  const before = (await R('humanInfo')).counts.plants;
  const busBefore = (await R('humanInfo')).bus;
  const run = await R('humanRun', { seconds: 4 });
  const plants = run.log.filter((e) => e.type === 'plant');
  log.push(`officer walk 1.1 m/s: ${plants.length} plants in 4 s`);
  need(plants.length >= 7 && plants.length <= 9, `walk 1.1 m/s should plant about 8 times in 4 s (cycle time 1.05 s), got ${plants.length}`);
  need(plants.every((p, i) => i === 0 || p.foot !== plants[i - 1].foot), 'plants must alternate left and right');
  need(plants.every((p) => p.sfx === 'sfx_human_step_shoes'), 'officer plants must use sfx_human_step_shoes');
  const gaps = plants.slice(1).map((p, i) => p.t - plants[i].t);
  const meanGap = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
  need(gaps.every((g) => Math.abs(g - meanGap) < 0.04), `plant gaps are uneven: ${gaps.map((g) => g.toFixed(3)).join(' ')}`);
  need(Math.abs(meanGap - 0.525) < 0.06, `half cycle should be about 0.525 s at 1.1 m/s, got ${meanGap.toFixed(3)}`);
  const after = await R('humanInfo');
  need(after.bus.sfx - busBefore.sfx >= plants.length && after.bus.noise - busBefore.noise >= plants.length, 'plants must emit sfx:play and noise:emit on the bus');
  need(String(after.bus.lastNoise).startsWith('step:human:officer'), `noise source ${after.bus.lastNoise}`);
  void before;
  for (const [variant, sfx] of [['night_cook', 'sfx_human_step_clogs'], ['sweeper', 'sfx_boot_step_rubber'], ['jogger', 'sfx_sneaker_step_jog'], ['shopkeeper', 'sfx_human_step_sandals'], ['mori', 'sfx_human_step_shoes']]) {
    await R('humanPose', { variant, pose: variant === 'jogger' ? 'run' : 'walk', view: 'rat_side', radius: 1.6, steps: 10, hold: false });
    const r = await R('humanRun', { seconds: 2 });
    const p = r.log.filter((e) => e.type === 'plant');
    need(p.length >= 3 && p.every((e) => e.sfx === sfx), `${variant}: plants ${p.length}, sfx ${[...new Set(p.map((e) => e.sfx))].join(',')} (want ${sfx})`);
  }

  // 4. Walk stills for the review (a planted heel, a mid stride, the run).
  await R('humanPose', { variant: 'officer', pose: 'walk', view: 'rat_side', phase: 0.0, radius: 0 });
  await shot('human_walk_officer_strike', 500);
  await R('humanPose', { variant: 'night_cook', pose: 'walk', view: 'rat_34', phase: 0.3, radius: 0 });
  await shot('human_walk_cook', 500);
  await R('humanPose', { variant: 'jogger', pose: 'run', view: 'rat_side', phase: 0.1, radius: 0 });
  await shot('human_run_jogger', 500);

  // 5. Stomp: the wind-up starts at 0 and the foot lands 0.6 s later.
  await R('humanPose', { variant: 'night_cook', pose: 'stomp', t: 0.02, hold: false });
  const s0 = (await R('humanInfo')).log.filter((e) => e.type === 'stomp_windup').length;
  const sr = await R('humanRun', { seconds: 1.4 });
  const wind = sr.log.filter((e) => e.type === 'stomp_windup');
  const hit = sr.log.filter((e) => e.type === 'stomp_contact');
  need(s0 >= 1 || wind.length >= 1, 'stomp must report a wind-up');
  need(hit.length === 1, `stomp must report one contact, got ${hit.length}`);
  need(hit[0] && hit[0].sfx === 'sfx_human_stomp', 'stomp contact sound id');
  const info2 = await R('humanInfo');
  need(info2.stomp.windup === 0.6 && info2.stomp.contact === 0.6, 'stomp wind-up must be 0.6 s');
  await R('humanPose', { variant: 'night_cook', pose: 'stomp', t: 0.5 });
  await shot('human_stomp_windup', 600);
  await R('humanPose', { variant: 'officer', pose: 'stomp', t: 0.5, view: 'high_34' });
  await shot('human_stomp_windup_high', 400);
  await R('humanPose', { variant: 'night_cook', pose: 'stomp', t: 0.62, view: 'high_side', rat: false });
  await shot('human_stomp_contact', 400);

  // 6. Poses: look around, crouch to peer, grab reach, sit at a counter, turn.
  for (const [pose, extra, name] of [['peer', { variant: 'mori', amount: 1 }, 'human_pose_peer'], ['reach', { variant: 'jogger', amount: 1 }, 'human_pose_reach'], ['sit', { variant: 'shopkeeper', view: 'high_side' }, 'human_pose_sit'], ['look', { variant: 'sweeper', view: 'high_front', steps: 40 }, 'human_pose_look'], ['turn', { variant: 'officer', view: 'rat_34' }, 'human_pose_turn']]) {
    const r = await R('humanPose', { pose, view: 'rat_34', steps: 120, ...extra });
    need(r && r.pose === pose, `pose ${pose} did not start`);
    await shot(name, 400);
  }

  // 7. Mori's beam and the cutscene view from far below.
  await R('humanPose', { variant: 'mori', pose: 'idle', view: 'cutscene' });
  await shot('human_mori_cutscene', 500);

  // 8. Bicycle: the officer riding the white bike with the pedals turning, and a parked one on its kickstand.
  await R('humanBike', { view: 'bike' });
  const bi = await R('humanInfo');
  need(bi.riding && bi.riding.drawCalls <= 3 && bi.riding.triangles <= 25000, 'rider over budget');
  need(bi.riding.bike.drawCalls <= 12, `bike drew ${bi.riding.bike.drawCalls} calls`);
  log.push(`rider ${bi.riding.drawCalls} calls, bicycle rig ${bi.riding.bike.drawCalls} calls ${bi.riding.bike.triangles} triangles`);
  await shot('human_bicycle', 600);
  await R('humanBike', { view: 'bike_rat' });
  await shot('human_bicycle_rat', 500);

  // 9. Six humans at 60 fps with real shadows and their rigs.
  await R('humanLineup', { view: 'rat', pose: 'walk', steps: 20, hold: false });
  await frames(20);
  const perf = await D.perf(1500);
  log.push(`six humans walking: ${Math.round(perf.avgFps)} fps, ${perf.drawCalls} draw calls, ${perf.triangles} triangles`);
  need(perf.avgFps >= 45 || perf.software, `six humans ran at ${Math.round(perf.avgFps)} fps`);
  await R('humanLineup', { view: 'rat', pose: 'idle' });

  // 10. Leak check: humans, their skeletons, the bike rig and the prop kit give everything back.
  const variant = { time: 'night', weather: 'clear' };
  const cycle = async () => {
    await D.loadRegion('test_room', variant); await frames(3);
    await D.loadRegion('human_lab', variant); await frames(3);
    await R('humanBike', { view: 'bike' }); await frames(3);
    await D.loadRegion('test_room', variant); await frames(40);
    return D.region('memory');
  };
  await cycle();
  const base = await cycle();
  let last = base;
  for (let i = 0; i < 3; i++) last = await cycle();
  log.push(`leak baseline textures=${base.textures} colliders=${base.colliders} live geometries=${base.liveGeometries}; after 3 more cycles textures=${last.textures} colliders=${last.colliders} live geometries=${last.liveGeometries}`);
  for (const k of ['liveGeometries', 'textures', 'registryTextures', 'colliders', 'physicsWorlds']) need(last[k] === base[k], `leak: ${k} ${base[k]} -> ${last[k]}`);
  await D.loadRegion('human_lab', variant);
  await frames(5);
  await R('humanLineup', { view: 'rat', pose: 'idle' });
  await frames(20);
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
