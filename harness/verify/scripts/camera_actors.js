// camera_actors (P2-159): a guard or a cat between the follow camera and the rat never hides it. The P2-023 verifier saw the
// alley cat land between the camera and the rat after a missed leap and hide it for 1.4 s: actors had no collider the
// camera sees and were not in the drawn occluder index. Now the camera tests each actor's posed bone boxes every frame and
// turns the see-through dither on (its fade in is faster for actors).
//   A  stealth_lab_cat at night: the rat stands still under lamp A, the camera behind it. The cat (frozen poses through
//      region('catLab'), staging) crosses the line 0.3 m in front of the rat in a crouch, then drops onto the line from 0.4 m
//      in a pounce pose (the missed leap's landing), then walks across in the land pose.
//   B  ramen_kitchen at night: the night cook (aiSpawn, staging, deaf and blind for the test: fillRate 0, hearing 0) is
//      stood frame by frame (region('aiStage'), staging) across the line 0.45 m in front of the rat, the camera on a 0.8 m arm.
// Every render frame (lockstep, one sim step each) the ground truth is a ray against each actor's skinned mesh as drawn
// (`cameraActors`.actors[].hits: the rat's skull, back top, hips, body centre). Whenever an actor's mesh covers any of
// them the dither must be on that frame (`ditherOn`); when it covers two or more, the dither strength must be 0.3 or more
// (`dither`, at most 1 frame of fade in allowed). The drawn rat stays on screen. Each case must really block (frames > 10).
// Negative control: NEZUMI_QUERY=camactoff=1 (or window.__camActors = { off: true }) turns the camera's actor check off
// (region('actorOccluderOff')); the script must then fail.
// Shots camact_cat_cross, camact_cat_drop, camact_cook (the blocked frames, the actor dithered) and camact_cat_clear.
// Timing (P2-093): sim frames (window.__sim). No sleeps. Staging calls only (no input): the rat stands still.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = { off: /[?&]camactoff=1/.test(location.search), ...(window.__camActors || {}) };
const log = [];
window.__scriptLog = log;
const problems = [];
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r3) : v);

let ratAt = null;
function check(tag, st) {
  const c = D.region('cameraActors');
  const rp = D.state().player.pos;
  if (ratAt && Math.hypot(rp[0] - ratAt[0], rp[2] - ratAt[2]) > 0.01) problems.push(`${tag}: the rat was moved to ${JSON.stringify(r3(rp))} (the staging must not touch it)`);
  const d = D.region('ratDrawn');
  const onScreen = !!d && d.visible && d.x1 > 0 && d.x0 < d.w && d.y1 > 0 && d.y0 < d.h;
  if (!onScreen) problems.push(`${tag}: the rat is off screen`);
  const hits = Math.max(0, ...c.actors.map((a) => a.hits.length));
  const by = c.actors.filter((a) => a.hits.length > 0).map((a) => `${a.id}[${a.hits.join(',')}]`).join(' ');
  if (hits > 0) st.blocked++;
  if (hits > 0 && !c.ditherOn) problems.push(`${tag}: ${by} covers the rat and the dither is off`);
  st.low = hits >= 2 && c.dither < 0.3 ? st.low + 1 : 0;
  if (st.low > 1) problems.push(`${tag}: ${by} covers the rat, dither ${c.dither} (want 0.3 or more after 1 frame)`);
  st.maxDither = Math.max(st.maxDither, c.dither);
  return { hits, c };
}

