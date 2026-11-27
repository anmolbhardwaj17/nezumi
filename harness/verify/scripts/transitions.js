// P4-071: frame sequences (one frame every 150 ms, screencast.mjs + frameseq.mjs) of the transitions at the last step:
// the end of three missions (M01 a talk ending, then Next; M05 a plain ending, then Back to den; M07 a cutscene ending, then
// Next), three chapter changes (M10's and M20's finales, the end beat, the results, then Next: their two chapter cards, P4-093
// and P4-094, then the next chapter's load; M30's, P4-035: Back to den, both cards, the den's load) and a region travel (back_alley to
// the rooftops and back; P5-034: M40's, CH4_end's last shot skipped by Enter, the end beat skipped, Back to den, both cards
// skipped, the den's load). Page-side script, input like a player from the final objective on (the objectives before it are
// forced done, debug). The page records its phase every frame (`ui('transition')`: play, beat, results, card, loading,
// reveal, cutscene), so the judge knows where the loading screen was up; P4-097: each load's span from the load log is
// loading too (a swap in one long task hides from the per frame samples), and every page stall is noted with its part in play. Fails when, outside the loading screen, plain black lasts
// over 0.5 s or the game picture stops changing for over 0.5 s. The verifier reads the `<name>_every150_<n>.png` sheets.
// `window.__tx = {cases: ['m01', ...]}` or the page query `tx=m01,travel` runs a subset.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const r0 = (n) => Math.round(n);
const CORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38', 'M40', 'M41', 'M43', 'M44', 'M46', 'M49', 'M50'];
const EVENTS = ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'ch3_intro'];
const EVERY = 150;
const LIMIT = { blackMaxMs: 500, frozenMaxMs: 500 };

