// The hidden cheese prizes on Haru (P6-006). Page-side, run in rat_lab: the Cheese Rind Hat on Haru standing still (front,
// three quarters, side, head from both sides, rear), the other three rinds three quarters on (rat_cheese_<id>_<view>), and the
// first hat running (rat_cheese_run, rat_cheese_run_head). FAILS when the lab refuses a pose.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const shot = async (name) => {
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot(name);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const view of ['front', 'three_quarter', 'side', 'head', 'head_right', 'rear']) {
    const r = D.region('hero', { variant: 'haru', state: 'idle', view, cosmetics: { head: 'rindHat' }, steps: 120, hold: true, phase: 0 });
    if (!r || r.error) problems.push(`hero ${view}: ${JSON.stringify(r)}`);
    await shot(`rat_cheese_rindHat_${view}`);
  }
  for (const id of ['rindHatRed', 'rindHatSmoked', 'rindHatBlue']) {
    const r = D.region('hero', { variant: 'haru', state: 'idle', view: 'head', cosmetics: { head: id }, steps: 120, hold: true, phase: 0 });
    if (!r || r.error) problems.push(`hero ${id}: ${JSON.stringify(r)}`);
    await shot(`rat_cheese_${id}_head`);
  }
  D.region('hero', { variant: 'haru', state: 'run', view: 'three_quarter', cosmetics: { head: 'rindHat' }, steps: 90, hold: true });
  await shot('rat_cheese_run');
  D.region('hero', { variant: 'haru', state: 'run', view: 'head_right', cosmetics: { head: 'rindHat' }, steps: 90, hold: true });
  await shot('rat_cheese_run_head');
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
