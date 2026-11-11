// M20 "The Ambush" ending (P3-036, P4-094): skipping the Chapter 2 finale still awards, and its chapter cards come after the
// results. Page-side: the body of an async function. The scenario starts M20 at cp_alley (the arcade's back landing, the
// thief ahead in the flooded alley). Staging only: the save holds Chapters 1 and 2 done but M20 (so its results finish the
// chapter), the alley beat is forced done (debug.mission('complete'): the chase is the bot run's job) and Haru is put on the
// alley drain (debug.respawn: the walk against the flood is the bot run's job), which takes the gated link down into the
// storm drains. On the landing the grate is reached and the finale (CH2_end) plays on m20_end; it is skipped by holding
// confirm as a player would (debug.input ui_confirm, about a second). P4-094: CH2_end has `cardsAfterResults`, so the skip
// ends the cutscene (no chapter card inside it), then the end beat and the results; Next on the results (keyboard) shows
// Chapter 2 complete (Enter skips it), then the loading screen into M22 naming Chapter 3 (P7-175: no Chapter 3 card).
// Checks: the cutscene played on m20_end in the storm drains with the staged thief, the skip (cutscene:end skipped), no card
// before the results, the mission complete, the results and the save read back: 50 cheese or more paid, M20 done, the fedora
// listed as unlocked; the region's staging reset (no Gonzo, no thief, the cutscene lights off); after Next the phases run
// results > card > loading, the one card shown and skipped by Enter, marked seen in the save, and M22 starts.
// Shots m20_finale_skip_s1 (the first shot), m20_finale_skip_results, m20_finale_skip_card (Chapter 2 complete).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const save = () => D.mission('save');
const ctx = () => `${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? cut().shot : 'none'} | ${ui().screen}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
/** Waits on the wall clock, a frame at a time (the results, cards and loads pause the sim). */
const reach = async (what, done, wallMs = 30000) => {
  const w0 = performance.now();
  for (;;) {
    if (done()) return;
    if (performance.now() - w0 > wallMs) throw new Error(`no ${what} after ${Math.round(wallMs / 1000)} s: ${ctx()} | transition ${JSON.stringify(D.ui('transition'))}`);
    await S.frames(1);
  }
};
const wallWait = (ms) => new Promise((r) => setTimeout(r, ms));
// The core missions of Chapters 1 and 2 before M20 (docs/CORE_30.md).
const DONE_BEFORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18'];
let sampling = false;

try {
  const m0 = M();
  if (m0.id !== 'M20' || m0.checkpoint !== 'cp_alley') return fail(`not M20 at cp_alley: ${m0.id} ${m0.checkpoint}`);
  D.ui('den', { save: { completed: DONE_BEFORE, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start'] } });
  const s0 = save();
  const before = { cheese: s0.cheese ?? 0, m20: s0.missions?.M20?.completed === true, cards: [...(s0.cardsSeen ?? [])] };
  note(`before: ${JSON.stringify(before)}, objective ${m0.objective?.id}`);
  if (before.m20) return fail('the save already holds M20 before the run');
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);

  await until('the alley objective', () => M().objective?.id === 'm20_alley', 10);
  D.mission('complete', { id: 'm20_alley' });
  await until('the drain objective', () => M().objective?.id === 'm20_drain', 10);
  // Onto the alley's drain: the link (open once he dived) takes Haru down into the storm drains.
  D.respawn('drain_entrance');
  await until('the storm drains', () => D.state().region === 'storm_drains', 30, { wallMs: 60000 });
  await until('the finale', () => cut().playing && cut().id === 'CH2_end', 20, { wallMs: 60000 });
  if (M().objective?.id !== 'm20_end') return fail(`the finale plays on objective ${M().objective?.id}, not m20_end`);
  // P4-094: played as the last objective the finale leaves its trailing card shots out.
  const tl = cut().timeline || [];
  if (tl.some((s) => s.card)) return fail(`the finale still holds chapter cards: ${JSON.stringify(tl.map((s) => s.id))}`);
  await until('the first shot', () => cut().shot === 'CH2_end_s1', 10);
  await S.waitSim(1.3);
  const st = D.region('drainInfo')?.staging;
  note(`staging at s1: ${JSON.stringify(st)}`);
  if (!st || !st.thief) return fail('the thief is not staged in the first shot');
  // P4-038: the chamber's cutscene lights are on from the first shot (the wide shots read too dark without them).
  if (st.light !== 1) return fail(`the chamber's cutscene lights are not on in the first shot: ${JSON.stringify(st.light)}`);
  await S.shot('m20_finale_skip_s1');

  // Phases every frame from the skip on (`ui('transition')`): no card may come before the results.
  const phases = [];
  sampling = true;
  const sample = () => {
    if (!sampling) return;
    const p = D.ui('transition')?.phase ?? 'play';
    if (phases[phases.length - 1] !== p) phases.push(p);
    requestAnimationFrame(sample);
  };
  sample();

  // Skip: hold confirm (a press held from before must be let go first). The cutscene ends.
  D.input('ui_confirm', false);
  await S.frames(2);
  D.input('ui_confirm', true);
  await until('the skip', () => !cut().playing, 10);
  D.input('ui_confirm', false);
  const end = since().filter((e) => e.type === 'cutscene:end');
  note(`cutscene:end ${JSON.stringify(end.map((e) => e.data))}`);
  if (end.length !== 1 || end[0].data.id !== 'CH2_end' || end[0].data.skipped !== true) return fail('the finale did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 10);
  await reach('the results', () => ui().screen === 'results', 15000);
  if (phases.includes('card')) return fail(`a chapter card came before the results: ${phases.join(' > ')}`);
  const s1 = save();
  const unlocked = M().results?.unlocked ?? [];
  const got = { cheese: (s1.cheese ?? 0) - before.cheese, m20: s1.missions?.M20 ?? null, unlocked };
  note(`after: ${JSON.stringify(got)}`);
  if (!got.m20 || got.m20.completed !== true) return fail(`the save has no M20 completion: ${JSON.stringify(got.m20)}`);
  if (got.cheese < 50) return fail(`the run paid ${got.cheese} cheese, not the 50 of the reward`);
  if (!unlocked.some((n) => /fedora/i.test(n))) return fail(`the results do not list the fedora as unlocked: ${JSON.stringify(unlocked)}`);
  if ((s1.cardsSeen ?? []).includes('ch2_complete')) return fail('Chapter 2 complete was marked seen before the results were left');
  const after = D.region('drainInfo')?.staging;
  if (after && (after.gonzo || after.thief || after.light !== 0)) return fail(`the staging is not reset: ${JSON.stringify(after)}`);
  await S.uiIdle('the results to draw in');
  await S.shot('m20_finale_skip_results');

  // Next on the results, by keyboard like a player.
  const r = ui().results;
  const next = (r.items || []).find((it) => it.id === 'next');
  if (!next || next.disabled) return fail(`no Next row on the results: ${JSON.stringify(r.items)}`);
  for (let i = 0; i < 6 && ui().results.focus !== 'next'; i++) {
    const at = (id) => r.items.findIndex((it) => it.id === id);
    await S.key(at('next') > at(ui().results.focus) ? 'ArrowDown' : 'ArrowUp');
  }
  if (ui().results.focus !== 'next') return fail(`results focus ${ui().results.focus}, wanted next`);
  const cc = () => ui().chapterCard || {};
  const hist0 = (cc().history || []).length;
  await S.key('Enter');
  // P7-175: one card (Chapter 2 complete); the Chapter 3 start is merged into M22's loading screen.
  for (let i = 1; i <= 1; i++) {
    await reach(`chapter card ${i}`, () => cc().visible && (cc().history || []).length - hist0 === i - 1 && cc().phase === 'hold', 30000);
    note(`card ${i}: ${JSON.stringify({ chapter: cc().chapter, kind: cc().kind })}`);
    // P5-050: the card's hold stands still through the shot and the short minimum (a shot under load outlasts the hold).
    D.ui('chapterCardHold', { on: true });
    try {
      if (i === 1) await S.shot('m20_finale_skip_card');
      // Enter skips a card after its short minimum.
      await wallWait(600);
    } finally {
      D.ui('chapterCardHold', { on: false });
    }
    // P5-050: judged by the card's own leave stamp and frame (S.cardSkip), not this script's frame waits around the press.
    const sk = await S.cardSkip(200);
    note(`Enter on card ${i}: ${sk.how || sk.reason}`);
    if (!sk.ok) return fail(`chapter card ${i}: ${sk.reason}`);
  }
  await reach('M22 playable', () => M().status === 'running' && M().id === 'M22' && ui().screen === 'play' && !ui().loading.visible, 90000);
  sampling = false;
  const shown = (cc().history || []).slice(hist0).map((h) => ({ chapter: h.chapter, kind: h.kind, skipped: h.skipped }));
  note(`phases ${phases.join(' > ')}; cards ${JSON.stringify(shown)}`);
  const wantCards = '2:complete';
  if (shown.map((h) => `${h.chapter}:${h.kind}`).join(',') !== wantCards) return fail(`chapter cards after the results ${JSON.stringify(shown)}, wanted ${wantCards}`);
  if (!shown.every((h) => h.skipped)) return fail(`Enter did not skip every card: ${JSON.stringify(shown)}`);
  const order = ['results', 'card', 'loading'];
  let k = 0;
  for (const p of phases.slice(phases.indexOf('results'))) if (p === order[k]) k++;
  if (k !== order.length) return fail(`phases ${phases.join(' > ')} do not run ${order.join(' > ')}`);
  const cards = save().cardsSeen ?? [];
  for (const key of ['ch2_complete', 'ch3_start']) if (!cards.includes(key)) return fail(`card ${key} not marked seen: ${JSON.stringify(cards)}`);
  return { ok: true, log, summary: { got, end: end[0].data, phases, cards: shown } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  sampling = false;
  D.input('ui_confirm', false);
}
