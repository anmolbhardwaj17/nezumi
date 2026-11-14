// P7-249: every frame of a load is the old scene, the cover (the loading card, the title, the black, a held frame) or the
// finished new scene. Anmol: "when there is a loading screen, I see a lot of cubes and all, and then that Nezumi poster
// comes". The cubes were the P0 test scene (untextured, then textured boxes), drawn from the page's first frame until the
// title covered it. Page-side: the body of an async function, run in three parts across two page reloads
// (`window.__p7249`: 'arm', 'newgame', 'continue'; results kept in localStorage):
//   arm       starts the screen recording, then the scenario reloads the page (the boot is recorded from its first frame).
//   newgame   boot (page ink to the title), New Game (title to the loading card to the intro's start), the intro skipped
//             (the hold, the card, M01's load to control), a checkpoint retry (the caught flow), a quality switch; arms the
//             next boot recording.
//   continue  boot with a save, Continue (title to the card to M01 at its checkpoint), M02 started and the walk through the
//             pipe to the kitchen (two swaps under held frames); then the strip harness/reports/shots/p7_249_strip.png.
// Each load is recorded at one frame every 50 ms (screencast.mjs) and judged by harness/bin/loadframes.mjs with the page's
// frame truth log (src/ui/loading/frameTruth.ts, `ui('frameTruth')`): FAILS when any drawn frame showed a scene that was not
// ready (the placeholder, or a region before its load finished) through less than a full cover, or when a fade over the page
// ink (or over a frame the runtime calls not ready) shows pixels that are neither the cover nor that content. Negative control NEZUMI_QUERY=bootdraw=1 (the P0 scene drawn
// from the first frame, the old order) must FAIL on both boots.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const EVERY = 50;
const KEY = 'p7249.results';
const part = window.__p7249 || 'arm';
const wallWait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (label, fn, wallMs) => {
  const t0 = performance.now();
  while (!fn()) {
    if (performance.now() - t0 > wallMs) throw new Error(`timed out waiting for ${label} (${wallMs} ms); screen ${ui().screen}, transition ${D.ui('transition').phase}`);
    await wallWait(50);
  }
};
const store = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
};
const keep = (list) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* the strip still lists this part's rows */
  }
};
const results = part === 'arm' ? [] : store();
/** Stops the recording and judges it with the page's frame truth since `since` (Date.now ms; 0: the page's whole life). */
const judge = async (name, caption, since) => {
  const t = D.ui('frameTruth', { since });
  const r = await window.__recStop(`p7_249_${name}`, { everyMs: EVERY, truth: t.frames });
  const l = r && r.load;
  if (!l) throw new Error(`${name}: no load judge (recording ${r ? `${r.frames} frames` : 'missing'})`);
  note(`${name}: ${l.ok ? 'ok' : 'FAIL'} ${r.ms} ms, ${r.frames} screencast frames, ${l.truthFrames} drawn frames (page: ${JSON.stringify(t.counts)}), ticks ${JSON.stringify(l.counts)}${l.problems.length ? `; ${l.problems.join('; ')}` : ''}`);
  note(`${name} timeline ${l.timeline}`);
  results.push({ name, caption, ok: l.ok, problems: l.problems, strip: l.strip, lines: log.slice(-2) });
  keep(results);
  return l.ok;
};
const holdConfirm = async (sec) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  const t0 = performance.now();
  while (performance.now() - t0 < sec * 1000 && ui().cutscene && ui().cutscene.playing) await wallWait(50);
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
};
const inPlay = () => ui().screen === 'play' && D.ui('transition').phase === 'play' && !(ui().loading && ui().loading.visible) && D.mission('state').status === 'running';
const bootJudge = async (name, caption) => {
  // The title is up with its key art decoded and its fade in done.
  await until('the title', () => ui().screen === 'title', 30000);
  await until('the title key art', () => {
    const img = document.querySelector('.title-screen .keyart-img');
    return !!img && img.complete && img.naturalWidth > 0;
  }, 15000);
  await wallWait(1200);
  note(`${name}: title focus ${ui().title && ui().title.focus}, bootSceneShown ${D.ui('frameTruth', { frames: false }).bootSceneShown}`);
  return judge(name, caption, 0);
};