/** The page's transition phase (main.ts `ui('transition')`). */
const phaseNow = () => {
  const t = D.ui('transition');
  return t && typeof t.phase === 'string' ? t.phase : 'play';
};
/** P7-175: the loading screen's kicker and title while it is on screen (opacity over 0.5), else null. */
const loadingText = () => {
  const root = document.getElementById('loading-screen');
  if (!root || root.hidden || Number(getComputedStyle(root).opacity) < 0.5) return null;
  const k = root.querySelector('.ink-kicker');
  const kick = k && !k.hidden ? [...k.children].map((c) => c.textContent).join(' ') : '';
  const t = root.querySelector('.ink-title');
  return `${kick ? `${kick} / ` : ''}${t ? t.textContent : ''}`;
};
/** Samples the phase every frame (wall ms since the epoch, as the screencast stamps its frames). */
// Negative control (P4-091): page query `txfreeze=<ms>` (NEZUMI_QUERY) busy loops the main thread that long when the end beat
// first shows, a forced freeze the judge must fail ("the game picture froze").
const FREEZE_MS = Number(new URLSearchParams(location.search).get('txfreeze') || 0);
let froze = false;
// P7-407 diagnostic: page query `txprof=1` (NEZUMI_QUERY, an unminified build: `npx vite build --minify false`) takes a JS CPU
// profile from the end beat's start to the results card's and notes its slowest busy runs (harness/bin/cpuprofile.mjs).
const TX_PROF = new URLSearchParams(location.search).get('txprof') === '1' && typeof window.__cpuProfile === 'function';
let profState = 0;
// P4-096: the sampler also notes the page's own stalls: wall spans with no new game frame (`clock().frame` stood) for over
// STALL_MS (frameseq.mjs). A still picture is judged frozen only inside one (a static cutscene shot of a game that kept
// drawing is not; under load the screencast sends a third of the frames and its arrival age grew past the limit).
const STALL_MS = 100;
const sampler = () => {
  const phases = [];
  const stalls = [];
  const screens = [];
  let on = true;
  let lastF = -1;
  let lastW = Date.now();
  const started = lastW;
  const tick = () => {
    if (!on) return;
    const now = Date.now();
    const f = D.clock().frame;
    if (typeof f !== 'number') throw new Error('transitions: debug.clock().frame is not a number (the stall sampler needs the render frame count)');
    if (f !== lastF) {
      if (lastF >= 0 && now - lastW > STALL_MS) stalls.push({ w0: lastW, w1: now });
      lastF = f;
      lastW = now;
    }
    const p = phaseNow();
    if (!phases.length || phases[phases.length - 1].phase !== p) phases.push({ w: now, phase: p });
    // P7-175: each loading screen that came up, with what it said (read from the DOM: cheap enough every frame).
    const shot = loadingText();
    const lastS = screens[screens.length - 1];
    if (shot && (!lastS || lastS.gone)) screens.push({ w: performance.now(), text: shot });
    else if (!shot && lastS && !lastS.gone) lastS.gone = true;
    if (TX_PROF && profState === 0 && p === 'beat') {
      profState = 1;
      void window.__cpuProfile('start');
    } else if (TX_PROF && profState === 1 && p !== 'beat') {
      profState = 2;
      void window.__cpuProfile('stop', { frameFn: '*', frames: 3, top: 25 }).then((r) => {
        for (const f of r || []) note(`txprof run ${f.ms} ms (${f.samples} samples): self ${f.self.map((x) => `${x.name} ${x.ms}`).join('; ')} | incl ${f.incl.map((x) => `${x.name} ${x.ms}`).join('; ')}`);
      });
    }
    if (FREEZE_MS > 0 && p === 'beat' && !froze) {
      froze = true;
      const w0 = performance.now();
      while (performance.now() - w0 < FREEZE_MS) { /* forced freeze */ }
      note(`negative control: froze the main thread ${FREEZE_MS} ms at the start of the end beat`);
    }
    requestAnimationFrame(tick);
  };
  tick();
  const stop = () => {
    on = false;
    const now = Date.now();
    if (now - lastW > STALL_MS) stalls.push({ w0: lastW, w1: now });
    return { phases, stalls, w0: started, screens, p0: startedPerf };
  };
  const startedPerf = performance.now();
  return { stop };
};
let rec = null;
// P7-114: the main thread's long tasks (over 50 ms) of every recording; those inside a load's span are noted (the loading
// screen cannot repaint during one: the bar and the held frame stand still). The task's limit is 300 ms (noted, not failed:
// a GC pause on a loaded machine is a long task too).
const LOAD_TASK_MS = 300;
let recTasks = [];
let recObs = null;
const startRec = async () => {
  await window.__recStart();
  rec = sampler();
  recTasks = [];
  try {
    recObs = new PerformanceObserver((l) => { for (const e of l.getEntries()) recTasks.push({ t: e.startTime, ms: e.duration }); });
    recObs.observe({ type: 'longtask', buffered: false });
  } catch { recObs = null; }
};
const stopRec = async (name) => {
  const { phases, stalls, w0, screens, p0 } = rec ? rec.stop() : { phases: [], stalls: [], w0: Date.now(), screens: [], p0: performance.now() };
  rec = null;
  if (recObs) recObs.disconnect();
  recObs = null;
  const tasks = recTasks;
  recTasks = [];
  // P4-097: every load in the recording is loading from its start to its screen starting to leave (or its end when no
  // screen came up), whatever the once-a-frame samples saw: a swap in one long task never let the sampler see it.
  const off = Date.now() - performance.now();
  const loads = (ui().loadingLog || []).filter((l) => typeof l.startedAt === 'number').map((l) => ({ w0: off + l.startedAt, w1: off + (l.leftAt ?? l.readyAt) })).filter((l) => l.w1 > w0);
  const r = await window.__recStop(name, { everyMs: EVERY, phases, stalls, loads, ...LIMIT });
  const q = r && r.sequence;
  if (!q) throw new Error(`${name}: no frame sequence recorded`);
  note(`${name}: ${q.ticks} ticks over ${r.ms} ms (${r.frames} screencast frames); phases ${q.phases.map((p) => `${p.phase}@${p.ms}`).join(' ')}; longest black ${q.longestBlackMs} ms${q.blackAtMs !== null ? ` at ${q.blackAtMs}` : ''}, longest frozen game ${q.frozenMs} ms at ${q.frozenAtMs}; page stalls over ${STALL_MS} ms ${stalls.length}${stalls.length ? ` (longest ${Math.max(...stalls.map((s) => s.w1 - s.w0))} ms)` : ''}; sheets ${q.sheets.join(', ')}`);
  note(`${name} timeline ${q.timeline.join(' ')}`);
  // P4-097: the page stalls with the part the game was on screen for (play, a cutscene, the end beat, the screen leaving).
  const ps = q.pageStalls || [];
  const inPlay = ps.filter((x) => x.playMs > 0);
  note(`${name}: play stalls over ${STALL_MS} ms ${inPlay.filter((x) => x.playMs > STALL_MS).length} (longest in play ${inPlay.length ? inPlay[0].playMs : 0} ms); stalls ${ps.map((x) => `${x.ms}ms@${x.atMs}${x.playMs ? ` (${x.playMs} in play)` : ''} ${x.phase}`).join(', ') || 'none'}`);
  q.playStallMs = inPlay.length ? inPlay[0].playMs : 0;
  // P7-114: long tasks inside a load (its start to its screen leaving), per load, longest first.
  const perLoad = (ui().loadingLog || []).filter((l) => typeof l.startedAt === 'number' && off + l.startedAt >= w0 - 50).map((l) => {
    const a = l.startedAt;
    const b = l.leftAt ?? l.readyAt;
    const inside = tasks.filter((e) => e.t + e.ms > a && e.t < b).map((e) => r0(e.ms)).sort((x, y) => y - x);
    // P7-406: where each long task sat (ms from the load's start; negative: it began before the load, in the same task).
    const at = tasks.filter((e) => e.t + e.ms > a && e.t < b && e.ms >= 100).map((e) => `${r0(e.ms)}@${r0(e.t - a)}`);
    return { region: l.region, kind: l.kind, loadMs: r0(l.loadMs), spanMs: r0(b - a), tasks: inside, at };
  });
  q.loadTaskMs = Math.max(0, ...perLoad.flatMap((l) => l.tasks));
  // P7-406: the last swap's stages (which part of a load was its long task).
  const lp = D.region('loadProfile');
  for (const bl of (D.region('buildLog') || []).slice(-3)) note(`${name}: build ${bl.id} ${bl.start}..${bl.built} gaps ${bl.gaps.slice(0, 4).map((g) => `${g.ms}@${g.w} ${String(g.at).slice(0, 70)}`).join(' ; ')}`);
  const cm = (D.region('connector') || {}).marks;
  if (cm) note(`${name}: last marks ${cm.slice(-12).map(([k, v]) => `${v} ${k}`).join(' | ')}`);
  if (lp) note(`${name}: last load profile ${JSON.stringify(Object.fromEntries(Object.entries(lp).filter(([k, v]) => k !== 'after' && (typeof v !== 'number' || v >= 5 || v === 1))))}`);
  note(`${name}: long tasks during loading (limit ${LOAD_TASK_MS} ms, noted): longest ${q.loadTaskMs} ms${q.loadTaskMs > LOAD_TASK_MS ? ' OVER' : ''}; ${perLoad.map((l) => `${l.region} (${l.kind}) load ${l.loadMs} span ${l.spanMs}: ${l.tasks.length ? l.tasks.join(',') : 'none'}${l.at.length ? ` (at ${l.at.join(' ')})` : ''}`).join('; ') || 'no loads'}`);
  q.screens = screens;
  q.p0 = p0;
  return q;
};

