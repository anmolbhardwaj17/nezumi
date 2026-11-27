// P2B look proof (P2B-002): the same camera poses before and after the look and life phase. Page-side script (the body of
// an async function). Data: harness/look_proof/poses.json as window.__scriptData (scenario step `data`). The page URL param
// `lookviews=a,b` runs a subset of views (lookproof.mjs --views passes it through NEZUMI_QUERY).
// For each view: loads the region with its variant (a hub view enters the den hub from a reset save, after every other
// view), checks that every anchor its poses name exists, then per pose places the rat with cameraPlace (feet, yaw, pitch,
// camYaw, arm: the real follow camera at rat height) or, for a talk pose, respawns on the anchor and talks (the hub talk
// two-shot), hides the HUD and shoots look_<view>_<pose>. Returns summary.shots with the camera of every shot, so two runs
// can be compared (lookproof.mjs --diff). Timing (P2-122): sim waits only, shots hold the sim.
// P2B-005: `lookquality=high` shoots the same poses on another preset (switched through the settings before the first
// load, so every region is built on it); `lookrepeat=1` also shoots each pose a second time on the same held step
// (look_<view>_<pose>__again), so two consecutive held frames can be diffed (flicker check).
// P5-030: a view may list `stage` and a pose `stage` (region commands `[cmd, args]` run in order: a view's after its load, a
// pose's before its cameraPlace: water levels, Gonzo, a pinned lightning flash) and `camera` (a region camera pose set with
// setCamera after the place, e.g. `arena_boss`).
const D = window.__nezumi.debug;
const S = window.__sim;
const P = window.__scriptData;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { shots } });
const shots = [];
const r3 = (v) => v.map((n) => Math.round(n * 1000) / 1000);

if (!P || !Array.isArray(P.views)) return { ok: false, reason: 'no poses data (scenario step data: harness/look_proof/poses.json)', log };
const only = (new URLSearchParams(location.search).get('lookviews') || '').split(',').filter(Boolean);
// The hub runs last: it enters the den hub through the hub flow, every other view is a plain free roam region load.
const views = P.views.filter((v) => !only.length || only.includes(v.id)).sort((a, b) => (a.hub ? 1 : 0) - (b.hub ? 1 : 0));
if (only.length && views.length !== only.length) return fail(`unknown view in lookviews: ${only.filter((id) => !P.views.some((v) => v.id === id)).join(', ')}`);
const settle = typeof P.settle === 'number' ? P.settle : 0.6;
const grounded = () => D.state().player && D.state().player.grounded;

