// P7-362: how long a new player waits from pressing New Game to moving Haru (Anmol: the opening felt long). Page-side script
// (async function body), on the title of a fresh save with intros=1 (so M01_intro plays as for a player). Not lockstep: the
// whole opening plays in real time with no skip, and every step is timed on the wall clock:
//   New Game (Enter) > the loading screen > CH1_intro to its end > the Chapter 1 card > M01_intro to its end > M01 control
//   (the first frame with the mission running, no loading screen, no card, no cutscene and gameplay input not muted).
// The first load (New Game's loading screen: the shotengai built cold, 3.8 s alone on an M2 Pro, 7 to 8 s beside other verify
// pages) depends on the machine, so the rule is on what follows it: from the opening's first seen frame to M01 control at
// most PLAY_LIMIT_S (the two cutscenes, the card and the warm den loads between them), and the whole wait from the Enter at
// most LIMIT_S (a gross check that holds under a parallel run). Also fails when CH1_intro's planned length (the cutscene
// clock, the card left out) is not 17 to 21 s, M01_intro's is over 10 s, or a cutscene was skipped. Every phase's wall
// seconds are in the log and summary. P7-395 (Anmol and players: still too long): the target is about 35 s from the Enter
// (was about 60): CH1_intro about 19.5 s, M01_intro about 9.6 s. P7-397: the scenario page has `titlewarm=1`: the title builds
// the shotengai first (a player looks at the title a few seconds; the wait for it is logged as titleWait, before the Enter),
// and the Chapter 1 card hands over to M01_intro in the den CH1_intro ends in (no loading screen, no reload). Before P7-397:
// New Game to control 38.8 to 39.1 s alone (first load 4.0 to 4.3 s, card to M01_intro seen 1.5 s). Also FAILS when the card
// left onto anything but black or M01's loading screen (a frame of the den under a fading card), and logs the card's frames
// (the card stays up, a still picture, while M01_intro's start runs under it: `heldForLeave`). P7-399: that start was one
// 0.9 s frame of the card (M01_intro's cast meshed in one task); its cast is now made ahead under New Game's loading screen
// and its start spread over frames. Stills: opening_time_card_fade (the card's fade start), opening_time_m01_first (the
// first frame after the card), opening_time_m01_lift (M01_intro half lifted); frames under a still are not judged. FAILS
// when a card frame (not under a still) is over 300 ms (gross); the p99 is logged (under 50 ms on a quiet machine), with
// the game's frame trace and the long animation frames over the card.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra) => ({ ok: false, reason, log, summary: extra || null });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const cut = () => ui().cutscene;
// P7-395: 32.8 s planned (19.5 + the 3.6 s card + 9.6) and the warm den load (1.5 s): 34.8 alone, 36.0 beside 5 pages; New
// Game to control 38.9 alone, 47.7 beside 5 pages (the cold first load took 11.7 s there). P7-362 was 61 and 75.
const LIMIT_S = 52;
// P7-397: 34.1 to 34.4 alone (the card's gap is gone, but M01_intro's start, 0.9 s, now holds the card); kept at P7-395's 38
// as a gross bound (a 4 page run beside another verify measured 38.8 with every cost stretched).
const PLAY_LIMIT_S = 38;
const wait = async (label, fn, sec) => {
  const t0 = performance.now();
  while (!fn()) {
    if (performance.now() - t0 > sec * 1000) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => requestAnimationFrame(r));
  }
  return performance.now();
};
try {
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  if (S.uiIdle) await S.uiIdle();
  if (ui().title.focus !== 'new') return fail(`title focus ${ui().title.focus}`);
  // P7-397: the title's warm of the opening's first place (a player on the title for a few seconds).
  const tw0 = performance.now();
  const warmBusy = () => ['waiting', 'warming'].includes(ui().openingWarm.state);
  while (warmBusy() && performance.now() - tw0 < 20000) await new Promise((r) => setTimeout(r, 100));
  const titleWait = +((performance.now() - tw0) / 1000).toFixed(2);
  note(`title warm: ${JSON.stringify(ui().openingWarm)} after ${titleWait} s on the title`);
  const t0 = performance.now();
  await S.key('Enter');
  const marks = {};
  const since = (w) => +((w - t0) / 1000).toFixed(2);
  marks.introPlaying = since(await wait('CH1_intro', () => cut().playing && cut().id === 'CH1_intro', 90));
  const ch1Total = cut().total;
  const ch1Tl = cut().timeline;
  const ch1Scene = ch1Tl.filter((s) => !s.card).reduce((n, s) => Math.max(n, s.end), 0);
  marks.introSeen = since(await wait('CH1_intro seen', () => !ui().loading.visible && cut().playing && cut().view.fade < 0.999, 60));
  marks.card = since(await wait('the Chapter 1 card', () => ui().chapterCard.visible, 120));
  note(`cast made ahead: ${JSON.stringify((cut().cast || {}).ahead || null)}`);
  // P7-399: the game's frame trace over the card (CPU parts, programs, uploads, handler ms by event type) and the long
  // animation frames' script attribution, so a long card frame names what ran in it.
  D.region('frameTrace', { on: true });
  const loafs = [];
  let loo = null;
  try {
    loo = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) loafs.push({ t: e.startTime, ms: e.duration, blocking: e.blockingDuration, scripts: (e.scripts || []).filter((x) => x.duration > 20).map((x) => `${x.invokerType}:${x.invoker} ${Math.round(x.duration)} ms ${x.sourceFunctionName || ''}@${(x.sourceURL || '').split('/').pop()}:${x.sourceCharPosition}`) });
    });
    loo.observe({ type: 'long-animation-frame', buffered: false });
  } catch { loo = null; }
  // P7-397: the card's frames (wall ms between drawn frames) and, while it fades off, what is under it: the black overlay
  // or the loading screen (light DOM reads only, so the probe does not stall the frames it times).
  const cardEl = document.getElementById('chapter-card');
  const fadeEl = document.getElementById('fade-overlay');
  const loadEl = document.querySelector('.loading-screen, #loading-screen');
  const all = []; // every card frame: { ms, end } (wall clock)
  const fading = []; // frames that start and end mid fade (the card's own animation)
  const under = [];
  const stills = []; // P7-399: the stills' wall intervals (a frame over one is the harness's, logged, not judged)
  let prevOp = 0;
  let last = performance.now();
  let full = false; // the card has been fully up (its fade in is not its leave)
  let fadeShot = false;
  while (cardEl && !cardEl.hidden) {
    if (performance.now() - last > 30000) throw new Error('timed out waiting for the card gone');
    await new Promise((r) => requestAnimationFrame(r));
    const now = performance.now();
    all.push({ ms: now - last, end: now });
    last = now;
    const op = cardEl.hidden ? 0 : Number(getComputedStyle(cardEl).opacity);
    if (prevOp > 0.02 && prevOp < 0.98 && op > 0.02 && op < 0.98) fading.push(all[all.length - 1]);
    prevOp = op;
    if (op >= 0.98) full = true;
    if (full && !cardEl.hidden && op < 0.98 && !fadeShot) {
      // P7-399: a still at the card's fade start (what is under it shows through: black, never the den).
      fadeShot = true;
      const a = performance.now();
      await window.__shot('opening_time_card_fade');
      stills.push([a, performance.now()]);
    }
    if (full && !cardEl.hidden && op < 0.98) {
      // the black overlay, or the cutscene's own black (M01_intro's first frame, its clock held while the card covers it)
      const cutFade = document.querySelector('.cut-fade');
      const cutBlack = cutFade && !cutFade.closest('[hidden]') ? Number(getComputedStyle(cutFade).opacity) : 0;
      const black = Math.max(fadeEl ? Number(getComputedStyle(fadeEl).opacity) : 0, cutBlack);
      const screen = loadEl ? !loadEl.hidden && Number(getComputedStyle(loadEl).opacity) > 0.98 : false;
      under.push({ op: +op.toFixed(2), black: +black.toFixed(2), screen });
    }
  }
  marks.cardGone = since(performance.now());
  // P7-399: a still on the first frame after the card (M01_intro's black and letterbox, its clock held until now).
  {
    const a = performance.now();
    await window.__shot('opening_time_m01_first');
    stills.push([a, performance.now()]);
    note(`first frame after the card: cutscene ${cut().id} shot ${cut().shot}, fade ${cut().view.fade.toFixed(2)}; its start's warm: ${(D.region('cutAhead') || {}).lastWarmFrame}`);
  }
  const underStill = (f) => stills.some(([a, b]) => f.end - f.ms < b && f.end > a);
  const frames = all.filter((f) => !underStill(f)).map((f) => f.ms);
  const harnessFrames = all.filter(underStill).map((f) => Math.round(f.ms));
  const trace = D.region('frameTrace', { on: false }) || [];
  try { loo && loo.disconnect(); } catch { /* none */ }
  const tCard = (all[0] ? all[0].end - all[0].ms : performance.now());
  const longTrace = trace.filter((e) => e.ms > 30 || (e.ev && Object.values(e.ev).some((v) => v > 30))).map((e) => `at ${Math.round(e.w - tCard)} cpu ${Math.round(e.ms)} prog ${e.prog} tex ${e.tex} geo ${e.geo} parts ${JSON.stringify(Object.fromEntries(Object.entries(e.parts || {}).filter(([, v]) => v > 5).map(([k, v]) => [k, Math.round(v)])))} ev ${JSON.stringify(e.ev || {})}`);
  note(`card trace (frames over 30 ms or with a handler over 30 ms): ${longTrace.join(' | ') || 'none'}`);
  note(`card long animation frames: ${loafs.filter((l) => l.ms > 50).map((l) => `at ${Math.round(l.t - tCard)} ${Math.round(l.ms)} ms [${l.scripts.join('; ')}]`).join(' | ') || 'none'}`);
  const sorted = [...frames].sort((a, b) => b - a);
  const cardFrames = {
    n: frames.length,
    worstMs: Math.round(sorted[0] ?? 0),
    over50: frames.filter((f) => f > 50).length,
    p95Ms: Math.round(sorted[Math.floor(frames.length * 0.05)] ?? 0),
    p99Ms: Math.round(sorted[Math.floor(frames.length * 0.01)] ?? 0),
    fadeFrames: fading.length,
    fadeWorstMs: Math.round(Math.max(0, ...fading.filter((f) => !underStill(f)).map((f) => f.ms))),
    // where the long ones fell (ms from the card's first frame, and the frame's index of all)
    long: all.map((f, i) => ({ f: f.ms, i, at: f.end - f.ms - tCard, h: underStill(f) })).filter((x) => x.f > 50 && !x.h).map((x) => `${Math.round(x.f)} ms at ${Math.round(x.at)} (frame ${x.i} of ${all.length})`),
    // the frames over a still (the harness's screenshot, not judged)
    harness: harnessFrames,
  };
  note(`card held for M01_intro's start ${ui().chapterCard.heldForLeave} ms; card frames: ${JSON.stringify(cardFrames)}; under the fading card: ${under.length} frames, ${under.filter((u) => u.black >= 0.99).length} on black, ${under.filter((u) => u.screen).length} on the loading screen`);
  // P7-397: the card's fades never stall (the start of M01_intro runs while it is held still, before its fade off).
  if (cardFrames.fadeWorstMs > 250) return fail(`a frame of the card's fade took ${cardFrames.fadeWorstMs} ms`, { cardFrames });
  // P7-399: nor its hold (M01_intro's start under it was one 0.9 s frame; made ahead and spread, 30 to 40 ms alone). A gross
  // bound that holds under load; the p99 (under 50 ms on a quiet machine) is in the log.
  if (cardFrames.worstMs > 300) return fail(`a frame of the Chapter 1 card took ${cardFrames.worstMs} ms (${cardFrames.long.join(', ')})`, { cardFrames });
  const bare = under.filter((u) => u.black < 0.99 && !u.screen);
  if (bare.length) return fail(`the card faded off onto the game ${bare.length} frames (${JSON.stringify(bare.slice(0, 3))})`);
  marks.m01IntroPlaying = since(await wait('M01_intro', () => cut().playing && cut().id === 'M01_intro', 60));
  const m01Total = cut().total;
  marks.m01IntroSeen = since(await wait('M01_intro seen', () => !ui().loading.visible && cut().playing && cut().view.fade < 0.999, 60));
  // P7-399: a still as M01_intro's black is half lifted: its own first shot (Tetsu and Ginko at the hatch) shows through.
  await wait('M01_intro half lifted', () => !(cut().playing && cut().id === 'M01_intro') || cut().view.fade <= 0.5, 20);
  if (cut().playing && cut().id === 'M01_intro') {
    await window.__shot('opening_time_m01_lift');
    note(`M01_intro lift still: shot ${cut().shot}, fade ${cut().view.fade.toFixed(2)}`);
  }
  marks.m01IntroEnd = since(await wait('M01_intro end', () => !(cut().playing && cut().id === 'M01_intro'), 60));
  const tc = await wait('M01 control', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible && !ui().chapterCard.visible && !cut().playing && !cut().inputMuted, 60);
  marks.control = since(tc);
  const ends = D.events().filter((e) => e.type === 'cutscene:end').map((e) => e.data);
  const skipped = ends.filter((e) => e.skipped).map((e) => e.id);
  const firstLoad = (ui().loadingLog || []).find((r) => r.region === 'shotengai') || null;
  const summary = { titleWait, warm: ui().openingWarm, firstLoadMs: firstLoad ? firstLoad.loadMs : null, cardFrames, wallToControl: marks.control, ch1Planned: +ch1Scene.toFixed(2), ch1TotalWithCard: ch1Total, m01IntroPlanned: m01Total, marks, shots: ch1Tl.map((s) => `${s.id} ${(s.end - s.start).toFixed(2)}`) };
  note(`New Game to M01 control ${marks.control} s (limit ${LIMIT_S}; from the first seen frame ${(marks.control - marks.introSeen).toFixed(2)} s, limit ${PLAY_LIMIT_S}); CH1_intro ${ch1Scene.toFixed(2)} s planned (${ch1Total} with the card), M01_intro ${m01Total} s planned`);
  note(`wall marks (s from the Enter): ${JSON.stringify(marks)}`);
  note(`phases: load ${marks.introSeen} s, CH1_intro ${(marks.card - marks.introSeen).toFixed(1)} s, card ${(marks.cardGone - marks.card).toFixed(1)} s, to M01_intro seen ${(marks.m01IntroSeen - marks.cardGone).toFixed(1)} s, M01_intro ${(marks.m01IntroEnd - marks.m01IntroSeen).toFixed(1)} s, to control ${(marks.control - marks.m01IntroEnd).toFixed(1)} s`);
  note(`CH1_intro shots: ${summary.shots.join(', ')}`);
  if (skipped.length) return fail(`a cutscene was skipped: ${skipped.join(', ')}`, summary);
  if (ch1Scene < 17 || ch1Scene > 21) return fail(`CH1_intro is ${ch1Scene.toFixed(2)} s planned (wants 17 to 21)`, summary);
  if (m01Total > 10) return fail(`M01_intro is ${m01Total} s planned (wants about 9.6)`, summary);
  const play = +(marks.control - marks.introSeen).toFixed(2);
  summary.playToControl = play;
  if (play > PLAY_LIMIT_S) return fail(`the opening's first frame to M01 control took ${play} s (limit ${PLAY_LIMIT_S})`, summary);
  if (marks.control > LIMIT_S) return fail(`New Game to M01 control took ${marks.control} s (limit ${LIMIT_S})`, summary);
  // The first control frame is still under the intro's black lifting: the still waits for the fade to clear.
  const tw = performance.now();
  while (performance.now() - tw < 1500) await new Promise((r) => requestAnimationFrame(r));
  await window.__shot('opening_time_control');
  return { ok: true, log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