/** Waits on the wall clock (menus and loads pause the sim). */
const reach = async (what, done, wallMs = 60000) => {
  const w0 = performance.now();
  for (;;) {
    if (done()) return r0(performance.now() - w0);
    if (performance.now() - w0 > wallMs) throw new Error(`no ${what} after ${r0(wallMs / 1000)} s: screen ${ui().screen}, transition ${JSON.stringify(D.ui('transition'))}, mission ${ms().id} ${ms().status}`);
    await S.frames(1);
  }
};
const wallWait = (msec) => new Promise((r) => setTimeout(r, msec));

/** Moves the results focus to `row` and presses Enter (keyboard, like a player). */
async function press(row) {
  for (let i = 0; i < 6 && ui().results.focus !== row; i++) await S.key(ui().results.items.findIndex((it) => it.id === row) > ui().results.items.findIndex((it) => it.id === ui().results.focus) ? 'ArrowDown' : 'ArrowUp');
  if (ui().results.focus !== row) throw new Error(`results focus ${ui().results.focus}, wanted ${row}`);
  await S.key('Enter');
}

/**
 * One mission end: the objectives before the last station forced done, then (recording) the last one, its finale cutscene
 * if any (recorded from its last `fromShot` shots), the end beat, the results read for 1.5 s, the row pressed, and the next
 * place until it is playable.
 */
