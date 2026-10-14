// P2-111: New Game on a fresh save shows the Chapter 1 card before M01 control starts (P2-121: after the intro, skipped here); confirm skips it within 0.2 s; a
// second start of M01 (Quit to title, Continue) does not show it again. Input only (keyboard) for the flow. The Japanese
// title's glyphs must be loaded from the bundled Noto Sans JP (document.fonts.check) when the card is drawn.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const uiIdle = S.uiIdle || (async () => {
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  await S.until('the UI animations to finish', () => busy().length === 0, 1, { paused: true, wallMs: 8000 });
  await S.frames(1);
});
try {
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  if (ui().save.cardsSeen.length) return fail(`not a fresh save: ${JSON.stringify(ui().save)}`);
  await uiIdle();
  if (ui().title.focus !== 'new') return fail(`title focus ${ui().title.focus}`);
  const ev0 = D.events().length;
  await S.key('Enter');
  // P2-121: New Game opens on the Chapter 1 intro; holding confirm a second skips it to the card (ch1_intro checks it played).
  await S.until('the intro', () => ui().cutscene.playing && ui().cutscene.id === 'CH1_intro' && ui().cutscene.view.fade < 0.05, 30, { paused: true, wallMs: 60000 });
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  await S.until('the skip to the card', () => ui().chapterCard.visible, 5, { paused: true, wallMs: 8000 });
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  await S.until('the chapter card to hold', () => ui().chapterCard.phase === 'hold', 3, { paused: true, wallMs: 10000 });
  const c = ui().chapterCard;
  note(`card: ${c.kicker} / ${c.ja} / ${c.en}, art ${c.image} (${c.art}), screen ${ui().screen}, skip hint "${c.skipHint}"`);
  if (ui().screen !== 'chapterCard') return fail(`screen ${ui().screen}`);
  if (c.chapter !== 1 || c.kind !== 'start' || c.ja !== '溝生まれ' || c.en !== 'Gutter Born' || c.kicker !== 'Chapter 1') return fail(`card text ${JSON.stringify(c)}`);
  if (!document.fonts.check('700 64px "Noto Sans JP"', c.ja)) return fail('the Japanese title glyphs are not loaded (tofu risk)');
  const started = () => D.events().slice(ev0).find((e) => e.type === 'start' && e.data && e.data.id === 'M01');
  if (started() || ms().status === 'running') return fail('M01 started under the card');
  if (ui().title !== null) return fail('the title menu is still up under the card');
  // P2-184: the card's hold is stopped while the shot is taken (a shot under load took over 4 s, longer than the hold, and
  // the card had left before the skip press below). The skip is then pressed with the hold still running.
  D.ui('chapterCardHold', { on: true });
  try {
    await window.__shot('chapter_card_newgame_1280x720');
  } finally {
    D.ui('chapterCardHold', { on: false });
  }
  const before = ui().chapterCard;
  note(`after the shot: phase ${before.phase}, hold left ${before.holdLeftMs} ms`);
  if (before.phase !== 'hold') return fail(`the card left its hold before the skip press (phase ${before.phase}, shown ${before.shownAt}, left ${before.leftAt})`);
  // Skip with confirm: the card must be leaving within 0.2 s of the key press.
  const t0 = performance.now();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  await S.until('the card to leave', () => ui().chapterCard.leftAt !== null, 1, { paused: true, wallMs: 3000 });
  await S.frames(1);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  await S.until('the card to be gone', () => !ui().chapterCard.visible, 1, { paused: true, wallMs: 3000 });
  const d = ui().chapterCard;
  const leaveMs = Math.round(d.leftAt - t0);
  const goneMs = Math.round(d.goneAt - t0);
  note(`skip: leaving after ${leaveMs} ms, gone after ${goneMs} ms; history ${JSON.stringify(d.history)}`);
  if (leaveMs > 200) return fail(`the skip took ${leaveMs} ms to start (limit 200)`);
  if (goneMs > 400) return fail(`the card took ${goneMs} ms to go after the skip`);
  if (!d.history[0] || !d.history[0].skipped) return fail('the card was not marked skipped');
  await S.until('M01 control', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const st = started();
  note(`M01 start event at sim ${st && st.t}; card gone at ${goneMs} ms after the skip; save ${JSON.stringify(ui().save)}`);
  if (!ui().save.cardsSeen.includes('ch1_start')) return fail('the card was not saved as seen');
  // Second start of M01 on the same save: pause, Quit to title, Continue.
  await S.waitSim(0.5);
  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  await uiIdle();
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'quit') return fail(`pause focus ${ui().pause.focus}`);
  await S.key('Enter');
  await S.until('the title', () => ui().screen === 'title', 3, { paused: true, wallMs: 10000 });
  await uiIdle();
  if (ui().title.focus !== 'continue') return fail(`title focus ${ui().title.focus}`);
  const ev1 = D.events().length;
  await S.key('Enter');
  let cardAgain = false;
  await S.until('M01 again', () => {
    if (ui().chapterCard.visible) cardAgain = true;
    return D.events().slice(ev1).some((e) => e.type === 'start' && e.data && e.data.id === 'M01') && ms().status === 'running';
  }, 30, { paused: true, wallMs: 60000 });
  note(`second M01 start: card ${cardAgain ? 'shown' : 'not shown'}, history ${ui().chapterCard.history.length}`);
  if (cardAgain || ui().chapterCard.history.length !== 1) return fail('the Chapter 1 card showed again on the second start');
  return { ok: true, log, summary: { skipLeaveMs: leaveMs, skipGoneMs: goneMs } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
