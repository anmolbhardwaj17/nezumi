// Pose clip frame sequences (P2-053). Page-side: the body of an async function, run in rat_lab. Config
// window.__clipSeq = { name, views?: ['side', 'three_quarter'], frames?: 6 }. For each view, six stills of the clip pinned
// at evenly spaced times (start to end) at full weight, each rebuilt from the same start so the sequence is repeatable.
// Shots `rat_seq_<clip>_<view>_<n>.png`. FAILS when a frame pushes a limb into the torso (3 mm) or, on a grounded
// frame, a paw under the floor (2 mm).
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cfg = window.__clipSeq || {};
const log = [];
const problems = [];
try {
  if (!cfg.name) return { ok: false, reason: 'no clip name in window.__clipSeq', log };
  const views = cfg.views || ['side', 'three_quarter'];
  const frames = cfg.frames || 6;
  const first = D.region('clip', { name: cfg.name, t: 0, view: views[0], steps: 1, hold: true });
  if (!first || first.error) return { ok: false, reason: `clip ${cfg.name}: ${first && first.error}`, log };
  const dur = first.duration;
  for (const view of views) {
    for (let n = 0; n < frames; n++) {
      const t = (dur * n) / (frames - 1);
      D.region('clip', { name: cfg.name, t, view, steps: 60, hold: true });
      await sleep(150);
      const info = D.region('clipInfo');
      const grounded = first.grounded === true || (Array.isArray(first.grounded) && t >= first.grounded[0] - 1e-6 && t <= first.grounded[1] + 1e-6);
      log.push(`${view} ${n} t ${t.toFixed(3)}: eye ${info.eyeY} ground ${info.groundMin} torso ${info.torsoDepth}`);
      if (info.torsoDepth > 0.003) problems.push(`${view} ${n}: a limb ${(info.torsoDepth * 1000).toFixed(1)} mm into the torso`);
      if (grounded && info.groundMin < -0.002) problems.push(`${view} ${n}: a paw ${(-info.groundMin * 1000).toFixed(1)} mm under the floor`);
      if (typeof window.__shot === 'function') await window.__shot(`rat_seq_${cfg.name}_${view}_${n}`);
    }
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