try {
  if (window.innerWidth !== P.viewport[0] || window.innerHeight !== P.viewport[1]) return fail(`viewport ${window.innerWidth}x${window.innerHeight}, poses.json wants ${P.viewport.join('x')}`);
  if (window.devicePixelRatio !== P.dpr) return fail(`devicePixelRatio ${window.devicePixelRatio}, poses.json wants ${P.dpr}`);
  const params = new URLSearchParams(location.search);
  const q = params.get('quality');
  if (q !== P.quality) return fail(`quality ${q}, poses.json wants ${P.quality}`);
  const lookQuality = params.get('lookquality');
  const repeat = params.get('lookrepeat') === '1';
  if (lookQuality && lookQuality !== q) {
    D.ui('setting', { path: 'graphics.quality', value: lookQuality });
    await S.frames(3);
    if (D.ui('state').applied.quality !== lookQuality) return fail(`lookquality ${lookQuality} not applied (got ${D.ui('state').applied.quality})`);
    note(`quality switched to ${lookQuality}`);
  }
  // Region visuals that run on the global sim clock (the den's candle flicker, drips) look the same on every run only when
  // every shot lands on the same sim step: start from a fixed sim time; with lockstep and sim waits the rest follows.
  const START_0 = 3;
  const VIEW_SLOT = 6;
  // P7-448: the scenario's steps before this script run on the wall clock, so on a loaded machine the sim can already be past
  // the start: move the start to the next slot of the same grid (up to 4 later); only a boot far past it fails.
  let START_T = START_0;
  while (D.clock().t > START_T - 0.2 && START_T < START_0 + 4 * VIEW_SLOT) START_T += VIEW_SLOT;
  if (D.clock().t > START_T - 0.2) return fail(`the sim is already at ${D.clock().t.toFixed(2)} s, more than 4 slots past the fixed start ${START_0} s`);
  if (START_T !== START_0) note(`sim at ${D.clock().t.toFixed(2)} s at the script start: start moved to ${START_T} s`);
  // No region is loaded yet, so no exact hold: lockstep runs one fixed slice per frame, so the first frame at or past
  // START_T is the same step on every run.
  await S.until(`sim time ${START_T} s`, () => D.clock().t >= START_T - 1e-9, START_T + 1);
  const t0 = D.clock();
  for (const v of views) {
    if (v.hub) {
      D.mission('resetSave');
      await D.ui('den', { enter: true });
      await S.until('the den hub', () => D.ui('den').active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
    } else {
      await D.loadRegion(v.region, v.variant);
    }
    await S.until(`region ${v.region}`, () => D.state().region === v.region && grounded(), 10);
    // Each view starts its poses at a fixed sim time (a slot per view): a load (the hub entry above all) can take a few
    // frames more or less of sim, and a slot absorbs that, so every shot lands on the same step of every run.
    // P7-448: a slow load (a busy machine, the sliced region disposal) can pass its slot: take the next slot of the same
    // grid instead of failing (every shot still lands on a grid step). Only a load more than MAX_SKIP slots late (a real
    // hang) fails.
    const MAX_SKIP = 4;
    const nominalT = START_T + VIEW_SLOT * (views.indexOf(v) + 1);
    let slotT = nominalT;
    while (D.clock().t > slotT - 0.5 && slotT < nominalT + MAX_SKIP * VIEW_SLOT) slotT += VIEW_SLOT;
    if (D.clock().t > slotT - 0.5) return fail(`${v.id}: loaded at sim ${D.clock().t.toFixed(2)} s, more than ${MAX_SKIP} slots past its slot at ${nominalT} s`);
    if (slotT !== nominalT) note(`${v.id}: loaded at sim ${D.clock().t.toFixed(2)} s, took slot ${slotT} s (nominal ${nominalT} s)`);
    await S.until(`the view slot at ${slotT} s`, () => D.clock().t >= slotT - 1e-9, slotT - D.clock().t + 2);
    for (const [cmd, args] of v.stage || []) D.region(cmd, args);
    const live = new Set(D.region('anchors') || []);
    const missing = v.poses.flatMap((p) => [p.from, p.anchor]).filter((a) => a !== undefined && !live.has(a));
    if (missing.length) return fail(`${v.id}: unknown anchor(s) in ${v.region}: ${missing.join(', ')}`);
    for (const p of v.poses) {
      const name = `${v.id}_${p.id}`;
      if (p.talk) {
        const who = p.talk;
        const label = `Talk to ${who[0].toUpperCase()}${who.slice(1)}`;
        D.respawn(p.anchor);
        await S.until('the rat on the ground', grounded, 5);
        await S.until(`the ${label} prompt`, () => (D.ui('state').hud.prompt || '').includes(label), 3);
        await S.press('interact');
        await S.until('the talk two-shot', () => D.ui('den').talkCamera && D.ui('den').talkCamera.who === who, 4);
        await S.waitSim(0.8);
      } else {
        for (const [cmd, args] of p.stage || []) D.region(cmd, args);
        const args = { feet: p.feet, yaw: p.yaw, pitch: p.pitch };
        if (typeof p.camYaw === 'number') args.camYaw = p.camYaw;
        if (typeof p.arm === 'number') args.arm = p.arm;
        if (!D.region('cameraPlace', args)) return fail(`${name}: cameraPlace failed`);
        await S.waitSim(settle);
        // P7-445: `camera` may also be a free pose `{pos, target}` (the actor framed at a frame edge); the follow camera's clear
        // line (cameraInfo) does not apply to it.
        if (typeof p.camera === 'string' || (p.camera && Array.isArray(p.camera.pos) && Array.isArray(p.camera.target))) {
          D.setCamera(p.camera);
          await S.waitSim(0.3);
        }
      }
      D.hud(false);
      await S.frames(2);
      const ci = D.region('cameraInfo') || {};
      const pos = D.state().player ? D.state().player.pos : null;
      const rec = { name, view: v.id, pose: p.id, region: v.region, cam: ci.pos ? r3(ci.pos) : null, dir: ci.dir ? r3(ci.dir) : null, rat: pos ? r3(pos) : null, clear: ci.clear !== false || (p.camera !== null && typeof p.camera === 'object'), t: Math.round(D.clock().t * 1000) / 1000 };
      // P2B-010: the colour grade on screen (key and blend; null on Low or with ?grade=off: no LUT).
      const gr = D.region('grade');
      rec.grade = gr && gr.built && gr.on ? gr.key : null;
      rec.gradeBlend = gr ? gr.blend : null;
      if (!rec.clear) note(`${name}: camera not clear`);
      if (repeat) {
        // Two consecutive frames of one held step: anything that differs is flicker (AO noise, unstable post). The same
        // two frames before the hold as S.shot, so the shots land on the same step as a plain run's.
        await S.frames(2);
        const paused = await S.holdNow();
        try {
          await S.frames(1);
          await window.__shot(`look_${name}`);
          await S.frames(1);
          await window.__shot(`look_${name}__again`);
        } finally {
          if (paused) D.region('simHold', { release: true });
        }
      } else await S.shot(`look_${name}`);
      shots.push(rec);
      note(`${name}: cam ${JSON.stringify(rec.cam)} rat ${JSON.stringify(rec.rat)}`);
      if (p.talk) await S.until('the talk to end', () => D.ui('den').talkCamera === null, 15).catch(() => note(`${name}: the talk did not end in 15 s`));
    }
  }
  // P2B-034 gate: every pose of the views run was shot, each with a clear camera (the light check of every shot runs
  // after the scenario, in verify).
  const want = views.reduce((n, v) => n + v.poses.length, 0);
  if (shots.length !== want) return fail(`${shots.length} of ${want} poses shot`);
  const blocked = shots.filter((s) => !s.clear).map((s) => s.name);
  if (blocked.length) return fail(`camera not clear at ${blocked.join(', ')}`);
  return { ok: true, log, summary: { shots, start: { t: t0.t, steps: t0.steps, scale: t0.scale, lockstep: t0.lockstep } } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