try {
  if (cfg.off) D.region('actorOccluderOff', { on: true });
  // A: the cat.
  await D.loadRegion('stealth_lab_cat', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  // 0.3 m between the cat and the rat: closer, the cat's 0.15 m body cylinder shoves the rat along as it crosses.
  const RAT = [0.2, 0, 1.6];
  D.region('cameraPlace', { feet: RAT, yaw: Math.PI / 2, pitch: 0.18 });
  await S.waitSim(0.5);
  ratAt = D.state().player.pos;
  const cam0 = D.region('cameraInfo');
  log.push(`A camera ${JSON.stringify(r3(cam0.pos))} arm ${r3(cam0.length)}`);
  // The line runs west from the rat (the camera is behind it): x = RAT.x - d.
  const st = { blocked: 0, low: 0, maxDither: 0 };
  const cross = async (name, n, at, pose, o = {}) => {
    S.progress(name); // P5-110: load proof budget
    const st1 = { blocked: 0, low: 0, maxDither: 0 };
    let shotAt = -1;
    let best = 0;
    for (let i = 0; i <= n; i++) {
      const p = at(i / n);
      D.region('catLab', { pose, at: p, yaw: o.yaw ?? 0, t: 1.3 });
      await S.frames(1);
      const r = check(`${name} ${i}/${n}`, st1);
      if (i % 10 === 0) log.push(`${name} ${i}: ${JSON.stringify(p.map(r3))} hits ${r.hits} dither ${r.c.dither}`);
      if (r.hits > best) {
        best = r.hits;
        shotAt = i;
      }
    }
    st.blocked += st1.blocked;
    log.push(`${name}: blocked frames ${st1.blocked}, max dither ${st1.maxDither}`);
    if (st1.blocked < 10) problems.push(`${name}: the cat covered the rat on only ${st1.blocked} frames (the case does not test anything)`);
    return shotAt / n;
  };
  const D1 = 0.3;
  const crossAt = (u) => [RAT[0] - D1, 0, RAT[2] - 0.5 + u];
  const fCross = await cross('A cat crouch crossing', 90, crossAt, 'crouch');
  // The landing of a missed leap: from 0.4 m up onto the line, nose down, then held.
  const fDrop = await cross('A cat pounce drop', 40, (u) => [RAT[0] - D1, Math.max(0, 0.4 * (1 - u * 1.4)), RAT[2] + 0.05], 'pounce', { yaw: -Math.PI / 2 });
  await cross('A cat land crossing back', 70, (u) => [RAT[0] - D1 - 0.03, 0, RAT[2] + 0.4 - 0.8 * u], 'land', { yaw: Math.PI });
  // Shots: the cat held where it covered the most, the dither settled; then out of the way.
  D.region('catLab', { pose: 'crouch', at: crossAt(fCross), yaw: 0, t: 1.3 });
  await S.frames(12);
  log.push(`A shot cross: cat ${JSON.stringify(D.region('catState', { id: 'cat' })[0].pos)} ${JSON.stringify(D.region('cameraActors'))}`);
  check('A shot cross', { blocked: 0, low: 0, maxDither: 0 });
  await S.shot('camact_cat_cross');
  D.region('catLab', { pose: 'pounce', at: [RAT[0] - D1, 0.02, RAT[2] + 0.05], yaw: -Math.PI / 2, t: 1.3 });
  await S.frames(12);
  log.push(`A shot drop: cat ${JSON.stringify(D.region('catState', { id: 'cat' })[0].pos)} ${JSON.stringify(D.region('cameraActors'))}`);
  check('A shot drop', { blocked: 0, low: 0, maxDither: 0 });
  await S.shot('camact_cat_drop');
  log.push(`A drop frac ${r3(fDrop)}`);
  D.region('catLab', { pose: 'crouch', at: [RAT[0] + 0.7, 0, RAT[2] - 0.3], yaw: -Math.PI / 2, t: 1.3 });
  await S.frames(30);
  const clear = D.region('cameraActors');
  if (clear.ditherOn) problems.push(`A: the cat is out of the way and the dither is still on (${JSON.stringify(clear)})`);
  await S.shot('camact_cat_clear');

  // B: the night cook in the kitchen.
  ratAt = null;
  await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const spawned = D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'cook_spawn', overrides: { fillRate: 0, hearing: 0 } } });
  if (!spawned) throw new Error('the cook did not spawn');
  const KR = [-0.4, 0, -0.1];
  D.region('aiStage', { id: 'cook', at: [-1.4, 0, -0.55], yaw: Math.PI / 2 });
  D.region('cameraPlace', { feet: KR, yaw: 0, pitch: 0.2, arm: 0.8 });
  await S.waitSim(0.5);
  ratAt = D.state().player.pos;
  const cam1 = D.region('cameraInfo');
  log.push(`B camera ${JSON.stringify(r3(cam1.pos))} arm ${r3(cam1.length)}`);
  const stB = { blocked: 0, low: 0, maxDither: 0 };
  let bestB = 0;
  let bestBx = 0;
  const N = 100;
  for (let i = 0; i <= N; i++) {
    const x = -1.0 + 1.2 * (i / N);
    D.region('aiStage', { id: 'cook', at: [x, 0, KR[2] - 0.45], yaw: Math.PI / 2 });
    await S.frames(1);
    const r = check(`B cook crossing ${i}/${N}`, stB);
    if (r.hits > bestB) {
      bestB = r.hits;
      bestBx = x;
    }
  }
  log.push(`B cook: blocked frames ${stB.blocked}, max dither ${stB.maxDither}, arm ${r3(D.region('cameraInfo').length)}`);
  if (stB.blocked < 10) problems.push(`B: the cook covered the rat on only ${stB.blocked} frames (the case does not test anything)`);
  D.region('aiStage', { id: 'cook', at: [bestBx, 0, KR[2] - 0.45], yaw: Math.PI / 2 });
  await S.frames(12);
  check('B shot', { blocked: 0, low: 0, maxDither: 0 });
  await S.shot('camact_cook');
  if (cfg.off) D.region('actorOccluderOff', { on: false });
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log, problems: problems.length };
} catch (e) {
  if (cfg.off) D.region('actorOccluderOff', { on: false });
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
