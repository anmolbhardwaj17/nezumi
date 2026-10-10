// P2-016 at phone width (390 x 800, the scenario sets the viewport): the cooking panel fits with no horizontal overflow
// and no clipped text, during the chop step (cooking_phone) and on the final card (cooking_phone_final). Cheese Rind Ramen
// played by the cook bot (aim B). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ck = () => D.ui('cooking');
const untilFrames = async (what, fn, max = 60 * 60) => {
  for (let i = 0; i < max; i++) {
    const v = fn();
    if (v) return v;
    await S.frames(1);
  }
  throw new Error(`timeout waiting for ${what}`);
};
const inside = (r) => r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= innerHeight + 0.5;
const still = async (name) => {
  D.ui('cookingHold', { on: true });
  // The judgement pop is held where it is; every other finite animation (a piece dropping onto the plate, a card coming
  // in) jumps to its end, so the still shows the screen as it settles.
  const running = document.getAnimations().filter((a) => a.playState === 'running');
  const anims = running.filter((a) => a.effect && a.effect.target && a.effect.target.classList && a.effect.target.classList.contains('cook-pop'));
  for (const a of running) if (!anims.includes(a) && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity)) a.finish();
  for (const a of anims) a.pause();
  try {
    await S.frames(2);
    const p = document.querySelector('.cook-panel').getBoundingClientRect();
    note(`${name}: viewport ${innerWidth}x${innerHeight}, panel ${[p.left, p.top, p.right, p.bottom].map(Math.round)}, page scroll width ${document.documentElement.scrollWidth}`);
    if (!inside(p)) throw new Error(`${name}: the panel is off screen`);
    if (document.documentElement.scrollWidth > innerWidth) throw new Error(`${name}: horizontal overflow`);
    for (const sel of ['.cook-chip', '.cook-stage-slot', '.cook-stepline', '.cook-tip', '.cook-final-row', '.cook-done']) {
      for (const n of document.querySelectorAll(sel)) {
        if (n.offsetParent === null) continue;
        const r = n.getBoundingClientRect();
        if (r.left < p.left - 0.5 || r.right > p.right + 0.5) throw new Error(`${name}: ${sel} sticks out of the panel`);
        // The stage clips its moving pieces by design (markers slide in from off the right edge).
        if (sel !== '.cook-stage-slot' && n.scrollWidth > n.clientWidth + 1) throw new Error(`${name}: ${sel} "${n.textContent}" overflows`);
      }
    }
    await window.__shot(name);
  } finally {
    for (const a of anims) a.play();
    D.ui('cookingHold', { on: false });
  }
};
try {
  if (innerWidth !== 390) return fail(`viewport ${innerWidth}x${innerHeight}`);
  D.ui('cookingDemo', { close: true });
  const opened = D.ui('cookingDemo', { dish: 'cheese_rind_ramen', seed: 6 });
  if (!opened || !opened.open) return fail('cookingDemo did not open');
  const bot = D.cook({ grade: 'B' });
  await untilFrames('chop beat 2', (s = ck()) => s.open && s.index === 0 && s.phase === 'play' && s.step.markers[1].result && s.step.t - s.step.markers[1].t > 0.12);
  await still('cooking_phone');
  await untilFrames('the final card', (s = ck()) => s.open && s.phase === 'done' && s.phaseT > 0.45);
  await still('cooking_phone_final');
  const r = await bot;
  note(`bot: ${r.ok ? `${r.grade} ${r.score.toFixed(3)}` : r.reason}`);
  if (!r.ok) return fail(`the bot failed: ${r.reason}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
