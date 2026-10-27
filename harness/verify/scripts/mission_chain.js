// P4-070: finish a mission, then continue into the next place, over and over, with no hang. Page-side: the body of an async
// function. For each of M10 (Chapter 1's last), M20 (Chapter 2's last), M28 and M30 (Chapter 3), `cycles` times (5, or
// window.__chain.cycles): the mission runs to its end (debug: its objectives forced done, the finale skipped: getting
// there), then input only from the results: odd cycles press Next (into the next mission), even cycles Back to den and,
// from Ginko's card, Start (the next mission; M30's next job is not built, so the den is the next place). Each press is
// timed until the next place is playable; every load stage it ran (LoadRecord.stages) must be under 20 s, the load
// watchdog must report nothing, and no promise may be rejected unhandled. The first cycle runs on a fresh save with the
// chapter's earlier missions done, so the chapter cards play (skipped with confirm). `window.__cpuThrottle` (scenario
// step cpuThrottle) widens the wall caps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const rejections = [];
window.addEventListener('unhandledrejection', (e) => rejections.push(String(e.reason && e.reason.message ? e.reason.message : e.reason)));
const cfg = window.__chain || {};
const CYCLES = cfg.cycles || 5;
const SLOW = Math.max(1, window.__cpuThrottle || 1);
const STAGE_MAX_MS = 20000;
const CORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const CASES = cfg.missions || ['M10', 'M20', 'M28', 'M30'];
const EVENTS = ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'ch3_intro'];
const r0 = (n) => Math.round(n);

/** Runs the mission to its results: objectives forced done (debug), dialogue and the finale skipped. */
async function finish(id) {
  await D.startMission(id);
  await S.until(`${id} running`, () => ms().status === 'running' && ms().id === id, 30, { wallMs: 90000 * SLOW });
  await S.waitSim(0.3);
  let savedAt = null;
  for (let i = 0; i < 600 && ms().status !== 'complete'; i++) {
    const o = ms().objective;
    if (o) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    const c = ui().cutscene;
    if (c && c.playing) {
      // P4-070: the mission is in the save while its finale still plays (a reload or a hang here loses nothing).
      if (savedAt === null) savedAt = { cut: c.id, completed: D.mission('save').missions[id]?.completed === true };
      D.ui('cutscene', { skip: true });
    }
    await S.frames(2);
  }
  if (ms().status !== 'complete') throw new Error(`${id} did not complete (status ${ms().status}, objective ${ms().objective && ms().objective.id})`);
  await S.until('the results screen', () => ui().screen === 'results', 8, { paused: true, wallMs: 30000 * SLOW });
  await S.uiIdle('the results to draw in');
  return savedAt;
}

/** Moves the results focus to `row` and presses Enter (keyboard, like a player). */
async function press(row) {
  for (let i = 0; i < 6 && ui().results.focus !== row; i++) await S.key(ui().results.items.findIndex((it) => it.id === row) > ui().results.items.findIndex((it) => it.id === ui().results.focus) ? 'ArrowDown' : 'ArrowUp');
  if (ui().results.focus !== row) throw new Error(`results focus ${ui().results.focus}, wanted ${row}`);
  await S.key('Enter');
}

/** Skips any chapter card that comes up while waiting (confirm, like a player). */
function skipCard() {
  if (ui().screen === 'chapterCard' && ui().chapterCard.phase === 'hold') {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  }
}

/** Waits (wall clock: menus and loads pause the sim) until `done()`, skipping chapter cards; fails on a stuck panel. */
async function reach(what, done, wallMs) {
  const w0 = performance.now();
  for (;;) {
    if (done()) return r0(performance.now() - w0);
    const t = D.ui('loadTrouble');
    if (t.panel || t.troubles.length > troubles0) throw new Error(`the load watchdog reported ${JSON.stringify(t.troubles.slice(troubles0))} while waiting for ${what}`);
    if (performance.now() - w0 > wallMs) throw new Error(`no ${what} after ${r0(wallMs / 1000)} s: screen ${ui().screen}, loading ${JSON.stringify({ v: ui().loading.visible, stage: ui().loading.stage, watch: t.watch })}, mission ${ms().id} ${ms().status}`);
    skipCard();
    await S.frames(1);
  }
}