async function missionEnd(c) {
  const before = CORE.slice(0, CORE.indexOf(c.mission));
  D.mission('resetSave');
  D.ui('den', { save: { completed: before, eventsSeen: EVENTS, cardsSeen: c.cardsSeen } });
  await (c.checkpoint ? D.startMission(c.mission, { checkpoint: c.checkpoint }) : D.startMission(c.mission));
  await S.until(`${c.mission} running`, () => ms().status === 'running' && ms().id === c.mission, 30, { wallMs: 90000 });
  await S.waitSim(0.3);
  // Every step before the last station is forced done (`last`: its id; else the mission's last objective).
  const atLast = () => (c.last ? ms().objective && ms().objective.id === c.last : ms().counts.total - ms().counts.done <= 1);
  for (let i = 0; i < 400 && !atLast(); i++) {
    const o = ms().objective;
    // P6-040 `noForce`: a step the mission's script ends itself (M50's story cut to the den) is let run, never forced.
    if (o && !(c.noForce || []).includes(o.id)) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    await S.frames(2);
  }
  // P6-040: a step let run (`noForce`) may take a load to end (M50's story cut): wait for the last station itself.
  if (c.noForce) await reach('the last station', atLast, 120000);
  await reach('the region after the forced steps', () => ms().status === 'running' && !ui().loading.visible && ui().screen === 'play', 60000);
  await S.waitSim(1);
  const last = ms().objective;
  note(`${c.name}: last station ${last && last.id} (${last && last.type}), ${ms().counts.done} of ${ms().counts.total} done`);
  if (!c.cut) await startRec();
  await wallWait(600);
  // `finish`: how the last station is done when forcing it would skip its finale (M20, started at cp_alley: Haru on the alley
  // drain, down to the storm drains, where the landing reaches the grate and the finale starts, as in m20_finale_skip).
  if (c.finish) await c.finish();
  else D.mission('complete', { id: last.id });
  if (c.cut) {
    // A finale cutscene: recorded from the start of its last shots (it plays as a player watches it).
    await reach('the finale cutscene', () => ui().cutscene && ui().cutscene.playing, c.finish ? 90000 : 20000);
    const tl = ui().cutscene.timeline || [];
    const from = Math.max(0, tl.length - c.cut);
    await reach(`the finale's shot ${from}`, () => !ui().cutscene.playing || (ui().cutscene.shotIndex ?? 0) >= from, 120000);
    await startRec();
    // P5-034 `skipCut`: Enter held like a player 1.2 s into the recorded shot (the cutscene's hold to skip), let go at its end.
    if (c.skipCut) {
      await wallWait(1200);
      const w0 = performance.now();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
      try {
        await reach('the finale skipped by Enter', () => !ui().cutscene.playing, 6000);
      } finally {
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
      }
      const ends = D.events().filter((e) => e.type === 'cutscene:end').slice(-1);
      note(`${c.name}: Enter held ${r0(performance.now() - w0)} ms skipped the finale (${JSON.stringify(ends.map((e) => e.data))})`);
      if (!ends.length || ends[0].data.skipped !== true) throw new Error('the finale did not end skipped on Enter');
    }
  }
  await reach('the mission complete', () => ms().status === 'complete', 120000);
  const tr = [];
  // P5-034 `skipBeat`: Enter in the end beat after its short minimum goes to the results card at once.
  if (c.skipBeat) {
    await reach('the end beat', () => {
      const t = D.ui('transition');
      if (t && (!tr.length || tr[tr.length - 1] !== t.phase)) tr.push(t.phase);
      return ui().screen === 'missionEnd' || ui().screen === 'results';
    }, 30000);
    if (ui().screen === 'missionEnd') {
      await wallWait(600);
      const w0 = performance.now();
      await S.key('Enter');
      await reach('the results after Enter in the end beat', () => ui().screen === 'results', 4000);
      note(`${c.name}: Enter in the end beat: the results ${r0(performance.now() - w0)} ms after the press`);
    }
  }
  await reach('the results card', () => {
    const t = D.ui('transition');
    if (t && (!tr.length || tr[tr.length - 1] !== t.phase)) tr.push(t.phase);
    return ui().screen === 'results';
  }, 30000);
  await S.uiIdle('the results to draw in');
  await wallWait(1500);
  // P7-407: the turning Haru on an unlock card is built a step a tick; each step's wall ms (the slowest is a frame's cost).
  { const pv = D.ui('results') && D.ui('results').preview; if (pv && pv.stepMs && pv.stepMs.length) note(`${c.name}: results preview steps ${pv.stepMs.join(',')} ms`); }
  const r = ui().results;
  const next = r.items.find((it) => it.id === 'next');
  const via = c.via === 'next' && next && !next.disabled ? 'next' : 'den';
  const cardsBefore = ((ui().chapterCard && ui().chapterCard.history) || []).length;
  const loadsBefore = (ui().loadingLog || []).length;
  const pressedAt = performance.now();
  await press(via);
  if (c.skipCard) await skipCard(c, cardsBefore);
  // P5-034: Enter skips every chapter card in turn. P6-040 `creditsAfter`: the credits roll after that card, skipped by Enter
  // once it may be (the first roll of a save: after the title's first full view).
  for (const n of c.skipCards || []) {
    await skipCard({ ...c, skipCard: n }, cardsBefore);
    if (c.creditsAfter === n) await skipCredits(c);
  }
  if (via === 'next') await reach('the next mission playable', () => ms().status === 'running' && ms().id !== c.mission && ui().screen === 'play' && !ui().loading.visible, 90000);
  else await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 90000);
  const playAt = performance.now();
  // P7-194 / P7-205: the drawn bar's record of the last loading screen (loadingScreen.ts): updates and the longest wait between
  // them from its show to full. Noted, not failed (the 300 ms limit is P7-194's; a GC pause under load is a gap too).
  // P7-420: the record is the last screen's: stale when this transition showed none (a dip into a same-look reload), so no bar line then.
  const screenShown = (ui().loadingLog || []).slice(loadsBefore).some((l) => l.shown);
  const bar = screenShown && ui().loading && ui().loading.bar;
  await wallWait(1500);
  const q = await stopRec(c.name);
  if (bar) note(`${c.name}: loading bar ${bar.updates} updates over ${bar.spanMs} ms, longest gap ${bar.maxGapMs} ms${bar.maxGapMs > 300 ? ' OVER 300' : ''}; gaps over 300 ms ${bar.over300.join(',') || 'none'}${bar.full ? '' : ' (never full)'}`);
  q.barGapMs = bar ? bar.maxGapMs : null;
  const loads = (ui().loadingLog || []).slice(-3).map((l) => `${l.kind} ${l.region} shown ${l.shown} load ${l.loadMs} added ${l.addedMs}`);
  note(`${c.name}: phases before the card ${tr.join(' > ')}; via ${via} to ${via === 'next' ? ms().id : 'den'}; loads ${loads.join('; ')}`);
  // P7-175: the screens from the results press to play, in order: at most one card and one loading screen per transition
  // (the ending's credits and closing card are its own flow).
  const list = screenList(q, cardsBefore, loadsBefore, pressedAt, playAt);
  note(`${c.name} screens: ${list.text.join(' > ')}`);
  q.screenList = list.text;
  const rule = screensProblem(c, list);
  if (rule) q.problems.push(rule);
  if (c.order) {
    const shown = ((ui().chapterCard && ui().chapterCard.history) || []).slice(cardsBefore);
    const err = orderProblem(q.phases.map((p) => p.phase), c.order) || cardsProblem(shown, c.cards) || (c.onePath ? onePathProblem(q.phases.map((p) => p.phase)) : null);
    note(`${c.name}: chapter cards after the results ${JSON.stringify(shown)}`);
    if (err) q.problems.push(err);
  }
  return q;
}

