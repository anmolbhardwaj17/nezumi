// P4-071: frame sequences (one frame every 150 ms, screencast.mjs + frameseq.mjs) of the transitions at the last step:
// the end of three missions (M01 a talk ending, then Next; M05 a plain ending, then Back to den; M07 a cutscene ending, then
// Next), a chapter change (M10's finale and its chapter cards, then Next into Chapter 2) and a region travel (back_alley to
// the rooftops and back). Page-side script, input like a player from the final objective on (the objectives before it are
// forced done, debug). The page records its phase every frame (`ui('transition')`: play, beat, results, card, loading,
// cutscene), so the judge knows where the loading screen was up. Fails when, outside the loading screen, plain black lasts
// over 0.5 s or the game picture stops changing for over 0.5 s. The verifier reads the `<name>_every150_<n>.png` sheets.
// `window.__tx = {cases: ['m01', ...]}` or the page query `tx=m01,travel` runs a subset.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const r0 = (n) => Math.round(n);
const CORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const EVENTS = ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'ch3_intro'];
const EVERY = 150;
const LIMIT = { blackMaxMs: 500, frozenMaxMs: 500 };

/** The page's transition phase (main.ts `ui('transition')`). */
const phaseNow = () => {
  const t = D.ui('transition');
  return t && typeof t.phase === 'string' ? t.phase : 'play';
};
/** Samples the phase every frame (wall ms since the epoch, as the screencast stamps its frames). */
const sampler = () => {
  const phases = [];
  let on = true;
  const tick = () => {
    if (!on) return;
    const p = phaseNow();
    if (!phases.length || phases[phases.length - 1].phase !== p) phases.push({ w: Date.now(), phase: p });
    requestAnimationFrame(tick);
  };
  tick();
  return { phases, stop: () => { on = false; return phases; } };
};
let rec = null;
const startRec = async () => {
  await window.__recStart();
  rec = sampler();
};
const stopRec = async (name) => {
  const phases = rec ? rec.stop() : [];
  rec = null;
  const r = await window.__recStop(name, { everyMs: EVERY, phases, ...LIMIT });
  const q = r && r.sequence;
  if (!q) throw new Error(`${name}: no frame sequence recorded`);
  note(`${name}: ${q.ticks} ticks over ${r.ms} ms (${r.frames} screencast frames); phases ${q.phases.map((p) => `${p.phase}@${p.ms}`).join(' ')}; longest black ${q.longestBlackMs} ms${q.blackAtMs !== null ? ` at ${q.blackAtMs}` : ''}, longest still game ${q.frozenMs} ms at ${q.frozenAtMs}; sheets ${q.sheets.join(', ')}`);
  note(`${name} timeline ${q.timeline.join(' ')}`);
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
  await D.startMission(c.mission);
  await S.until(`${c.mission} running`, () => ms().status === 'running' && ms().id === c.mission, 30, { wallMs: 90000 });
  await S.waitSim(0.3);
  // Every step before the last station is forced done (`last`: its id; else the mission's last objective).
  const atLast = () => (c.last ? ms().objective && ms().objective.id === c.last : ms().counts.total - ms().counts.done <= 1);
  for (let i = 0; i < 400 && !atLast(); i++) {
    const o = ms().objective;
    if (o) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    await S.frames(2);
  }
  await reach('the region after the forced steps', () => ms().status === 'running' && !ui().loading.visible && ui().screen === 'play', 60000);
  await S.waitSim(1);
  const last = ms().objective;
  note(`${c.name}: last station ${last && last.id} (${last && last.type}), ${ms().counts.done} of ${ms().counts.total} done`);
  if (!c.cut) await startRec();
  await wallWait(600);
  D.mission('complete', { id: last.id });
  if (c.cut) {
    // A finale cutscene: recorded from the start of its last shots (it plays as a player watches it).
    await reach('the finale cutscene', () => ui().cutscene && ui().cutscene.playing, 20000);
    const tl = ui().cutscene.timeline || [];
    const from = Math.max(0, tl.length - c.cut);
    await reach(`the finale's shot ${from}`, () => !ui().cutscene.playing || (ui().cutscene.shotIndex ?? 0) >= from, 120000);
    await startRec();
  }
  await reach('the mission complete', () => ms().status === 'complete', 120000);
  const tr = [];
  await reach('the results card', () => {
    const t = D.ui('transition');
    if (t && (!tr.length || tr[tr.length - 1] !== t.phase)) tr.push(t.phase);
    return ui().screen === 'results';
  }, 30000);
  await S.uiIdle('the results to draw in');
  await wallWait(1500);
  const r = ui().results;
  const next = r.items.find((it) => it.id === 'next');
  const via = c.via === 'next' && next && !next.disabled ? 'next' : 'den';
  await press(via);
  if (via === 'next') await reach('the next mission playable', () => ms().status === 'running' && ms().id !== c.mission && ui().screen === 'play' && !ui().loading.visible, 90000);
  else await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 90000);
  await wallWait(1500);
  const q = await stopRec(c.name);
  const loads = (ui().loadingLog || []).slice(-3).map((l) => `${l.kind} ${l.region} shown ${l.shown} load ${l.loadMs} added ${l.addedMs}`);
  note(`${c.name}: phases before the card ${tr.join(' > ')}; via ${via} to ${via === 'next' ? ms().id : 'den'}; loads ${loads.join('; ')}`);
  return q;
}

/** A region travel in free roam: back_alley up the roof ladder (cold: the loading screen), back down and up again (warm). */
async function travel(c) {
  D.mission('abandon');
  await D.loadRegion('back_alley', { time: 'night', weather: 'clear' });
  await S.until('in the alley', () => D.state().region === 'back_alley' && D.state().player && D.state().player.grounded, 15, { wallMs: 60000 });
  await S.waitSim(1);
  await startRec();
  await wallWait(600);
  for (const [via, to] of [['roof_ladder', 'rooftops'], ['ladder_top', 'back_alley'], ['roof_ladder', 'rooftops']]) {
    const t = await D.region('travel', { via });
    if (!t || t.to !== to) throw new Error(`travel ${via}: ${JSON.stringify(t)}`);
    await reach(`${to} playable`, () => D.state().region === to && !ui().loading.visible && D.state().player && D.state().player.grounded, 60000);
    await wallWait(1200);
  }
  const loads = (ui().loadingLog || []).slice(-3).map((l) => `${l.region} shown ${l.shown} load ${l.loadMs}`);
  const q = await stopRec(c.name);
  note(`${c.name}: loads ${loads.join('; ')}`);
  return q;
}

const CASES = {
  m01: { name: 'tx_m01_end', mission: 'M01', via: 'next', cardsSeen: ['ch1_start'] },
  m05: { name: 'tx_m05_end', mission: 'M05', via: 'den', cardsSeen: ['ch1_start'] },
  m07: { name: 'tx_m07_end', mission: 'M07', via: 'next', last: 'm07_home', cut: 1, cardsSeen: ['ch1_start'] },
  chapter: { name: 'tx_chapter_m10', mission: 'M10', via: 'next', last: 'm10_cook', cut: 3, cardsSeen: ['ch1_start'] },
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
    rows.push({ case: k, ticks: q.ticks, longestBlackMs: q.longestBlackMs, frozenMs: q.frozenMs, sheets: q.sheets, phases: q.phases });
    for (const p of q.problems) problems.push(`${c.name}: ${p}`);
  }
  if (problems.length) return { ok: false, reason: problems[0], log, summary: { rows, problems } };
  return { ok: true, log, summary: { rows } };
} catch (e) {
  if (rec) await stopRec('tx_error').catch(() => null);
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary: { rows } };
}
