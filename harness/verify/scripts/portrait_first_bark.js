// Portraits on the first line of a session (P2-134). Page-side: the body of an async function. The scenario starts on a fresh
// page, so nothing is cached but what the mission start preloaded. M02 starts at cp_shade (the night cook mopping nearby).
//   A  the mission start preloaded every portrait M02 can show (its dialogue and the night cook's barks): the preload record
//      lists portrait_human_night_cook and every listed portrait is decoded before the first bark.
//   B  the cook spots the rat (staged with region('aiAlert'), a flow check): a per render frame probe watches the subtitle
//      box from before the bark on. On EVERY frame the box shows a line, the portrait box is either hidden or its image is
//      decoded (the cache says ready and a fresh Image of the same url is complete). The first bark frame is shot
//      (portrait_first_bark) and must show the cook's portrait (preloaded, so it is drawn).
//   C  a speaker the mission did not preload (Tetsu, CH1_den_tetsu_pup via ui('say')): the first frame shows no portrait box
//      (pending) or a decoded one, never an empty box; the portrait appears once decoded while the line is up.
// P2B-115: the staged sighting is a catch, and the caught flow fades to black on the wall clock (src/ui/retryFlow.ts). On a
// loaded page (sweep 51b1b69, load 58) portrait_late_ready landed in that fade (mean 0.052). The flow is held at the end of
// its hold phase (debug ui('retryHold')) for both stills, each still asserts the overlay is clear, and finally releases it.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const ui = () => D.ui('state');
/** The black overlay's opacity (src/ui/fade.ts): a still must not land in a caught flow's fade. */
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearStill = async (name) => {
  const f = fadeNow();
  if (f > 0.01) return `${name}: the black overlay is at ${f.toFixed(2)} (caught flow ${JSON.stringify(ui().retry)})`;
  await S.shot(name);
  return null;
};

const cacheState = (url) => ui().portraits.cache[url] ?? null;
const urlOf = (el) => {
  const m = /url\("?([^")]+)"?\)/.exec(el.style.backgroundImage || '');
  return m ? m[1] : null;
};
/** A url whose decoded image is in memory: a fresh Image of it is complete at once with a size. */
const completeNow = (url) => {
  const img = new Image();
  img.src = url;
  return img.complete && img.naturalWidth > 0;
};

const frames = [];
let sampling = true;
const sample = () => {
  if (!sampling) return;
  const box = document.querySelector('.subtitle-box');
  const por = document.querySelector('.sub-portrait');
  if (box && !box.hidden && por) {
    const shown = !por.hidden;
    const url = shown ? urlOf(por) : null;
    const absUrl = url ? new URL(url, location.href).href : null;
    const cached = url ? (cacheState(url) ?? cacheState(absUrl)) : null;
    frames.push({ w: performance.now(), speaker: box.dataset.speaker, state: box.dataset.portrait, shown, url, cached, complete: url ? completeNow(url) : null });
  }
  requestAnimationFrame(sample);
};

