// P2B-016 audio_music_scenes: the music director picks the track per scene. Page-side script.
// title > den hub (Ginko's den between missions) > the cooking minigame (demo, in the den) > the M10 finale cutscene
// (CH1_end, its own track mus_sakazuki, a placeholder stem since P2B-113) > the Chapter 2 finale (CH2_end: the one-shot
// placeholder sting mus_ch2_finale_sting, P3-046) > a flashback (a cutscene in a past era den:
// mus_flashback) > a mission (LAB: the chapter 1 bed with its tension and chase layers) > quit to title (every
// mission track fades out and leaves the probe) > the mission again, its objectives completed > the results screen (the
// den theme and the complete stinger). Each scene reports its track in the probe (`audio('state').music`).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const mus = () => st().music;
const ui = () => D.ui('state');
const bed = () => mus().layers.find((l) => l.layer === 'bed' && !l.leaving);
const desc = () => {
  const m = mus();
  return `scene ${m.scene}, track ${m.track}, layers ${m.layers.map((l) => `${l.layer}:${l.id}${l.leaving ? ' (leaving)' : ''} ${l.mix} ${l.source}`).join(', ')}`;
};
const wall = (what, fn, sec) => S.until(what, fn, 600, { wallMs: sec * 1000, paused: true, ctx: desc });
const scene = async (name, want, track, sec = 10) => {
  await wall(`the ${name} scene playing ${track}`, () => mus().scene === want && mus().track === track && bed() && bed().mix > 0.99, sec);
  note(`${name}: ${desc()}`);
};

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10, { paused: true, wallMs: 15000 });
  // Title.
  await S.until('the title', () => ui().screen === 'title', 5, { paused: true, wallMs: 10000 });
  await scene('title', 'title', 'mus_title');
  if (bed().source !== 'placeholder') return fail(`the title plays from ${bed().source}`);

  // The den hub.
  await D.ui('den', { enter: true });
  await scene('den hub', 'den', 'mus_den_theme', 15);
  if (mus().layers.some((l) => !l.leaving && l.layer !== 'bed')) return fail(`the den has stealth layers: ${desc()}`);

  // The cooking minigame (demo, over the den).
  if (!D.ui('cookingDemo', { dish: 'cheese_rind_ramen', seed: 1 })) return fail('the cooking demo did not open');
  await scene('cooking', 'cooking', 'mus_cooking');
  D.ui('cookingDemo', { close: true });
  await scene('back in the den', 'den', 'mus_den_theme');

  // The M10 finale cutscene (CH1_end) with its own track: no file yet, so its placeholder stem (P2B-113) plays.
  if (!D.ui('cutscene', { id: 'CH1_end' })) return fail('no CH1_end cutscene');
  await scene('M10 finale cutscene (CH1_end)', 'cutscene', 'mus_sakazuki', 15);
  if (bed().source !== 'placeholder') return fail(`mus_sakazuki plays from ${bed().source} (want its placeholder stem)`);
  D.ui('cutscene', { skip: true });
  await wall('the cutscene to end', () => mus().scene !== 'cutscene', 15);

  // P3-046: the Chapter 2 finale (CH2_end, M20) cues mus_ch2_finale_sting: no file yet, so its placeholder stem plays, once
  // (a one-shot, not a loop) and in at once (no scene fade on a sting).
  if (!D.ui('cutscene', { id: 'CH2_end' })) return fail('no CH2_end cutscene');
  const c0 = performance.now();
  await scene('Chapter 2 finale cutscene (CH2_end)', 'cutscene', 'mus_ch2_finale_sting', 30);
  // Played here outside M20 nothing rendered it ahead (M20 prefetches it, MISSION_CUES): wait for its stem.
  await wall('the sting stem rendered and playing', () => bed() && bed().source !== 'pending' && bed().playing, 10);
  note(`CH2_end sting ready ${Math.round(performance.now() - c0)} ms after the cutscene started`);
  const sting = bed();
  note(`CH2_end sting layer: ${JSON.stringify(sting)}`);
  if (sting.source !== 'placeholder') return fail(`mus_ch2_finale_sting plays from ${sting.source} (want its placeholder stem)`);
  if (sting.loop !== false) return fail('mus_ch2_finale_sting loops (it is a one-shot sting)');
  if (!sting.playing) return fail('mus_ch2_finale_sting has no source playing');
  D.ui('cutscene', { skip: true });
  await wall('the finale cutscene to end', () => mus().scene !== 'cutscene', 20);

  // A flashback (P2B-113): a cutscene in a past era region plays mus_flashback, from its placeholder stem.
  await D.loadRegion('den', { time: 'night', weather: 'clear', era: 'past' });
  if (!D.ui('cutscene', { id: 'TEST_cut' })) return fail('no TEST_cut cutscene');
  await scene('flashback (TEST_cut in the den, era past)', 'flashback', 'mus_flashback', 15);
  if (bed().source !== 'placeholder') return fail(`mus_flashback plays from ${bed().source} (want its placeholder stem)`);
  D.ui('cutscene', { skip: true });
  await wall('the flashback cutscene to end', () => mus().scene !== 'flashback', 15);

  // A mission: the chapter 1 bed with its layers.
  await D.startMission('LAB');
  await S.until('LAB running', () => D.state().mission === 'LAB' && D.mission('state').status === 'running', 20, { wallMs: 30000 });
  await scene('mission', 'mission', 'mus_stealth_ch1', 15);
  const ids = mus().layers.filter((l) => !l.leaving).map((l) => `${l.layer}:${l.id}`).sort().join(' ');
  if (ids !== 'bed:mus_stealth_ch1 chase:mus_chase tension:mus_tension_layer') return fail(`mission layers ${ids}`);
  if (mus().chapter !== 1) return fail(`chapter ${mus().chapter}`);

  // Quit to title: the mission tracks fade out and leave the probe.
  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'quit') return fail(`pause focus ${ui().pause.focus}`);
  await S.key('Enter');
  await S.until('the title', () => ui().screen === 'title', 3, { paused: true, wallMs: 10000 });
  const MISSION_IDS = ['mus_stealth_ch1', 'mus_tension_layer', 'mus_chase'];
  const w0 = performance.now();
  await wall('the mission tracks gone', () => mus().layers.every((l) => !MISSION_IDS.includes(l.id)), 4);
  note(`quit to title: mission tracks gone after ${Math.round(performance.now() - w0)} ms; ${desc()}`);
  if (mus().scene !== 'title' || mus().track !== 'mus_title') return fail(`after quit: ${desc()}`);

  // Results: the mission again, its objectives done, the results screen plays the den theme and the complete stinger.
  await D.startMission('LAB');
  await S.until('LAB running', () => D.state().mission === 'LAB' && D.mission('state').status === 'running', 20, { wallMs: 30000 });
  await scene('mission again', 'mission', 'mus_stealth_ch1', 15);
  D.mission('complete', { id: 'reach_crate' });
  await S.frames(5);
  D.mission('complete', { id: 'reach_corner' });
  await S.until('the results screen', () => ui().screen === 'results', 10, { paused: true, wallMs: 20000 });
  await scene('results', 'results', 'mus_den_theme');
  const kinds = mus().stingers.map((s) => s.kind);
  note(`results stingers: ${JSON.stringify(kinds)}`);
  if (!kinds.includes('complete')) return fail(`no complete stinger at the results: ${JSON.stringify(kinds)}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