let troubles0 = 0;
const rows = [];
try {
  troubles0 = D.ui('loadTrouble').troubles.length;
  for (const id of CASES) {
    const before = CORE.slice(0, CORE.indexOf(id));
    D.mission('resetSave');
    D.ui('den', { save: { completed: before, eventsSeen: EVENTS, cardsSeen: ['ch1_start', 'ch2_start', 'ch3_start'].filter((k) => Number(k[2]) * 10 < Number(id.slice(1)) + 9) } });
    for (let c = 1; c <= CYCLES; c++) {
      const savedAt = await finish(id);
      const sv = D.mission('save');
      if (sv.missions[id]?.completed !== true) return fail(`${id} cycle ${c}: the save does not have ${id} completed at the results`);
      if (savedAt && !savedAt.completed) return fail(`${id} cycle ${c}: the finale ${savedAt.cut} played before ${id} was in the save`);
      const items = ui().results.items;
      const next = items.find((it) => it.id === 'next');
      const nextBuilt = next && !next.disabled && !/Coming soon/i.test(next.label);
      const viaNext = c % 2 === 1 && nextBuilt;
      const t0 = performance.now();
      let target;
      let ms0;
      if (viaNext) {
        target = items.find((it) => it.id === 'next').label.replace(/^Next: /, '');
        await press('next');
        ms0 = await reach(`the next mission (${target}) playable`, () => ms().status === 'running' && ms().id !== id && ui().screen === 'play' && !ui().loading.visible, 60000 * SLOW);
        target = ms().id;
      } else {
        await press('den');
        ms0 = await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 60000 * SLOW);
        target = 'den';
        // From Ginko's card: Start the next job when it is built.
        D.ui('den', { card: true });
        await S.until('the briefing card', () => D.ui('den').card.visible, 3, { paused: true, wallMs: 10000 * SLOW });
        await S.uiIdle('the card to draw in');
        const card = D.ui('den').card;
        const start = card.items.find((it) => it.id === 'start');
        if (start && !start.disabled && card.focus === 'start') {
          await S.key('Enter');
          await reach('the mission from the card playable', () => ms().status === 'running' && ui().screen === 'play' && !ui().loading.visible && !D.ui('den').active, 60000 * SLOW);
          target = `den, then ${ms().id} from Ginko's card`;
          ms0 = r0(performance.now() - t0);
        } else {
          target = `den (next job ${card.title}: ${start ? (start.disabled ? 'coming soon' : `focus ${card.focus}`) : 'no Start'})`;
          await S.key('Escape');
          await S.until('the card to close', () => !D.ui('den').card.visible, 3, { paused: true, wallMs: 10000 * SLOW });
        }
      }
      // The log keeps the last 20 loads: the ones of this continue are those that finished after the press.
      const loads = (ui().loadingLog || []).filter((l) => l.readyAt >= t0 - 1);
      const worst = loads.reduce((m, l) => Math.max(m, ...Object.values(l.stages || {})), 0);
      const row = { mission: id, cycle: c, via: viaNext ? 'next' : 'den', to: target, wallMs: ms0, loads: loads.map((l) => `${l.region} ${l.loadMs} ms ${JSON.stringify(l.stages)}`), worstStageMs: worst };
      rows.push(row);
      note(`${id} #${c} via ${row.via} -> ${target}: playable after ${ms0} ms; loads ${row.loads.join('; ') || 'none'}`);
      if (worst >= STAGE_MAX_MS) return fail(`${id} cycle ${c}: a load stage took ${worst} ms (limit ${STAGE_MAX_MS})`);
      if (rejections.length) return fail(`unhandled rejections: ${JSON.stringify(rejections)}`);
    }
  }
  const t = D.ui('loadTrouble');
  if (t.troubles.length > troubles0) return fail(`load troubles: ${JSON.stringify(t.troubles.slice(troubles0))}`);
  const worst = rows.reduce((m, r) => Math.max(m, r.worstStageMs), 0);
  const slowest = rows.reduce((m, r) => Math.max(m, r.wallMs), 0);
  note(`${rows.length} continues, cpu throttle ${SLOW}x: no hang, slowest press to playable ${slowest} ms, longest load stage ${worst} ms, unhandled rejections ${rejections.length}`);
  return { ok: true, log, summary: { rows, worstStageMs: worst, slowestMs: slowest, throttle: SLOW } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e) + (rejections.length ? ` (unhandled rejections: ${JSON.stringify(rejections)})` : ''));
}
