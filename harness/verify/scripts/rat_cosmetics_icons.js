// P7-002 / P7-102: every shop cosmetic alone on Haru standing still, three quarter, front and close on the head
// (`rat_icons_<id>_<view>.png`), to read next to its wardrobe icon (public/assets/icons/icon_<item>.webp), then Gonzo with his
// pull tab chain and Tetsu in his haori (with his scar) as hero shots (`rat_icons_gonzo_<view>`, `rat_icons_tetsu_<view>`).
// FAILS when the lab does not report the cosmetic on its socket.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const HARU = [
  ['chain', 'neck'],
  ['sunglasses', 'eyes'],
  ['bandanaRed', 'head'],
  ['haoriMini', 'body'],
  ['capsule', 'mouth'],
  ['cigarette', 'mouth'],
  ['hachimaki', 'head'],
  ['scarfKnit', 'neck'],
  ['fedora', 'head'],
  ['eyePatch', 'eyes'],
  ['leatherVest', 'body'],
  ['aviatorsGold', 'eyes'],
  ['foilTooth', 'mouth'],
  ['silentBell', 'neck'],
];
// A subset while iterating: index.html?debug=1&icons=chain,gonzo&iconViews=side,head (shoot.mjs --url).
const Q = new URLSearchParams(location.search);
const only = (Q.get('icons') || '').split(',').filter(Boolean);
const viewsOverride = Q.get('iconViews');
const shot = async (name) => {
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot(name);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const [id, slot] of HARU) {
    if (only.length && !only.includes(id)) continue;
    const views = viewsOverride ? viewsOverride.split(',') : slot === 'mouth' ? ['three_quarter', 'front', 'mouth_front'] : slot === 'body' ? ['three_quarter', 'front', 'rear_three_quarter'] : ['three_quarter', 'front', 'head'];
    for (const view of views) {
      const r = D.region('hero', { variant: 'haru', state: 'idle', view, cosmetics: { [slot]: id }, steps: 120, hold: true, phase: 0 });
      if (!r || r.error) problems.push(`hero ${id} ${view}: ${JSON.stringify(r)}`);
      else if (r.cosmetics && r.cosmetics[slot] !== id) problems.push(`${id} is not on ${slot}: ${JSON.stringify(r.cosmetics)}`);
      if (view === 'three_quarter' && r && r.budget) log.push(`${id}: ${JSON.stringify(r.budget)}`.slice(0, 160));
      await shot(`rat_icons_${id}_${view}`);
    }
  }
  if (!only.length || only.includes('gonzo')) {
    for (const view of ['three_quarter', 'front', 'head']) {
      D.region('hero', { variant: 'gonzo', state: 'idle', view, cosmetics: { neck: 'silverChain' }, steps: 120, hold: true, phase: 0 });
      await shot(`rat_icons_gonzo_${view}`);
    }
  }
  if (!only.length || only.includes('tetsu')) {
    for (const view of ['three_quarter', 'side', 'face_three_quarter', 'face_front']) {
      D.region('hero', { variant: 'tetsu', state: 'idle', view, cosmetics: { body: 'haori' }, steps: 120, hold: true, phase: 0 });
      await shot(`rat_icons_tetsu_${view}`);
    }
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
