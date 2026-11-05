// Chapter 5 cosmetics (P6-010). Page-side, run in rat_lab: the gold aviators and the silent bell collar alone on Haru
// standing still (`rat_sockets_aviators_gold_<view>`, `rat_sockets_silent_bell_<view>`), Ginko in Tetsu's haori cut for her
// (`ginko_haori_<view>`, with her earring), then each walking (rat_sockets_aviators_gold_walk, rat_sockets_silent_bell_walk,
// ginko_haori_walk) and the bell from the follow camera's height behind (rat_sockets_silent_bell_rear).
// FAILS when the lab does not report the cosmetic on its socket.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const LOOKS = [
  ['rat_sockets_aviators_gold', 'haru', { eyes: 'aviatorsGold' }, 'eyes', ['front', 'three_quarter', 'face_front', 'face_three_quarter', 'head', 'head_right', 'side']],
  ['rat_sockets_silent_bell', 'haru', { neck: 'silentBell' }, 'neck', ['front', 'three_quarter', 'three_quarter_right', 'side', 'face_front', 'rear_three_quarter']],
  ['ginko_haori', 'ginko', { body: 'haoriGinko', earL: 'earring' }, 'body', ['front', 'three_quarter', 'side', 'rear_three_quarter', 'top']],
];
const shot = async (name) => {
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot(name);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const [name, variant, cosmetics, slot, views] of LOOKS) {
    for (const view of views) {
      const r = D.region('hero', { variant, state: 'idle', view, cosmetics, steps: 120, hold: true, phase: 0 });
      if (!r || r.error) problems.push(`hero ${name} ${view}: ${JSON.stringify(r)}`);
      if (view === 'front') log.push(`${name}: ${JSON.stringify(r && r.cosmetics ? r.cosmetics : r)}`.slice(0, 200));
      if (r && r.cosmetics && r.cosmetics[slot] !== cosmetics[slot]) problems.push(`${name}: ${cosmetics[slot]} is not on ${slot}: ${JSON.stringify(r.cosmetics)}`);
      await shot(`${name}_${view}`);
    }
    D.region('hero', { variant, state: 'walk', view: 'three_quarter', cosmetics, steps: 90, hold: true });
    await shot(`${name}_walk`);
  }
  D.region('hero', { variant: 'haru', state: 'walk', view: 'rear', cosmetics: { neck: 'silentBell' }, steps: 90, hold: true });
  await shot('rat_sockets_silent_bell_rear');
  // Sneaking (the chest lowest): the bell still hangs clear of the floor.
  D.region('hero', { variant: 'haru', state: 'sneak', view: 'side', cosmetics: { neck: 'silentBell' }, steps: 90, hold: true });
  await shot('rat_sockets_silent_bell_sneak');
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