/**
 * P7-175: what the player saw after the results press, in order: the results, each chapter card (its kind), each load as
 * `loading "<kicker> / <title>"` when its screen came up or `dip (no loading screen)` when the region was already loaded,
 * then play (the ending's credits roll is not listed: the ending is its own flow).
 */
function screenList(q, cardsBefore, loadsBefore, pressedAt, playAt) {
  const items = [];
  const hist = ((ui().chapterCard && ui().chapterCard.history) || []).slice(cardsBefore);
  for (const h of hist) items.push({ t: h.leftAt - h.ms, kind: 'card', text: h.chapter ? `card "Chapter ${h.chapter}${h.kind === 'complete' ? ' complete' : ''}"` : `card "${h.card || h.kind}"` });
  // Only up to the moment the next place was playable: a catch in the first seconds of play reloads quietly after that.
  const loads = (ui().loadingLog || []).slice(loadsBefore).filter((l) => l.startedAt >= pressedAt - 50 && l.startedAt <= playAt);
  const seen = (q.screens || []).filter((x) => x.w >= pressedAt - 50 && x.w <= playAt);
  for (const l of loads) {
    if (!l.shown) items.push({ t: l.startedAt, kind: 'dip', text: `${l.dip ? 'dip' : 'cut'} to ${l.region} (no loading screen)` });
  }
  for (const x of seen) items.push({ t: x.w, kind: 'load', text: `loading "${x.text}"` });
  items.sort((a, b) => a.t - b.t);
  return { items, text: ['results', ...items.map((i) => i.text), 'play'], cards: items.filter((i) => i.kind === 'card').length, loads: items.filter((i) => i.kind === 'load').length, dips: items.filter((i) => i.kind === 'dip').length };
}
function screensProblem(c, list) {
  if (c.ending) return null;
  if (list.cards > 1) return `${list.cards} cards in one transition (at most one): ${list.text.join(' > ')}`;
  if (list.loads > 1) return `${list.loads} loading screens in one transition (at most one): ${list.text.join(' > ')}`;
  if (c.chapterStart) {
    const ld = list.items.find((i) => i.kind === 'load');
    if (!ld || !ld.text.includes(`Chapter ${c.chapterStart} `)) return `the next chapter's start is not named in its loading screen: ${list.text.join(' > ')}`;
  }
  if (c.screens && JSON.stringify(list.text) !== JSON.stringify(c.screens)) return `screens ${list.text.join(' > ')}, wanted ${c.screens.join(' > ')}`;
  return null;
}

