// P7-354: the mission intro scenes (src/data/cutscenes/<Mxx>_intro.json) on a mission's first story start. Page-side script
// (async function body), on a page with intros=1 (automated pages play none by default). Real (trusted) keys for the skip.
//   A  New Game on a fresh save: CH1_intro, skipped by holding Enter (real key), the Chapter 1 card, then M01_intro plays to
//      its end (7 to 30 s; P7-395: about 9 s), a still per shot (mission_intro_m01_<s>: letterbox, a subtitle in a shot with lines, the camera
//      clear and not fallen back, no HUD), the save marks intro_M01 seen when it starts, then M01 control at spawn_nest.
//   B  No replay: a retry (the results' Retry path, `restart`) and a Continue from the title start M01 with no intro.
//   C  M02 from the den hub (M01 done): the story start plays M02_intro (stills s1, s2), a real Enter hold skips it at s2,
//      M02 control at a_pipe_foot, intro_M02 saved.
//   D  The same story start again: M02 with no intro.
// P7-359: A asserts each M01_intro line's voice clip started (the audio log's voice:start), C the two voices of M02_intro s1.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const cut = () => ui().cutscene;
const seen = () => D.mission('save').eventsSeen || [];
const sub = () => {
  const b = document.querySelector('.subtitle-box');
  return b && !b.hidden ? b.textContent : null;
};
const uiIdle = S.uiIdle || (async () => {
  await S.frames(10);
});
const startsSince = (w) => D.events().filter((e) => e.type === 'cutscene:start' && Number(e.w) > w).map((e) => e.data.id);
const endsSince = (w) => D.events().filter((e) => e.type === 'cutscene:end' && Number(e.w) > w).map((e) => e.data);
const wallMark = () => D.events().reduce((m, e) => Math.max(m, Number(e.w) || 0), 0);
// P7-359: the voice clips the intros played (the audio log's voice:start and voice:drop, drained often: it is a ring).
const voiceLog = [];
const drainVoices = () => {
  const r = D.audio('log');
  for (const e of (r && r.events) || []) if (e.type === 'voice:start' || e.type === 'voice:drop') voiceLog.push({ type: e.type, id: e.id, line: e.line ?? null });
};
const voicesOf = (prefix, type = 'voice:start') => voiceLog.filter((e) => e.type === type && String(e.id).startsWith(prefix)).map((e) => e.id);
const holdEnter = async (sec, done) => {
  await window.__realInput('keyDown', 'Enter');
  const t0 = performance.now();
  try {
    await S.until('the hold', () => performance.now() - t0 >= sec * 1000 || done(), 10, { paused: true, wallMs: (sec + 5) * 1000 });
  } finally {
    await window.__realInput('keyUp', 'Enter');
  }
  return performance.now() - t0;
};
const toTitle = async () => {
  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  await uiIdle();
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'quit') throw new Error(`pause focus ${ui().pause.focus}`);
  await S.key('Enter');
  await S.until('the title', () => ui().screen === 'title', 3, { paused: true, wallMs: 10000 });
  await uiIdle();
};
/** Waits for each shot of the playing intro and checks and shoots it (`upTo`: stop after that shot). */
const shootShots = async (id, prefix, upTo) => {
  const tl = cut().timeline;
  for (const t of tl) {
    await S.until(`shot ${t.id}`, () => !cut().playing || (cut().shot === t.id && !cut().waiting && cut().view.fade < 0.05), 60, { wallMs: 120000 });
    if (!cut().playing) throw new Error(`${id} ended before ${t.id}`);
    const hasLines = t.lines.length > 0;
    if (hasLines) await S.until(`a line in ${t.id}`, () => sub() !== null || cut().shot !== t.id, 10);
    await S.waitSim(Math.min(1.4, Math.max(0.3, (t.end - t.start) * 0.3)));
    const c = cut();
    const info = D.region('cameraInfo');
    const rec = c.shots[c.shots.length - 1];
    note(`${t.id}: ${(t.end - t.start).toFixed(1)} s, fallback ${rec.fallback}, clear ${info.clear}, bars ${c.view.bars}, line "${(sub() || '').slice(0, 50)}"`);
    if (c.shot !== t.id) throw new Error(`${t.id} was over before its still (on ${c.shot})`);
    if (c.view.bars < 0.99) throw new Error(`${t.id}: no letterbox`);
    if (hasLines && sub() === null) throw new Error(`${t.id}: no subtitle`);
    if (!info.clear) throw new Error(`${t.id}: the camera is not clear (inside ${info.inside}, line ${info.lineBlocked})`);
    if (rec.fallback !== 'none') throw new Error(`${t.id}: the shot fell back to ${rec.fallback}`);
    if (ui().hud.active) throw new Error(`${t.id}: the HUD is up`);
    await S.shot(`${prefix}_${t.id.replace(`${id}_`, '')}`);
    drainVoices();
    if (t.id === upTo) return;
  }
};

