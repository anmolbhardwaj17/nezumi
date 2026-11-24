// P2-111 shots: a chapter card per viewport (debug ui('chapterCard')), waits for its hold, checks the caption stays on screen.
// P7-205: the scenario stages only cards the game still shows (the Chapter 1 start at the opening's end and the complete
// cards); a chapter's start from Chapter 2 on is its first mission's loading screen (P7-175), shot by loading_chapter_shots.
// The scenario sets the viewport; `window.__cardShot` (an eval step) names the card: {chapter, kind, name}. Under reduced
// motion (emulate step) the card must cut in: no transition and full opacity on the first frame.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const uiIdle = S.uiIdle || (async () => {
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  await S.until('the UI animations to finish', () => busy().length === 0, 1, { paused: true, wallMs: 8000 });
  await S.frames(1);
});
try {
  for (const want of window.__cardShots || []) {
    await S.until('no card', () => !ui().chapterCard.visible, 6, { paused: true, wallMs: 12000 });
    D.ui('chapterCard', { chapter: want.chapter, kind: want.kind || 'start' });
    await S.until('the card up', () => ui().chapterCard.visible && ui().chapterCard.phase !== 'hidden', 2, { paused: true, wallMs: 5000 });
    if (want.reduced) {
      await S.frames(1);
      const c = ui().chapterCard;
      log.push(`reduced motion: phase ${c.phase}, opacity ${c.opacity}, transition "${c.transition}", flag ${c.reducedMotion}`);
      if (!c.reducedMotion || c.opacity !== 1 || c.phase !== 'hold') return fail(`reduced motion did not cut in: ${JSON.stringify(c)}`);
    }
    await S.until('the card to hold', () => ui().chapterCard.phase === 'hold', 2, { paused: true, wallMs: 5000 });
    await S.until('the key art to load', () => [...document.querySelectorAll('#chapter-card img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true, wallMs: 10000 });
    await uiIdle();
    const c = ui().chapterCard;
    if (!document.fonts.check('700 64px "Noto Sans JP"', c.ja)) return fail(`glyphs for ${c.ja} not loaded`);
    for (const sel of ['.chapter-caption', '.ink-ja', '.ink-en', '.ink-skip']) {
      const r = document.querySelector(sel).getBoundingClientRect();
      if (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight + 0.5) return fail(`${sel} off screen at ${innerWidth}x${innerHeight}: ${JSON.stringify(r)}`);
    }
    const img = document.querySelector('#chapter-card .keyart-img');
    const ratio = img ? img.getBoundingClientRect().width / img.getBoundingClientRect().height : null;
    log.push(`${want.name}: ${c.kicker} ${c.ja} ${c.en} (${c.art}), image box ratio ${ratio && ratio.toFixed(3)} (art 1.5)`);
    if (ratio && Math.abs(ratio - 2560 / 1707) > 0.02) return fail(`the key art is stretched: ${ratio}`);
    // P2-184: the card's hold is stopped while the shot is taken (under load a shot can outlast the hold).
    D.ui('chapterCardHold', { on: true });
    try {
      await window.__shot(want.name);
    } finally {
      D.ui('chapterCardHold', { on: false });
    }
    document.getElementById('chapter-card').click(); // skip to the next
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
