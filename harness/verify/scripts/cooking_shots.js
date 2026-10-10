// P2-016 shots of the cooking minigame at 1280 x 720 over the den at night: all five step types from one Oath Feast run
// played by the cook bot (debug.cook, aim A), each held on a lively moment (debug ui('cookingHold') stops the cooking
// clock, and the page's CSS animations are paused for the still): cooking_chop (a Perfect pop and the slice pile),
// cooking_stir, cooking_heat (in the sweet band), cooking_season (a shake just landed), cooking_plate (a piece placed),
// cooking_result (a step's result card) and cooking_final (the grade card). Page-side: the body of an async function.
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
  const s = ck();
  throw new Error(`timeout waiting for ${what} (${JSON.stringify({ open: s.open, phase: s.phase, index: s.index, t: s.step && s.step.t })})`);
};
/** Holds the cooking and the CSS animations, checks the panel fits, takes the shot, lets both run on. */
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
    if (p.left < 0 || p.top < 0 || p.right > innerWidth + 0.5 || p.bottom > innerHeight + 0.5) throw new Error(`${name}: the panel is off screen ${[p.left, p.top, p.right, p.bottom].map(Math.round)}`);
    for (const n of document.querySelectorAll('.cook-panel *')) {
      if (n.closest('.cook-stage-slot')) continue; // the stage clips its moving pieces by design
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (n.scrollWidth > n.clientWidth + 1 && cs.overflow !== 'visible' && n.clientWidth > 0 && !n.classList.contains('plate-piece-name')) throw new Error(`${name}: "${n.className}" text is clipped`);
    }
    if (document.documentElement.scrollWidth > innerWidth) throw new Error(`${name}: horizontal page overflow`);
    note(`${name}: ${JSON.stringify(ck().view.pop ? { pop: ck().view.pop } : {})} step ${ck().index} ${ck().phase}`);
    await window.__shot(name);
  } finally {
    for (const a of anims) a.play();
    D.ui('cookingHold', { on: false });
  }
};
try {
  await D.loadRegion('den', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const opened = D.ui('cookingDemo', { dish: 'oath_feast', seed: 2 });
  if (!opened || !opened.open) return fail('cookingDemo did not open');
  if (opened.steps.join(',') !== 'chop,stir,heat,season,plate') return fail(`oath_feast steps ${opened.steps}`);
  const bot = D.cook({ grade: 'A' });
  const at = (i) => (s) => s.open && s.index === i && s.phase === 'play';
  // Chop: just after the third beat landed (the pop is up, slices on the board, the next pieces coming in).
  await untilFrames('chop beat 3', (s = ck()) => at(0)(s) && s.step.markers[2].result && s.step.t - s.step.markers[2].t > 0.12);
  await still('cooking_chop');
  await untilFrames('the chop result card', (s = ck()) => s.phase === 'result' && s.index === 0 && s.phaseT > 0.35);
  await still('cooking_result');
  await untilFrames('stir in the green', (s = ck()) => at(1)(s) && s.step.t > s.step.warmup + 1.6 && s.step.inside);
  await still('cooking_stir');
  await untilFrames('heat in the band', (s = ck()) => at(2)(s) && s.step.t > 3.2 && s.step.inBand);
  await still('cooking_heat');
  await untilFrames('a season shake', (s = ck()) => at(3)(s) && s.step.current >= 1 && s.step.t - s.step.settleUntil > -0.3);
  await still('cooking_season');
  await untilFrames('a piece on the plate', (s = ck()) => at(4)(s) && s.step.next >= 1 && s.step.cursor !== null);
  await still('cooking_plate');
  await untilFrames('the final card', (s = ck()) => s.open && s.phase === 'done' && s.phaseT > 0.45);
  await still('cooking_final');
  const r = await bot;
  note(`bot: ${r.ok ? `${r.grade} ${r.score.toFixed(3)}` : r.reason}`);
  if (!r.ok) return fail(`the bot failed: ${r.reason}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