/** P6-040: the ending's credits roll, Enter pressed once it may be skipped; it must start leaving within 200 ms. */
async function skipCredits(c) {
  const cr = () => ui().credits || {};
  await reach('the credits', () => cr().visible, 30000);
  await reach('the credits skippable', () => cr().skippable === true, 30000);
  await wallWait(300);
  const w0 = performance.now();
  await S.key('Enter');
  await reach('the credits to leave on Enter', () => cr().phase === 'out' || !cr().visible, 3000);
  const leaveMs = r0(performance.now() - w0);
  note(`${c.name}: Enter on the credits (skippable from ${cr().skippableAtMs} ms): leaving after ${leaveMs} ms`);
  if (leaveMs > 200) throw new Error(`Enter took ${leaveMs} ms to start the credits leaving (limit 200)`);
}

/**
 * P4-093: the phases must show `order` as a subsequence, with no chapter card (`card`) before the first `beat` (the finale's
 * cards come after the results, never inside the cutscene).
 */
function orderProblem(phases, order) {
  const beat = phases.indexOf('beat');
  if (beat < 0) return `no end beat in the phases ${phases.join(' > ')}`;
  if (phases.slice(0, beat).includes('card')) return `a card came before the end beat: ${phases.join(' > ')}`;
  let i = 0;
  for (const p of phases) if (p === order[i]) i++;
  return i === order.length ? null : `phases ${phases.join(' > ')} do not run ${order.join(' > ')}`;
}
/**
 * P5-034 (the P4-071 one path rule): from the results to the first loading screen only the results and the chapter cards
 * (with the black between them) are on screen, never a frame of the old place (play, the end beat, a reveal).
 */
function onePathProblem(phases) {
  const r = phases.indexOf('results');
  const l = phases.indexOf('loading', r);
  if (r < 0 || l < 0) return `no results then loading in the phases ${phases.join(' > ')}`;
  const between = phases.slice(r + 1, l).filter((p) => p !== 'results' && p !== 'card' && p !== 'credits');
  return between.length ? `the old place showed between the results and the loading screen (${between.join(', ')}): ${phases.join(' > ')}` : null;
}
/** The chapter cards shown after the results, in order (`[{chapter, kind}]`), the last one skipped by Enter. */
function cardsProblem(shown, want) {
  const got = shown.map((h) => `${h.chapter}:${h.kind}`).join(',');
  if (got !== want.map((w) => `${w.chapter}:${w.kind}`).join(',')) return `chapter cards after the results ${got || 'none'}, wanted ${want.map((w) => `${w.chapter}:${w.kind}`).join(',')}`;
  if (!shown[shown.length - 1].skipped) return 'Enter did not skip the last chapter card';
  return null;
}

/**
 * P4-093: Enter skips a chapter card after its short minimum: the `skipCard`th card after the results press (1 based) is let
 * hold 600 ms, then Enter; it must start leaving within 200 ms.
 */
async function skipCard(c, before) {
  const cc = () => ui().chapterCard || {};
  const nth = () => (cc().history || []).length - before + (cc().visible ? 1 : 0);
  await reach(`chapter card ${c.skipCard}`, () => cc().visible && nth() === c.skipCard && cc().phase === 'hold', 30000);
  await wallWait(600);
  const w0 = performance.now();
  await S.key('Enter');
  await reach('the card to leave on Enter', () => cc().leftAt !== null || !cc().visible, 3000);
  const leaveMs = r0(performance.now() - w0);
  note(`${c.name}: Enter on chapter card ${c.skipCard} (${cc().kind}): leaving after ${leaveMs} ms`);
  if (leaveMs > 200) throw new Error(`Enter took ${leaveMs} ms to start the chapter card leaving (limit 200)`);
}

/**
 * P4-035: M30's last station played as a player does from the sign's top (staged there: the climb is the bot run's job): the
 * white cat crouched in the bay under the sign, then the stay gnawed (input) brings the sign down on him; the finale follows.
 */
async function m30Trap() {
  if (!D.respawn('neon_sign')) throw new Error('no neon_sign anchor');
  const sh = () => (D.region('shiro').hunters || []).find((h) => h.id === 'shiro');
  await S.until('the white cat in the bay', () => { const h = sh(); return !!h && h.spot === 'm30_bay' && h.atSpot === true; }, 45, { wallMs: 120000 });
  D.input('gnaw', true);
  try {
    await S.until('the stay parts', () => D.region('rooftopsNeon').cut === true, 8, { wallMs: 60000 });
  } finally {
    D.input('gnaw', false);
  }
}

/** P5-034: M40's win as the finale sees it: Gonzo's brain stopped (staging), phase 3 forced done; CH4_end follows. */
async function m40Win() {
  D.region('gonzo', { op: 'brain', on: false });
  D.mission('skipDialogue');
  D.mission('complete', { id: 'm40_phase3' });
}

