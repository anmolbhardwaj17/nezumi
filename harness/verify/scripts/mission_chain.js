// P4-070: finish a mission, then continue into the next place, over and over, with no hang. Page-side: the body of an async
// function. For each of M10 (Chapter 1's last), M20 (Chapter 2's last), M28 and M30 (Chapter 3), `cycles` times (5, or
// window.__chain.cycles): the mission runs to its end (debug: its objectives forced done, the finale skipped: getting
// there), then input only from the results: odd cycles press Next (into the next mission), even cycles Back to den and,
// from Ginko's card, Start (the next mission; M30's next job is not built, so the den is the next place). Each press is
// timed until the next place is playable; every load stage it ran (LoadRecord.stages) must be under 20 s, the load
// watchdog must report nothing, and no promise may be rejected unhandled. The first cycle runs on a fresh save with the
// chapter's earlier missions done, so the chapter cards play (skipped with confirm). `window.__cpuThrottle` (scenario
// step cpuThrottle) widens the wall caps.
// P5-035 (Chapter 4's flow): then, from a debug save with M30 done (Chapter 3's cards seen), into the den and on through
// Chapter 4 by input only: Ginko's card Start (M31, the Chapter 4 card on its start), M31 Next, M33 Back to den and Start,
// M35 Next, M38 Back to den and Start, M40 Back to den (the Chapter 4 complete card, then the Chapter 5 card while M41 is not
// built; Ginko's card has no Start). Each step quotes what the save gained (the unlocks, the pantry) and the card order;
// each card shows once (a replay of M40 to the den shows none). `window.__chain.ch4 = false` leaves this part out.
// P6-041 (Chapter 5's flow): the same chain goes on from M40 to the credits: M41 Next, M43 den and Start, M44 Next, M46 den and
// Start, M49 Next, M50 Back to den: the Chapter 5 complete card, the credits (Enter in the roll), the closing card, the den in
// the post game. Each step quotes what the save gained and what the results listed as unlocked (aviators_gold, silent_bell,
// oath_feast, rank wakagashira), the cards come ch4_complete, ch5_complete (P7-175: the starts are in the loading screens, each
// marked seen once), and a replay of M50
// to the den shows no chapter card again. The detail of the ending is the scenario ending_credits (this part reuses its steps).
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
const CORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38', 'M40'];
/** P5-035: Chapter 4's core jobs in story order, what each gives on its first completion (missions.json reward), the way on. */
const CH4 = [
  { id: 'M31', via: 'next', gives: ['dish eel_skewer', 'ingredient eel_scrap'] },
  { id: 'M33', via: 'den', gives: ['gadget bottlecap_shield'] },
  { id: 'M35', via: 'next', gives: ['gadget magnet_charm'] },
  { id: 'M38', via: 'den', gives: [] },
  { id: 'M40', via: 'den', gives: ['cosmetic foil_tooth'] },
  // P6-041: Chapter 5 (missions.json rewards; `unlocked` is what the results list: aviators_gold is a shop cosmetic, so only listed).
  { id: 'M41', via: 'next', gives: [], unlocked: ['aviators_gold'] },
  { id: 'M43', via: 'den', gives: [] },
  { id: 'M44', via: 'next', gives: [] },
  { id: 'M46', via: 'den', gives: [] },
  { id: 'M49', via: 'next', gives: ['cosmetic silent_bell'], unlocked: ['silent_bell'] },
  { id: 'M50', via: 'ending', gives: ['dish oath_feast', 'rank wakagashira'], unlocked: ['oath_feast'] },
];
const CASES = cfg.missions || ['M10', 'M20', 'M28', 'M30'];
const EVENTS = ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'ch3_intro'];
const r0 = (n) => Math.round(n);

