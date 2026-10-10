// Surface transition sequences (P2-081, VERIFY.md rubric 17). Page side: the body of an async function, run in rat_lab.
// Config window.__cornerSeq = { moves: ['floor_wall', ...], frames: 12, variant?: 'haru' }. For each transition:
// 1. the probe (debug.region('cornerProbe')) runs the whole move in 60 Hz steps and measures every step: the largest
//    spine and tail joint bend, neck and skull bends, the hips' turn per step, the least clearance of the body fur, the
//    paws and feet and the tail from the prop (m, negative inside), and how many of the 12 shot frames are bent across the
//    corner (snout segment against the pelvis over 30 degrees);
// 2. 12 side view stills spread over the move, each rebuilt from the start (`region('corner', {t, hold})`), shots
//    `rat_seq_corner_<move>_side_<n>.png`.
// FAILS a spine or tail joint over 35 degrees, a root turn over 4 degrees per 60 Hz step, anything more than 3 mm into the
// surface, or fewer than 3 bent shot frames. Numbers in `metrics` (one row per move and number).
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__cornerSeq || {};
const LIMIT = { bend: 35, root: 4, depth: -0.003, bentShots: 3 };
const log = [];
const problems = [];
const metrics = {};
const row = (id, value, range, unit) => {
  const ok = value >= range[0] && value <= range[1];
  metrics[id] = { value, range, ok, enforced: true, unit };
  if (!ok) problems.push(`${id} ${value}${unit === 'm' ? ' m' : unit === 'deg' ? ' deg' : ''} outside ${range.join('..')}`);
};
try {
  const moves = cfg.moves || ['floor_wall', 'wall_top', 'top_wall', 'outside', 'pipe'];
  const frames = cfg.frames || 12;
  for (const mv of moves) {
    const p = D.region('cornerProbe', { transition: mv, ...(cfg.variant ? { variant: cfg.variant } : {}) });
    if (!p || p.error) return { ok: false, reason: `corner ${mv}: ${p && p.error}`, log };
    log.push(`${mv}: spine ${p.maxSpineDeg} deg (${p.spineBone}), neck ${p.maxNeckDeg}, tail ${p.maxTailDeg}, tail root ${p.tailRootDeg}, root step ${p.maxRootStepDeg} deg at ${p.rootAt} s, body ${p.minBody} m at ${p.bodyAt}, paws ${p.minPaws} at ${p.pawsAt}, tail ${p.minTail} at ${p.tailAt}, lag ${p.maxLag} m, bent shots ${p.bentShots}, bent steps ${p.bentSteps}/${p.steps}`);
    row(`${mv}_spine_bend`, p.maxSpineDeg, [0, LIMIT.bend], 'deg');
    row(`${mv}_tail_bend`, Math.max(p.maxTailDeg, p.tailRootDeg), [0, LIMIT.bend], 'deg');
    row(`${mv}_root_step`, p.maxRootStepDeg, [0, LIMIT.root], 'deg');
    row(`${mv}_clearance`, Math.min(p.minBody, p.minPaws, p.minTail), [LIMIT.depth, 1], 'm');
    row(`${mv}_bent_shots`, p.bentShots, [LIMIT.bentShots, frames], 'frames');
    metrics[`${mv}_neck_bend`] = { value: p.maxNeckDeg, enforced: false, unit: 'deg' };
    const dur = D.region('corner', { transition: mv, t: 0, hold: true }).duration;
    for (let n = 0; n < frames; n++) {
      D.region('corner', { transition: mv, t: (dur * n) / (frames - 1), hold: true });
      await S.frames(3);
      if (typeof window.__shot === 'function') await window.__shot(`rat_seq_corner_${mv}_side_${n}`);
    }
  }
  return problems.length ? { ok: false, reason: problems.join('; '), metrics, log } : { ok: true, metrics, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), metrics, log };
}