/** A region travel in free roam: back_alley up the roof ladder (cold: the loading screen), back down and up again (warm). */
async function travel(c) {
  D.mission('abandon');
  await D.loadRegion('back_alley', { time: 'night', weather: 'clear' });
  await S.until('in the alley', () => D.state().region === 'back_alley' && D.state().player && D.state().player.grounded, 15, { wallMs: 60000 });
  await S.waitSim(1);
  // P4-097: long tasks (over 50 ms) on the main thread while recording, and the programs and GPU textures that first appear
  // after each arrival is playable (things compiled or uploaded on the first frames instead of behind the loading screen).
  const longTasks = [];
  let obs = null;
  try {
    obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push({ t: e.startTime, ms: e.duration }); });
    obs.observe({ type: 'longtask', buffered: false });
  } catch { obs = null; }
  const progs = () => new Set(D.region('memory').programKeys || []);
  const texs = () => D.region('gpuTextures') || {};
  await startRec();
  await wallWait(600);
  const after = [];
  for (const [via, to] of [['roof_ladder', 'rooftops'], ['ladder_top', 'back_alley'], ['roof_ladder', 'rooftops']]) {
    const t = await D.region('travel', { via });
    if (!t || t.to !== to) throw new Error(`travel ${via}: ${JSON.stringify(t)}`);
    await reach(`${to} playable`, () => D.state().region === to && !ui().loading.visible && D.state().player && D.state().player.grounded, 60000);
    const p0 = progs();
    const t0 = texs();
    await wallWait(1200);
    const newProgs = [...progs()].filter((k) => !p0.has(k)).map((k) => k.split('|')[0]);
    const t1 = texs();
    const newTex = Object.keys(t1).filter((k) => (t1[k] ?? 0) > (t0[k] ?? 0) && !/^DISPOSED/.test(k)).map((k) => k.split(' @ ')[0]);
    after.push(`${to}: ${newProgs.length} programs [${newProgs.slice(0, 6).join(', ')}], ${newTex.length} textures [${newTex.slice(0, 6).join(', ')}]`);
  }
  const loads = (ui().loadingLog || []).slice(-3);
  const q = await stopRec(c.name);
  if (obs) obs.disconnect();
  note(`${c.name}: loads ${loads.map((l) => `${l.region} shown ${l.shown} load ${l.loadMs}`).join('; ')}`);
  note(`${c.name}: new after arrival (1.2 s): ${after.join('; ')}`);
  // Each long task by where it ended against the nearest load's screen leaving (leftAt, else readyAt): `<region>+<ms>` ended
  // that long after it (in play), `-<ms>` before it (behind the load).
  const rel = (t) => {
    let best = null;
    for (const l of loads) {
      const at = l.leftAt ?? l.readyAt;
      if (typeof at === 'number' && (best === null || Math.abs(t - at) < Math.abs(best.d))) best = { r: l.region, d: t - at };
    }
    return best ? `${best.r}${best.d >= 0 ? '+' : ''}${r0(best.d)}` : '?';
  };
  note(`${c.name}: long tasks ${longTasks.map((e) => `${r0(e.ms)}ms ending ${rel(e.t + e.ms)}`).join(', ') || 'none'}`);
  return q;
}

