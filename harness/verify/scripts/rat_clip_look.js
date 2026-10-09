// Masked layers (P2-053): rear_up owns the body and tail and only levels the nose; the gait and the head look at turn the
// head. Test sounds 1 m away at 30 and 75 degrees to the rat's left: the head turns toward each (30 degrees or more for
// the 75 degree sound) while the body holds the rear up pose, the ears stay seated on the head (earGap 2 mm or less), and
// with no sound the head stays near straight ahead. Shots rat_clip_look_<deg>_<view>.png.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
try {
  const still = D.region('clip', { name: 'rear_up', t: 0.35, view: 'front', steps: 50, hold: true, look: null });
  if (!still || still.error) return { ok: false, reason: `rear_up: ${still && still.error}`, log };
  const off = D.region('clipInfo');
  log.push(`no sound: head yaw ${off.headYawDeg} deg, eye ${off.eyeY} m, ear gap ${off.earGap} m`);
  if (Math.abs(off.headYawDeg) > 25) problems.push(`head turned ${off.headYawDeg} deg with no sound`);
  const results = {};
  for (const deg of [30, 75]) {
    const a = (deg * Math.PI) / 180;
    // +x is the rat's left (it faces +z in the lab); the sound sits at about eye height.
    const look = [Math.sin(a), 0.15, Math.cos(a)];
    for (const view of ['front', 'three_quarter', 'face']) {
      D.region('clip', { name: 'rear_up', t: 0.35, view, steps: 50, hold: true, look });
      await S.frames(3);
      if (typeof window.__shot === 'function') await window.__shot(`rat_clip_look_${deg}_${view}`);
    }
    const on = D.region('clipInfo');
    results[deg] = on;
    log.push(`sound at ${deg} deg: head yaw ${on.headYawDeg} deg (target ${on.targetYawDeg}), look ${on.lookStrength}, eye ${on.eyeY} m, ear gap ${on.earGap} m`);
    if (!(on.headYawDeg >= Math.min(30, deg * 0.7))) problems.push(`sound at ${deg} deg: head turned only ${on.headYawDeg} deg`);
    if (!(on.eyeY >= 0.12)) problems.push(`sound at ${deg} deg: not reared up (eye ${on.eyeY} m)`);
    if (!(on.earGap <= 0.002)) problems.push(`sound at ${deg} deg: an ear pulled ${(on.earGap * 1000).toFixed(1)} mm off the head`);
    if (!on.layers.some((l) => l.name === 'rear_up' && l.w >= 0.999)) problems.push('rear_up is not playing at full weight');
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log, value: { off, results } } : { ok: true, log, value: { off, results } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
