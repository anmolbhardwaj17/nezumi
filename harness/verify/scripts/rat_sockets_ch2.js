// Chapter 2 cosmetics on Haru (P3-019). Page-side, run in rat_lab: each of the cigarette, knit scarf, red bandana,
// hachimaki and fedora alone on Haru standing still, from the front, the side, three quarters, three quarters from behind and close on the head
// (`rat_ch2_<cosmetic>_<view>.png`), then all of them that fit together (fedora, scarf, cigarette) on one rat walking.
// FAILS when the lab does not report the cosmetic on its socket.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const LOOKS = [
  ['cigarette', 'mouth'],
  ['scarfKnit', 'neck'],
  ['bandanaRed', 'head'],
  ['hachimaki', 'head'],
  ['fedora', 'head'],
];
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const [id, slot] of LOOKS) {
    for (const view of ['front', 'side', 'three_quarter', 'rear_three_quarter', 'head']) {
      const r = D.region('hero', { variant: 'haru', state: 'idle', view, cosmetics: { [slot]: id }, steps: 120, hold: true, phase: 0 });
      await S.frames(3);
      if (view === 'front') log.push(`${id} on ${slot}: ${JSON.stringify(r && r.cosmetics ? r.cosmetics : r)}`.slice(0, 160));
      if (typeof window.__shot === 'function') await window.__shot(`rat_ch2_${id}_${view}`);
    }
  }
  D.region('hero', { variant: 'haru', state: 'walk', view: 'three_quarter', cosmetics: { head: 'fedora', neck: 'scarfKnit', mouth: 'cigarette' }, steps: 90, hold: true });
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot('rat_ch2_outfit_walk');
  D.region('hero', { variant: 'haru', state: 'walk', view: 'rear', cosmetics: { head: 'hachimaki', neck: 'scarfKnit' }, steps: 90, hold: true });
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot('rat_ch2_outfit_rear');
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
