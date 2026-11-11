// P7-175: the merged chapter and mission loading screen as a still (debug loadingDemo): "Chapter 3", the chapter's name and
// 白猫 over the mission title (A Crow Wants Shiny Things), a Chapter 3 tip under it. Run at 1280x720 and 1920x1080 (the
// scenario sets the viewport). Checks the kicker names the chapter, nothing overflows, and the key art is loaded first.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const artImgs = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
try {
  const tips = (window.__scriptData?.tips || []).filter((t) => t.chapter === 3);
  const tip = tips.sort((a, b) => b.text.length - a.text.length)[0];
  D.ui('loadingDemo', { chapter: 3, title: 'A Crow Wants Shiny Things', ...(tip ? { tipId: tip.id } : {}), progress: 0.55 });
  await S.until('the key art loaded', () => {
    const l = ui().loading;
    const imgs = artImgs();
    return !!l && l.visible && l.art === 'keyart' && imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  }, 2, { paused: true, wallMs: 10000 });
  await Promise.all(artImgs().map((i) => (typeof i.decode === 'function' ? i.decode().catch(() => null) : null)));
  await S.uiIdle('the screen to settle');
  await S.frames(2);
  const l = ui().loading;
  note(`${innerWidth}x${innerHeight}: kicker "${l.kicker}" name "${l.chapterName}" title "${l.title}" tip ${l.tipId} (${(l.tip || '').length} chars)`);
  if (l.chapter !== 3 || l.chapterName !== 'The White Cat' || !/^Chapter 3/.test(l.kicker || '') || !(l.kicker || '').includes('白猫')) return fail(`kicker ${JSON.stringify(l)}`);
  const out = [];
  for (const sel of ['.loading-caption', '.ink-kicker', '.ink-title', '.loading-tip-text', '.loading-progress']) {
    const r = document.querySelector(`#loading-screen ${sel}`).getBoundingClientRect();
    if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) out.push(`${sel} off screen`);
  }
  const k = document.querySelector('#loading-screen .ink-kicker').getBoundingClientRect();
  const t = document.querySelector('#loading-screen .ink-title').getBoundingClientRect();
  if (k.bottom > t.top + 1) out.push('the kicker overlaps the title');
  if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
  if (out.length) return fail(out.join('; '));
  await window.__shot(`loading_chapter_${innerWidth}x${innerHeight}`);
  D.ui('loadingDemo', { hide: true });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