/** Runs the mission to its results: objectives forced done (debug), dialogue and the finale skipped. */
async function finish(id, o = {}) {
  if (!o.running) await D.startMission(id);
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

/** P6-041: Enter in the credits roll (the first roll of a save ignores it during its title's full view, so this is pressed again). */
let creditsEnterAt = 0;
function skipCredits() {
  const c = ui().credits;
  if (c && c.visible && c.phase !== 'out' && performance.now() - creditsEnterAt > 400) {
    creditsEnterAt = performance.now();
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
    skipCredits();
    await S.frames(1);
  }
}

/** What a save holds that a mission's reward adds to (dishes, gadgets, cosmetics, pantry). */
const holdings = (sv) => [
  ...(sv.dishes || []).map((d) => `dish ${d}`),
  ...((sv.gadgets && sv.gadgets.owned) || []).map((g) => `gadget ${g}`),
  ...((sv.cosmetics && sv.cosmetics.owned) || []).map((c) => `cosmetic ${c}`),
  ...Object.keys(sv.ingredients || {}).filter((k) => sv.ingredients[k] > 0).map((k) => `ingredient ${k}`),
  `rank ${sv.rank}`,
];
const cardLog = () => ((ui().chapterCard && ui().chapterCard.history) || []).map((h) => (h.chapter ? `ch${h.chapter}_${h.kind}` : h.card || 'text'));

/** Opens Ginko's card in the den and returns it (title, Start's state); `start` presses Start when it is enabled. */
async function ginkoCard(start) {
  D.ui('den', { card: true });
  await S.until('the briefing card', () => D.ui('den').card.visible, 3, { paused: true, wallMs: 10000 * SLOW });
  await S.uiIdle('the card to draw in');
  const card = D.ui('den').card;
  const st = card.items.find((it) => it.id === 'start');
  const row = { title: card.title, start: st ? (st.disabled ? 'disabled' : 'enabled') : 'none' };
  if (start && st && !st.disabled && card.focus === 'start') {
    await S.key('Enter');
    await reach('the mission from the card playable', () => ms().status === 'running' && ui().screen === 'play' && !ui().loading.visible && !D.ui('den').active, 60000 * SLOW);
  } else {
    await S.key('Escape');
    await S.until('the card to close', () => !D.ui('den').card.visible, 3, { paused: true, wallMs: 10000 * SLOW });
  }
  return row;
}

/** P5-035: Chapter 4 from M30 done to M40 done by input; returns a failure reason or null. */
async function chapter4() {
  const upTo = CORE.slice(0, CORE.indexOf('M30') + 1);
  D.mission('resetSave');
  D.ui('den', { save: { completed: upTo, eventsSeen: [...EVENTS, 'ch4_intro'], cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete'] } });
  const cards0 = cardLog().length;
  await D.ui('den', { enter: true });
  await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 60000 * SLOW);
  const first = await ginkoCard(true);
  const chain = [{ step: 'den, M30 done', card: first, to: ms().id, cards: cardLog().slice(cards0) }];
  note(`ch4: den with M30 done: Ginko's card "${first.title}" (Start ${first.start}) -> ${ms().id}; cards so far ${JSON.stringify(cardLog().slice(cards0))}`);
  if (ms().id !== 'M31') return `ch4: Ginko's card after M30 started ${ms().id}, not M31`;
  for (const [i, c] of CH4.entries()) {
    if (ms().id !== c.id || ms().status !== 'running') return `ch4: expected ${c.id} running, got ${ms().id} ${ms().status}`;
    const had = new Set(holdings(D.mission('save')));
    await finish(c.id, { running: true });
    const sv = D.mission('save');
    const gained = holdings(sv).filter((h) => !had.has(h));
    if (sv.missions[c.id]?.completed !== true) return `ch4: ${c.id} not completed in the save at its results`;
    const missing = c.gives.filter((g) => !gained.includes(g));
    if (missing.length) return `ch4: ${c.id} did not give ${missing.join(', ')} (gained ${JSON.stringify(gained)})`;
    const items = ui().results.items;
    const next = items.find((it) => it.id === 'next');
    const nextLabel = next ? `${next.label}${next.disabled ? ' (disabled)' : ''}` : 'none';
    const want = CH4[i + 1]?.id ?? null;
    const row = { step: `${c.id} done`, gained, results: nextLabel, via: c.via };
    if (c.unlocked) {
      const listed = (ms().results && ms().results.unlocked) || [];
      const words = (x) => String(x).toLowerCase().split(/[^a-z]+/).filter(Boolean);
      const lost = c.unlocked.filter((u) => !listed.some((l) => words(u).every((w) => words(l).includes(w))));
      row.unlocked = listed;
      if (lost.length) return `ch4: ${c.id}'s results do not list ${lost.join(', ')} as unlocked (${JSON.stringify(listed)})`;
    }
    if (c.via === 'next') {
      if (!want || !next || next.disabled) return `ch4: ${c.id}'s results have no Next (${nextLabel})`;
      await press('next');
      await reach(`${want} playable after Next`, () => ms().status === 'running' && ms().id !== c.id && ui().screen === 'play' && !ui().loading.visible, 60000 * SLOW);
    } else if (c.via === 'ending') {
      // The story's last job: no Next; Back to den runs the Chapter 5 complete card, the credits, the closing card, then the den.
      if (next && !next.disabled && !/Coming soon/i.test(next.label)) return `ch4: ${c.id}'s results offer ${nextLabel} after the last job`;
      await press('den');
      await reach('the den hub playable after the ending', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 240000 * SLOW);
    } else {
      if (!want) return `ch4: ${c.id} goes to the den with no job after it`;
      await press('den');
      await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 60000 * SLOW);
      row.card = await ginkoCard(true);
    }
    row.to = want ? ms().id : 'den';
    row.cards = cardLog().slice(cards0);
    chain.push(row);
    note(`ch4: ${c.id} done: gained ${JSON.stringify(gained)}; results Next ${nextLabel}; via ${c.via}${row.card ? `, Ginko's card "${row.card.title}" (Start ${row.card.start})` : ''} -> ${row.to}; cards ${JSON.stringify(row.cards)}`);
    if (want && ms().id !== want) return `ch4: after ${c.id} the story went to ${ms().id}, not ${want}`;
  }
  const order = cardLog().slice(cards0);
  const seen = D.mission('save').cardsSeen || [];
  const once = ['ch4_start', 'ch4_complete', 'ch5_start', 'ch5_complete'].map((k) => `${k} x${seen.filter((x) => x === k).length}`);
  note(`ch5: cards in order ${JSON.stringify(order)}; save cardsSeen ${once.join(', ')}`);
  // P7-175: a chapter start has no card of its own (merged into its first job's loading screen, still marked seen once).
  if (JSON.stringify(order) !== JSON.stringify(['ch4_complete', 'ch5_complete', 'ending_close'])) return `ch5: the cards came ${JSON.stringify(order)}, not ch4_complete, ch5_complete, ending_close`;
  if (once.some((x) => !x.endsWith('x1'))) return `ch5: cards seen ${once.join(', ')}`;
  const sv = D.mission('save');
  const credits = (ui().credits && ui().credits.history) || [];
  note(`ch5: the credits ran ${credits.length} time(s) ${JSON.stringify(credits.map((h) => ({ skipped: h.skipped })))}; save: rank ${sv.rank}, dishes ${JSON.stringify(sv.dishes)}, events ${JSON.stringify((sv.eventsSeen || []).filter((e) => /ending|credits/.test(e)))}`);
  if (credits.length !== 1) return `ch5: the credits ran ${credits.length} times, not once`;
  if (sv.rank !== 'wakagashira' || !(sv.dishes || []).includes('oath_feast')) return `ch5: after the ending the save holds rank ${sv.rank} and dishes ${JSON.stringify(sv.dishes)}`;
  // Shown once: M40 again to the den shows no card, and neither does M50 again (its roll and closing card replay, skippable at once).
  await finish('M40');
  await press('den');
  await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 60000 * SLOW);
  const again40 = cardLog().slice(cards0 + order.length);
  note(`ch5: M40 replayed to the den: cards ${JSON.stringify(again40)}`);
  if (again40.length) return `ch5: a replay of M40 showed ${JSON.stringify(again40)} again`;
  await finish('M50');
  const sv2 = D.mission('save');
  const lost = (ui().results.unlocked || ms().results?.unlocked || []);
  note(`ch5: M50 replayed: results unlocked ${JSON.stringify(lost)}, rank ${sv2.rank}`);
  await press('den');
  await reach('the den hub playable after the replayed ending', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 240000 * SLOW);
  const again50 = cardLog().slice(cards0 + order.length).filter((k) => /^ch\d_/.test(k));
  note(`ch5: M50 replayed to the den: chapter cards ${JSON.stringify(again50)}; cards ${JSON.stringify(cardLog().slice(cards0 + order.length))}`);
  if (again50.length) return `ch5: a replay of M50 showed ${JSON.stringify(again50)} again`;
  const again = cardLog().slice(cards0 + order.length);
  chapter4Rows.push(...chain, { step: 'M40 and M50 replayed', cards: again });
  return null;
}
const chapter4Rows = [];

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
  if (cfg.ch4 !== false) {
    const r = await chapter4();
    if (r) return fail(r);
  }
  const t = D.ui('loadTrouble');
  if (t.troubles.length > troubles0) return fail(`load troubles: ${JSON.stringify(t.troubles.slice(troubles0))}`);
  const worst = rows.reduce((m, r) => Math.max(m, r.worstStageMs), 0);
  const slowest = rows.reduce((m, r) => Math.max(m, r.wallMs), 0);
  note(`${rows.length} continues, cpu throttle ${SLOW}x: no hang, slowest press to playable ${slowest} ms, longest load stage ${worst} ms, unhandled rejections ${rejections.length}`);
  return { ok: true, log, summary: { rows, chapter4: chapter4Rows, worstStageMs: worst, slowestMs: slowest, throttle: SLOW } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e) + (rejections.length ? ` (unhandled rejections: ${JSON.stringify(rejections)})` : ''));
}
