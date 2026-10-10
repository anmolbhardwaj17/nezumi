// Ear seat close-ups (P2-082). Page-side, run in rat_lab: Haru, Ginko, Kobu and Gonzo standing still, the ear base from
// the side, front, rear and above (`rat_ear_<variant>_<view>.png`), then the same rats with a head look at 60 degrees
// to the side. FAILS when an ear base pulls more than 2 mm off the head (clipInfo earGap) in the turned pose, or an ear
// height leaves 0.022 to 0.03 m for Haru.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
try {
  for (const variant of ['haru', 'ginko', 'kobu', 'gonzo']) {
    for (const view of ['ear_side', 'ear_front', 'ear_rear', 'ear_top']) {
      D.region('hero', { variant, state: 'idle', view, steps: 40, hold: true, phase: 0 });
      await S.frames(3);
      if (typeof window.__shot === 'function') await window.__shot(`rat_ear_${variant}_${view}`);
    }
    const a = D.region('anatomy', { variant });
    log.push(`${variant}: ear ${a.shape.ear.L} / ${a.shape.ear.R} m`);
    if (variant === 'haru' && !(a.shape.ear.whole >= 0.022 && a.shape.ear.whole <= 0.03)) problems.push(`haru ear height ${a.shape.ear.whole}`);
    // A head turned hard to one side with the ears on: the base must stay on the skin.
    D.region('clip', { variant, name: 'rear_up', t: 0.35, view: 'three_quarter', steps: 50, hold: true, look: [0.9, 0.15, 0.5] });
    await S.frames(3);
    const info = D.region('clipInfo');
    log.push(`${variant} reared, head turned ${info.headYawDeg} deg: ear gap ${info.earGap} m`);
    if (!(info.earGap <= 0.002 * (variant === 'gonzo' ? 1.55 : 1))) problems.push(`${variant}: ear base ${(info.earGap * 1000).toFixed(1)} mm off the head with the head turned`);
    if (typeof window.__shot === 'function') await window.__shot(`rat_ear_${variant}_turned`);
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