try {
  const m0 = D.mission('state');
  if (m0.id !== 'M02' || m0.status !== 'running') return fail(`M02 not running: ${m0.id} ${m0.status}`);
  // ---- A. The preload under the mission start.
  const pre = ui().portraits;
  note(`preload: ${JSON.stringify(pre.preload)}`);
  note(`cache: ${JSON.stringify(pre.cache)}`);
  if (!pre.preload || pre.preload.mission !== 'M02') return fail('no M02 portrait preload recorded');
  if (!pre.preload.ids.includes('portrait_human_night_cook')) return fail(`the preload list misses the night cook: ${JSON.stringify(pre.preload.ids)}`);
  const notReady = Object.entries(pre.cache).filter(([, st]) => st !== 'ready');
  if (notReady.length) return fail(`portraits not decoded at the mission start: ${JSON.stringify(notReady)}`);
  if (pre.preload.ready !== pre.preload.ids.length) return fail(`preload decoded ${pre.preload.ready} of ${pre.preload.ids.length}`);

  // ---- B. The first bark of the session.
  await S.until('the cook', () => {
    const g = D.region('aiState', { id: 'cook' });
    return Array.isArray(g) && g.length > 0;
  }, 10);
  requestAnimationFrame(sample);
  const e0 = D.events().length;
  D.ui('retryHold', { phase: 'hold' });
  if (!D.region('aiAlert', { id: 'cook' })) return fail('no cook to stage the sighting');
  await S.until('the first night cook line', () => frames.some((f) => f.speaker === 'night_cook'), 5);
  const darkA = await clearStill('portrait_first_bark');
  if (darkA) return fail(darkA);
  const bark = frames.find((f) => f.speaker === 'night_cook');
  const barkEv = D.events().slice(e0).find((e) => e.type === 'dialogue:line' || e.type === 'dialogue:start');
  note(`first bark frame: ${JSON.stringify(bark)}; event ${JSON.stringify(barkEv?.data ?? null)}`);
  if (!bark.shown) return fail(`the first bark shows no portrait though it was preloaded (${bark.state})`);
  if (bark.cached !== 'ready' || bark.complete !== true) return fail(`the first bark's portrait is not decoded: ${JSON.stringify(bark)}`);
  const box = document.querySelector('.sub-portrait').getBoundingClientRect();
  note(`portrait box ${Math.round(box.width)}x${Math.round(box.height)} at ${Math.round(box.left)},${Math.round(box.top)}`);

  // ---- C. A speaker the mission did not preload.
  const tetsuUrl = Object.keys(ui().portraits.cache).find((u) => /portrait_tetsu/.test(u));
  if (tetsuUrl) return fail(`Tetsu was preloaded for M02 (${tetsuUrl}): this check needs a speaker that was not`);
  D.mission('skipDialogue');
  const n0 = frames.length;
  D.ui('say', { id: 'CH1_den_tetsu_pup' });
  await S.until('the Tetsu line', () => frames.slice(n0).some((f) => f.speaker === 'tetsu'), 5);
  const firstT = frames.slice(n0).find((f) => f.speaker === 'tetsu');
  note(`first Tetsu frame: ${JSON.stringify(firstT)}`);
  await S.until('the Tetsu portrait to appear while the line is up', () => frames.slice(n0).some((f) => f.speaker === 'tetsu' && f.shown), 5);
  const shownT = frames.slice(n0).find((f) => f.speaker === 'tetsu' && f.shown);
  note(`Tetsu portrait shown: ${JSON.stringify(shownT)} after ${frames.slice(n0).filter((f) => f.speaker === 'tetsu' && !f.shown).length} frames without the box`);
  const darkC = await clearStill('portrait_late_ready');
  if (darkC) return fail(darkC);
  note(`caught flow at the stills: ${JSON.stringify({ phase: ui().retry?.phase, holdAt: ui().retry?.holdAt })}`);

  // Every frame of the run: a shown portrait box is always a decoded image.
  sampling = false;
  const bad = frames.filter((f) => f.shown && (f.cached !== 'ready' || f.complete !== true));
  const pendingShown = frames.filter((f) => f.state === 'pending' && f.shown);
  note(`${frames.length} frames with a line up; speakers ${JSON.stringify([...new Set(frames.map((f) => f.speaker))])}; bad ${bad.length}`);
  if (bad.length) return fail(`a portrait box showed before its image was decoded on ${bad.length} frames: ${JSON.stringify(bad[0])}`);
  if (pendingShown.length) return fail(`a pending portrait showed its box on ${pendingShown.length} frames`);
  return { ok: true, log, firstBark: bark, firstTetsu: firstT, tetsuShown: shownT, frames: frames.length, preload: pre.preload };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  sampling = false;
  D.ui('retryHold', { phase: null });
}
