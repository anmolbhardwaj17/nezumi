// P7-445: actors never vanish at the frame edge. Page-side script (the body of an async function). P7-417 frustum culls
// rats and humans (P7-445 also cats) by a sphere given up front (the rest pose's, at twice its radius). A part of a body
// outside that sphere could be culled while it is in frame. `region('cullAudit')` measures, camera free, the worst ratio of
// any drawn (skinned) vertex's distance from the sphere's centre to its radius: under 1 no camera can cull a mesh while any
// of it is in view. This walks the poses that stretch a body most:
//   rat_lab: every rat variant in every gait state with every cosmetic worn (the skinned haori, scarf), the two climbs, and
//     every pose clip at seven times (rear up, hang, stretch, swing, the long jumps), Haru;
//   human_lab: every human variant in every state (reach with the arm out, stomp, kneel, sweep, doze, ride), walking;
//   shiro_lab: Shiro, the loaf market cat and the kitten walking, running, jumping up, dropping down, leaping a gap, sat and curled.
// FAILS when a culled mesh reaches past 0.97 of its sphere's radius (3 percent headroom). summary.rows has the worst ratio
// per mesh label. Timing: the labs hold or step their own poses; samples wait whole render frames (window.__sim).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const LIMIT = 0.97;
const worst = new Map();
const take = (where) => {
  const r = D.region('cullAudit', { sample: true });
  for (const row of r.rows) {
    const w = worst.get(row.label);
    if (!w || row.worst > w.worst) worst.set(row.label, { ...row, where });
  }
  D.region('cullAudit', { reset: true });
};
const load = async (region) => {
  await D.loadRegion(region, { time: 'night', weather: 'clear' });
  await S.until(`region ${region}`, () => D.state().region === region, 30);
  await S.frames(3);
};
try {
  D.region('cullAudit', { on: false, reset: true });
  // --- rats
  await load('rat_lab');
  const clips = (D.region('clip', { name: '__list' }) || {}).clips || [];
  const variants = (D.region('lineup', { hold: true }) || {}).variants || ['haru'];
  const states = ['idle', 'walk', 'run', 'sneak', 'carry', 'gnaw', 'air'];
  for (const variant of [...new Set(['haru', 'gonzo', ...variants])]) {
    for (const state of states) {
      D.region('hero', { variant, state, cosmetics: 'all', steps: 60, hold: false });
      for (let i = 0; i < 6; i++) {
        await S.frames(4);
        take(`${variant} ${state}`);
      }
    }
  }
  // The skinned pieces (eye patch, mini haori, leather vest) take the body's sphere: every state with them on.
  for (const set of [{ eyes: 'eyePatch', body: 'haoriMini' }, { body: 'leatherVest' }]) {
    for (const state of states) {
      D.region('hero', { state, cosmetics: set, steps: 60, hold: false });
      for (let i = 0; i < 4; i++) {
        await S.frames(4);
        take(`haru ${state} ${Object.values(set).join('+')}`);
      }
    }
  }
  for (const climb of ['wall', 'pole']) {
    D.region('hero', { state: 'climb', climb, cosmetics: 'all', steps: 60, hold: false });
    for (let i = 0; i < 6; i++) {
      await S.frames(4);
      take(`haru climb ${climb}`);
    }
  }
  log.push(`rats: ${clips.length} clips`);
  for (const name of clips) {
    const first = D.region('clip', { name, t: 0, steps: 1, hold: true });
    const dur = first && typeof first.duration === 'number' ? first.duration : 1;
    for (let n = 0; n <= 6; n++) {
      D.region('clip', { name, t: (dur * n) / 6, steps: 30, hold: true, cosmetics: 'all' });
      await S.frames(2);
      take(`clip ${name} ${n}/6`);
    }
  }
  // --- humans
  await load('human_lab');
  const humans = ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger', 'staff', 'bagman', 'customer', 'exterminator', 'maintenance_worker', 'priest', 'old_cook', 'dogcatcher', 'attendant', 'bather', 'mori_bath', 'kujo_staff', 'dock_worker'];
  const hstates = ['idle', 'walk', 'run', 'turn', 'look', 'peer', 'stomp', 'reach', 'sit', 'spray', 'kneel', 'lamp', 'sweep', 'doze', 'cradle'];
  for (const variant of humans) {
    for (const pose of hstates) {
      D.region('humanPose', { variant, pose, steps: 30, hold: false, item: true });
      for (let i = 0; i < 4; i++) {
        await S.frames(5);
        take(`${variant} ${pose}`);
      }
    }
  }
  D.region('humanBike', { speed: 4, steps: 30, hold: false });
  for (let i = 0; i < 4; i++) {
    await S.frames(5);
    take('bike');
  }
  // --- cats (shiro_lab: Shiro on the standing rig; the loaf market cat and the kitten spawned in his place)
  await load('shiro_lab');
  const stage = async (tag, args, ts) => {
    for (const t of ts) {
      if (!D.region('catStage', { ...args, t })) return false;
      await S.frames(2);
      take(`${tag} ${t}`);
    }
    return true;
  };
  const leapAt = (from, to, via) => {
    const p = D.region('catPath', { from, to });
    const m = p && p.found ? p.moves.find((x) => x.via === via) : null;
    return m ? { at: m.from, yaw: Math.atan2(m.to[0] - m.from[0], m.to[2] - m.from[2]), to } : null;
  };
  let catOk = true;
  for (const look of ['shiro', 'market', 'kit_shiro']) {
    if (look !== 'shiro') {
      for (const id of ['shiro', 'cat_audit']) D.region('catRemove', { id });
      if (!D.region('catSpawn', { id: 'cat_audit', look, at: [-4.6, 0, -3.1], yaw: 1.5708 })) {
        log.push(`catSpawn ${look} failed`);
        continue;
      }
    }
    for (const gait of ['walk', 'run']) catOk = (await stage(`${look} ${gait}`, { at: [-4.6, 0, -3.1], yaw: 1.5708, to: [4.6, 0, -3.1], gait }, [0.6, 1.0, 1.3, 1.6, 1.7, 1.8])) && catOk;
    for (const [from, to, via, ts] of [[[-2.3, 0, -1.6], 'box_one', 'jump', [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1.0]], ['box_one', [-2.3, 0, -1.7], 'drop', [0.3, 0.45, 0.55, 0.65, 0.75, 0.9]], [[-1.3, 1.0, 1.7], [0.9, 1.0, 1.7], 'leap', [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.8]]]) {
      const f = typeof from === 'string' ? D.region('anchorPos', { name: from }) : from;
      const t2 = typeof to === 'string' ? D.region('anchorPos', { name: to }) : to;
      const st = f && t2 ? leapAt(f, t2, via) : null;
      if (!st) {
        log.push(`${look}: no ${via} path`);
        continue;
      }
      await stage(`${look} ${via}`, { ...st, gait: 'walk' }, ts);
    }
    for (const hold of ['sit', 'curl']) {
      D.region('catHeld', { at: [-4.6, 0, -3.1], yaw: 1.5708, hold, t: 1.5 });
      await S.frames(2);
      take(`${look} ${hold}`);
    }
  }
  if (!catOk) log.push('shiro_lab: catStage failed (no moving cat)');
  D.region('catHold', { on: false });
  const rows = [...worst.values()].sort((a, b) => b.worst - a.worst);
  for (const r of rows) log.push(`${r.label}: worst ${r.worst} (${r.where})${r.culled ? '' : ' not culled'}, ${r.samples} samples`);
  const over = rows.filter((r) => r.culled && r.worst > LIMIT);
  const summary = { limit: LIMIT, rows };
  if (over.length) return { ok: false, reason: `drawn past ${LIMIT} of the cull sphere: ${over.map((r) => `${r.label} ${r.worst} at ${r.where}`).join('; ')}`, log, summary };
  return { ok: true, log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