const CASES = {
  // P7-175: M02 starts in the den, where M01 ends: no loading screen, a black dip over the reload.
  // P7-190: M01 and M05 end on their outro cutscene (recorded from its last shot, as M07's homecoming).
  m01: { name: 'tx_m01_end', mission: 'M01', via: 'next', last: 'm01_pups', cut: 1, cardsSeen: ['ch1_start'], screens: ['results', 'dip to den (no loading screen)', 'play'] },
  m05: { name: 'tx_m05_end', mission: 'M05', via: 'den', checkpoint: 2, last: 'm05_denki', finish: () => (D.mission('skipDialogue'), D.mission('complete', { id: 'm05_denki' })), cut: 1, cardsSeen: ['ch1_start'], screens: ['results', 'loading "Chapter 1 Gutter Born 溝生まれ / Nezumi-gumi Den"', 'play'] },
  // P7-175: a mid chapter mission in another region: one loading screen.
  m07: { name: 'tx_m07_end', mission: 'M07', via: 'next', last: 'm07_home', cut: 1, cardsSeen: ['ch1_start'], screens: ['results', 'loading "Chapter 1 Gutter Born 溝生まれ / The Watcher"', 'play'] },
  // P4-093: the finale (its last shot), the end beat, the results, then Chapter 1 complete and the Chapter 2 card (Enter skips
  // it), then the loading screen into M11.
  // P7-175: the chapter end and the next chapter's start: Chapter 1 complete (Enter skips it), then M11's loading screen with
  // Chapter 2 named over the mission (no Chapter 2 card).
  chapter: { name: 'tx_chapter_m10', mission: 'M10', via: 'next', last: 'm10_cook', cut: 1, cardsSeen: ['ch1_start'], order: ['beat', 'results', 'card', 'loading'], cards: [{ chapter: 1, kind: 'complete' }], skipCard: 1, chapterStart: 2 },
  // P4-094: the Chapter 2 finale the same way: CH2_end's last shot, the end beat, the results, then Chapter 2 complete and the
  // Chapter 3 card (Enter skips it), then the loading screen into M22.
  chapter2: { name: 'tx_chapter_m20', mission: 'M20', via: 'next', checkpoint: 3, last: 'm20_drain', finish: () => D.respawn('drain_entrance'), cut: 1, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start'], order: ['beat', 'results', 'card', 'loading'], cards: [{ chapter: 2, kind: 'complete' }], skipCard: 1, chapterStart: 3 },
  // P4-035: the Chapter 3 finale: from cp_sign, Haru put on the sign (the lure), the white cat waited for in the bay and the
  // stay gnawed (input); CH3_end's last shot, the end beat, the results, then (P5-010: M31 is built) Next: Chapter 3 complete
  // and the Chapter 4 card (Enter skips it), then the loading screen into M31.
  chapter3: { name: 'tx_chapter_m30', mission: 'M30', via: 'next', checkpoint: 3, last: 'm30_sign', finish: () => m30Trap(), cut: 1, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start'], order: ['beat', 'results', 'card', 'loading'], cards: [{ chapter: 3, kind: 'complete' }], skipCard: 1, chapterStart: 4 },
  // P5-034: the Chapter 4 finale: from cp_phase3, the fight's brain stopped and phase 3 forced done (the win is the bot run's
  // job); CH4_end's last shot skipped by holding Enter, the end beat skipped by Enter, the results, then Back to den: Chapter 4
  // complete skipped by Enter (P6-012: M41 is built, so the Chapter 5 card waits for M41's first start, as m40_finale_skip),
  // then the den's loading screen; nothing of the arena between the results and that loading screen.
  chapter4: { name: 'tx_chapter_m40', mission: 'M40', via: 'den', checkpoint: 3, last: 'm40_phase3', finish: () => m40Win(), cut: 1, skipCut: true, skipBeat: true, onePath: true, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'], order: ['beat', 'results', 'card', 'loading'], cards: [{ chapter: 4, kind: 'complete' }], skipCards: [1] },
  // P6-040: the ending: from cp_laundry, the steps forced to the mat (the story cut to the den runs itself), the mat forced
  // done; CH5_end's last shot skipped by holding Enter, the end beat skipped, the results, then (no Next after the last job)
  // Back to den: Chapter 5 complete skipped, the credits skipped once they may be, the closing card skipped, then the den's
  // loading screen; nothing of the old place between the results and that loading screen.
  chapter5: { name: 'tx_ending_m50', mission: 'M50', via: 'den', checkpoint: 3, last: 'm50_mat', noForce: ['m50_home'], cut: 1, skipCut: true, skipBeat: true, onePath: true, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start', 'ch4_complete', 'ch5_start'], order: ['beat', 'results', 'card', 'credits', 'card', 'loading'], cards: [{ chapter: 5, kind: 'complete' }, { chapter: 0, kind: 'text' }], skipCards: [1, 2], creditsAfter: 1, ending: true },
  travel: { name: 'tx_travel', kind: 'travel' },
};
const urlCases = new URLSearchParams(location.search).get('tx');
const want = (window.__tx && window.__tx.cases) || (urlCases ? urlCases.split(',') : Object.keys(CASES));
const rows = [];
const problems = [];
try {
  for (const k of want) {
    const c = CASES[k];
    const q = c.kind === 'travel' ? await travel(c) : await missionEnd(c);
    rows.push({ case: k, screens: q.screenList, ticks: q.ticks, longestBlackMs: q.longestBlackMs, frozenMs: q.frozenMs, playStallMs: q.playStallMs, loadTaskMs: q.loadTaskMs, sheets: q.sheets, phases: q.phases });
    for (const p of q.problems) problems.push(`${c.name}: ${p}`);
  }
  if (problems.length) return { ok: false, reason: problems[0], log, summary: { rows, problems } };
  return { ok: true, log, summary: { rows } };
} catch (e) {
  if (rec) await stopRec('tx_error').catch(() => null);
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary: { rows } };
}