try {
  // ---- A. New Game: CH1_intro (skipped), its card, then M01_intro plays to its end, then M01.
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  await uiIdle();
  if (ui().title.focus !== 'new') return fail(`title focus ${ui().title.focus}`);
  let w0 = wallMark();
  await S.key('Enter');
  await S.until('CH1_intro', () => cut().playing && cut().id === 'CH1_intro' && cut().view.fade < 0.05, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(1.0);
  const heldA = await holdEnter(1.4, () => !cut().playing || ui().chapterCard.visible);
  note(`A: held Enter ${Math.round(heldA)} ms on CH1_intro`);
  await S.until('the Chapter 1 card', () => ui().chapterCard.visible, 6, { paused: true, wallMs: 10000 });
  drainVoices();
  await S.until('M01_intro', () => cut().playing && cut().id === 'M01_intro', 30, { paused: true, wallMs: 60000 });
  if (ms().status === 'running') return fail('A: M01 runs under its intro');
  if (!seen().includes('intro_M01')) return fail(`A: intro_M01 is not saved as seen when it starts (${JSON.stringify(seen())})`);
  const totalA = cut().total;
  note(`A: M01_intro ${totalA} s, shots ${cut().timeline.map((s) => `${s.id} ${s.start}-${s.end}`).join(', ')}`);
  // P7-395: about 9 s now (two shots).
  if (totalA < 7 || totalA > 30) return fail(`A: M01_intro is ${totalA} s (wants 7 to 30)`);
  await shootShots('M01_intro', 'mission_intro_m01');
  await S.until('M01 control', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible && !cut().playing, 40, { paused: true, wallMs: 60000 });
  await S.frames(3);
  // P7-359: every line of M01_intro was heard: its voice clip started (none dropped).
  drainVoices();
  const linesA = ['vo_M01_intro_010', 'vo_M01_intro_031']; // P7-395: Ginko's vo_M01_intro_040 is cut; P7-398: 031 is 030 without "So did I."
  const heardA = voicesOf('vo_M01_intro_');
  note(`A: voices started ${JSON.stringify(heardA)}, dropped ${JSON.stringify(voicesOf('vo_M01_intro_', 'voice:drop'))}`);
  for (const id of linesA) if (!heardA.includes(id)) return fail(`A: the voice clip ${id} did not play`);
  const endA = endsSince(w0).filter((e) => e.id === 'M01_intro');
  const p = D.state().player.pos;
  const nest = D.region('anchorPos', { name: 'spawn_nest' });
  note(`A: ends ${JSON.stringify(endsSince(w0))}, M01 at ${p.map((n) => n.toFixed(2))}`);
  if (endA.length !== 1 || endA[0].skipped) return fail('A: M01_intro did not play to its end');
  if (Math.hypot(p[0] - nest[0], p[2] - nest[2]) > 0.15) return fail('A: M01 did not start at spawn_nest');
  await S.shot('mission_intro_m01_play');

  // ---- B. A retry and a Continue never replay it.
  w0 = wallMark();
  await D.mission('restart');
  await S.until('M01 after the retry', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(1.0);
  if (startsSince(w0).includes('M01_intro')) return fail('B: the retry played the intro');
  await toTitle();
  if (ui().title.focus !== 'continue') return fail(`B: title focus ${ui().title.focus}`);
  w0 = wallMark();
  await S.key('Enter');
  await S.until('M01 on Continue', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(1.0);
  note(`B: cutscenes on retry and Continue ${JSON.stringify(startsSince(w0))}`);
  if (startsSince(w0).includes('M01_intro')) return fail('B: Continue played the intro');

  // ---- C. M02 from the den hub: its intro, skipped by holding Enter in s2.
  D.mission('abandon');
  D.mission('resetSave');
  D.ui('den', { save: { completed: ['M01'], eventsSeen: ['den_miso_runner', 'intro_M01'], cardsSeen: ['ch1_start'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  w0 = wallMark();
  await D.startMission('M02', { story: true });
  await S.until('M02_intro', () => cut().playing && cut().id === 'M02_intro', 30, { paused: true, wallMs: 60000 });
  if (!seen().includes('intro_M02')) return fail('C: intro_M02 is not saved as seen');
  await shootShots('M02_intro', 'mission_intro_m02', 'M02_intro_s2');
  // P7-359: the voices of the lines up to s2 played (Tetsu's and Haru's in s1, Miso's in s2).
  const heardC = voicesOf('vo_M02_intro_');
  note(`C: voices started ${JSON.stringify(heardC)}`);
  for (const id of ['vo_M02_intro_010', 'vo_M02_intro_020']) if (!heardC.includes(id)) return fail(`C: the voice clip ${id} did not play`);
  const heldC = await holdEnter(1.4, () => !cut().playing);
  await S.until('M02 after the skip', () => ms().status === 'running' && ms().id === 'M02' && !ui().loading.visible && !cut().playing, 40, { paused: true, wallMs: 60000 });
  await S.frames(3);
  const endC = endsSince(w0).filter((e) => e.id === 'M02_intro');
  const p2 = D.state().player.pos;
  const foot = D.region('anchorPos', { name: 'a_pipe_foot' });
  note(`C: held ${Math.round(heldC)} ms; ends ${JSON.stringify(endC)}; M02 at ${p2.map((n) => n.toFixed(2))} (a_pipe_foot ${foot.map((n) => n.toFixed(2))}), fade ${JSON.stringify(ui().loading)}`);
  if (heldC < 900) return fail(`C: skipped after ${Math.round(heldC)} ms`);
  if (endC.length !== 1 || !endC[0].skipped) return fail('C: the Enter hold did not skip M02_intro');
  if (Math.hypot(p2[0] - foot[0], p2[2] - foot[2]) > 0.3) return fail('C: M02 did not start at a_pipe_foot');
  await S.waitSim(1.0);
  await S.shot('mission_intro_m02_play');

  // ---- D. The story start of M02 again: no intro.
  D.mission('abandon');
  w0 = wallMark();
  await D.startMission('M02', { story: true });
  await S.until('M02 again', () => ms().status === 'running' && ms().id === 'M02' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(1.0);
  note(`D: cutscenes ${JSON.stringify(startsSince(w0))}`);
  if (startsSince(w0).includes('M02_intro')) return fail('D: the second story start played the intro');
  D.mission('abandon');
  return { ok: true, log, summary: { m01IntroSec: totalA } };
} catch (e) {
  await window.__realInput('keyUp', 'Enter').catch(() => {});
  return fail(String(e && e.message ? e.message : e));
}
