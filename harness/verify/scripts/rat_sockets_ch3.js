// Chapter 3 cosmetics on Haru (P4-016). Page-side, run in rat_lab: each of the eye patch, the leather vest and the mini
// haori alone on Haru standing still, from the front, the side, three quarters, three quarters from behind and close on
// the head (`rat_ch3_<cosmetic>_<view>.png`; the eye patch is on the right eye, so it also gets the lab's
// three_quarter_right and head_right views), then the eye patch with the vest walking (rat_ch3_outfit_walk) and the
// eye patch with the haori trotting from behind (rat_ch3_outfit_rear).
// FAILS when the lab does not report the cosmetic on its socket.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const LOOKS = [
  ['eyePatch', 'eyes'],
  ['leatherVest', 'body'],
  ['haoriMini', 'body'],
];
const VIEWS = { eyePatch: ['front', 'side', 'three_quarter', 'three_quarter_right', 'head', 'head_right'], leatherVest: ['front', 'side', 'three_quarter', 'rear_three_quarter'], haoriMini: ['front', 'side', 'three_quarter', 'rear_three_quarter'] };
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const [id, slot] of LOOKS) {
    for (const view of VIEWS[id]) {
      const r = D.region('hero', { variant: 'haru', state: 'idle', view, cosmetics: { [slot]: id }, steps: 120, hold: true, phase: 0 });
      await S.frames(3);
      if (view === 'front') log.push(`${id} on ${slot}: ${JSON.stringify(r && r.cosmetics ? r.cosmetics : r)}`.slice(0, 160));
      if (r && r.cosmetics && r.cosmetics[slot] !== id) problems.push(`${id} is not on ${slot}: ${JSON.stringify(r.cosmetics)}`);
      if (typeof window.__shot === 'function') await window.__shot(`rat_ch3_${id}_${view}`);
    }
  }
  D.region('hero', { variant: 'haru', state: 'walk', view: 'three_quarter_right', cosmetics: { eyes: 'eyePatch', body: 'leatherVest' }, steps: 90, hold: true });
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot('rat_ch3_outfit_walk');
  D.region('hero', { variant: 'haru', state: 'walk', view: 'side', cosmetics: { eyes: 'eyePatch', body: 'haoriMini' }, steps: 90, hold: true });
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot('rat_ch3_outfit_walk_side');
  D.region('hero', { variant: 'haru', state: 'run', view: 'rear', cosmetics: { eyes: 'eyePatch', body: 'haoriMini' }, steps: 90, hold: true });
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot('rat_ch3_outfit_rear');
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