try {
  if (part === 'arm') {
    keep([]);
    await window.__recStart();
    note('recording armed for the boot');
    return { ok: true, log };
  }
  if (part === 'newgame') {
    await bootJudge('boot', 'Boot: page ink, then the title (no save)');
    if (ui().title.focus !== 'new') throw new Error(`title focus ${ui().title.focus}, expected new (a fresh save)`);
    // New Game: the title, the loading card, the first intro region, the intro's black and painted still.
    let since = Date.now();
    await window.__recStart();
    await S.key('Enter');
    await until('the intro', () => ui().cutscene && ui().cutscene.playing && !(ui().loading && ui().loading.visible), 90000);
    await wallWait(1500);
    await judge('newgame', 'New Game: title, loading card, the intro starts', since);
    // The intro skipped: the hold, the hand over to M01's loading card, M01 in play.
    since = Date.now();
    await window.__recStart();
    await holdConfirm(1.3);
    await until('M01 in play', inPlay, 90000);
    await wallWait(1000);
    await judge('intro_m01', 'Intro skipped: the hold, M01 loading card, M01 in play', since);
    // A checkpoint retry: the caught flow (hold, black, the quiet reload, the fade in).
    since = Date.now();
    await window.__recStart();
    D.mission('fail', { reason: 'caught' });
    await wallWait(300);
    await until('M01 back in play after the retry', () => inPlay() && !(ui().retry && ui().retry.active), 60000);
    await wallWait(1000);
    await judge('retry', 'Checkpoint retry: caught, black, reload, fade in', since);
    // A quality switch in play (the post stack and lights rebuilt on the same scene).
    since = Date.now();
    await window.__recStart();
    D.ui('setting', { path: 'graphics.quality', value: 'high' });
    await wallWait(1500);
    D.ui('setting', { path: 'graphics.quality', value: 'medium' });
    await wallWait(1500);
    await judge('quality', 'Quality switch: Medium to High to Medium in play', since);
    // The next boot is recorded from its first frame (the scenario reloads the page next).
    await window.__recStart();
  } else if (part === 'continue') {
    await bootJudge('boot_save', 'Boot with a save: page ink, then the title');
    if (ui().title.focus !== 'continue') throw new Error(`title focus ${ui().title.focus}, expected continue (a save)`);
    let since = Date.now();
    await window.__recStart();
    await S.key('Enter');
    await until('the mission in play after Continue', inPlay, 90000);
    await wallWait(1000);
    note(`continue: mission ${D.mission('state').id}`);
    await judge('continue', `Continue: title, loading card, ${D.mission('state').id} in play`, since);
    // M02 started (a debug start in the den in play), then the walk through the pipe to the kitchen.
    since = Date.now();
    await window.__recStart();
    await D.startMission('M02');
    await until('M02 in play', () => inPlay() && D.mission('state').id === 'M02', 60000);
    await wallWait(1000);
    await judge('mission_start', 'M02 started from M01 (same den)', since);
    since = Date.now();
    await window.__recStart();
    await D.region('travel', { via: 'kitchen_pipe' });
    await until('the kitchen in play', () => inPlay() && D.state().region === 'ramen_kitchen', 60000);
    await wallWait(1000);
    await judge('travel', 'Region travel: den, pipe connector, ramen kitchen (held frames)', since);
    const strip = await window.__joinStrip('p7_249_strip', results.map((r) => ({ file: r.strip, caption: `${r.ok ? 'ok' : 'FAIL'}  ${r.caption}` })));
    note(`strip ${strip}`);
  }
  // The verdict comes at the end of the last part (a failed earlier part would stop the scenario before Continue and the
  // travel are recorded); it repeats every load's lines so the report holds them all.
  if (part !== 'continue') return { ok: true, log };
  const all = [...results.flatMap((r) => r.lines || []), ...log.filter((l) => l.startsWith('strip'))];
  const bad = results.filter((r) => !r.ok);
  const names = ['boot', 'newgame', 'intro_m01', 'retry', 'quality', 'boot_save', 'continue', 'mission_start', 'travel'];
  const missing = names.filter((n) => !results.some((r) => r.name === n));
  if (missing.length) return { ok: false, reason: `loads not recorded: ${missing.join(', ')}`, log: all };
  if (bad.length) return { ok: false, reason: bad.map((r) => `${r.name}: ${r.problems.join('; ')}`).join(' | '), log: all };
  return { ok: true, log: all };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
