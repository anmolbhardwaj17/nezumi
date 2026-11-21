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
// (was about 60): CH1_intro about 19.5 s, M01_intro about 9.6 s.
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
  marks.cardGone = since(await wait('the card gone', () => !ui().chapterCard.visible, 30));
  marks.m01IntroPlaying = since(await wait('M01_intro', () => cut().playing && cut().id === 'M01_intro', 60));
  const m01Total = cut().total;
  marks.m01IntroSeen = since(await wait('M01_intro seen', () => !ui().loading.visible && cut().playing && cut().view.fade < 0.999, 60));
  marks.m01IntroEnd = since(await wait('M01_intro end', () => !(cut().playing && cut().id === 'M01_intro'), 60));
  const tc = await wait('M01 control', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible && !ui().chapterCard.visible && !cut().playing && !cut().inputMuted, 60);
  marks.control = since(tc);
  const ends = D.events().filter((e) => e.type === 'cutscene:end').map((e) => e.data);
  const skipped = ends.filter((e) => e.skipped).map((e) => e.id);
  const summary = { wallToControl: marks.control, ch1Planned: +ch1Scene.toFixed(2), ch1TotalWithCard: ch1Total, m01IntroPlanned: m01Total, marks, shots: ch1Tl.map((s) => `${s.id} ${(s.end - s.start).toFixed(2)}`) };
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
