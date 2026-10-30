// M30 "White on the Rooftops" ending (P4-035): skipping the Chapter 3 finale still awards, and its chapter cards come after
// the results. Page-side: the body of an async function. The scenario starts M30 at cp_sign (phase 3, at the catwalk leg's
// foot). Staging only: the save holds Chapters 1 to 3 done but M30 (so its results finish the chapter) and
// Haru is put on the sign's top by the clamp (debug.respawn('neon_sign'): the climb is the bot run's job), which starts the
// lure. The rat then acts by input only: it waits on the sign for the white cat to crouch in the bay under it and gnaws the
// stay (debug.input gnaw held): the sign comes down on him (shiro_trapped), and once it has settled and Haru stands still the
// finale CH3_end plays on m30_end. Its first shot is the payoff (the tilted sign, the white cat staged crouched under it);
// it is skipped by holding confirm as a player would (debug.input ui_confirm). CH3_end has `cardsAfterResults`: the skip ends
// the cutscene (no chapter card inside it), then the end beat and the results; the results offer Next (M31 is built since
// P5-010), and Back to den (keyboard) shows Chapter 3 complete only (Enter skips it), then the loading screen into the den:
// the Chapter 4 card is left for M31's first start (`startCardDue`).
// Checks: the trap, the cutscene on m30_end with no card shots and the white cat staged in its first shot, the skip
// (cutscene:end skipped), no card before the results, the mission complete, the save read back: 60 cheese or more paid, M30
// done, the rank made_rat, M30's rewards applied, the Mini Haori listed as unlocked on the results; the sign still down after
// the cutscene (it came down in play); after Back to den the phases run results > card > loading, both cards in order and
// skipped by Enter, marked seen, and the den hub playable.
// Shots m30_finale_skip_s1 (the payoff), m30_finale_skip_results, m30_finale_skip_card (Chapter 3 complete),
// (P5-010: no Chapter 4 card on the den path since M31 is built).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const save = () => D.mission('save');
const sh = () => (D.region('shiro').hunters || []).find((h) => h.id === 'shiro') || null;
const walker = () => (D.region('catWalker', { id: 'shiro' }) || [])[0] || null;
const ctx = () => `${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? cut().shot : 'none'} | ${ui().screen} | cat ${JSON.stringify(sh() ? { state: sh().state, spot: sh().spot, atSpot: sh().atSpot, pos: sh().pos } : walker() && walker().pos)}`;
const fail = (reason) => ({ ok: false, reason: `${reason} (${ctx()})`, log });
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
// The core missions of Chapters 1 to 3 before M30 (docs/CORE_30.md).
const DONE_BEFORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28'];
let sampling = false;

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  const m0 = M();
  if (m0.id !== 'M30' || m0.checkpoint !== 'cp_sign') return fail(`not M30 at cp_sign: ${m0.id} ${m0.checkpoint}`);
  D.ui('den', { save: { completed: DONE_BEFORE, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start'] } });
  const s0 = save();
  const before = { cheese: s0.cheese ?? 0, m30: s0.missions?.M30?.completed === true, rank: s0.rank, cards: [...(s0.cardsSeen ?? [])] };
  note(`before: ${JSON.stringify(before)}, objective ${m0.objective?.id}`);
  if (before.m30) return fail('the save already holds M30 before the run');
  if (before.rank === 'made_rat') return fail('the save already has the rank made_rat');
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);
  const raised = (type) => since().some((e) => e.type === 'mission:event' && e.data.type === type);

  // Staged: on the sign's top by the clamp; the lure starts. Then input only: wait for him in the bay, gnaw the stay.
  if (!D.respawn('neon_sign')) return fail('no neon_sign anchor');
  await until('the lure', () => M().objective?.id === 'm30_lure', 6);
  await until('the white cat crouched in the bay under the sign', () => sh() && sh().spot === 'm30_bay' && sh().atSpot === true, 45);
  note(`in the bay: ${JSON.stringify(sh().pos)}`);
  D.input('gnaw', true);
  await until('the stay parts', () => D.region('rooftopsNeon').cut === true, 8);
  D.input('gnaw', false);
  await until('the trap', () => raised('shiro_trapped'), 4);
  if (raised('sign_early')) return fail('the sign came down early');
  await until('the finale', () => cut().playing && cut().id === 'CH3_end', 12, { wallMs: 60000 });
  if (M().objective?.id !== 'm30_end') return fail(`the finale plays on objective ${M().objective?.id}, not m30_end`);
  const tl = cut().timeline || [];
  if (tl.some((s) => s.card)) return fail(`the finale still holds chapter cards: ${JSON.stringify(tl.map((s) => s.id))}`);
  await until('the first shot', () => cut().shot === 'CH3_end_s1', 10);
  await S.waitSim(2.5);
  const w1 = walker();
  const n1 = D.region('rooftopsNeon');
  note(`s1: cat ${JSON.stringify(w1 && { pos: w1.pos, mode: w1.mode, pin: w1.pin })}, sign ${JSON.stringify({ cut: n1.cut, down: n1.down, poseDeg: n1.poseDeg })}, haru ${JSON.stringify(D.state().player.pos)}`);
  if (!w1 || w1.mode !== 'crouch') return fail(`the white cat is not crouched under the sign in the first shot: ${JSON.stringify(w1)}`);
  if (Math.hypot(w1.pos[0] - 35.6, w1.pos[2] - 1.86) > 0.3) return fail(`the white cat is not in the bay in the first shot: ${JSON.stringify(w1.pos)}`);
  if (!n1.down || Math.abs(n1.poseDeg - 30) > 2) return fail(`the sign is not tilted in the first shot: ${JSON.stringify(n1)}`);
  await S.shot('m30_finale_skip_s1');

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
  if (end.length !== 1 || end[0].data.id !== 'CH3_end' || end[0].data.skipped !== true) return fail('the finale did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 10);
  const n2 = D.region('rooftopsNeon');
  if (!n2.down) return fail(`the sign came back up at the cutscene's end: ${JSON.stringify(n2)}`);
  await reach('the results', () => ui().screen === 'results', 15000);
  if (phases.includes('card')) return fail(`a chapter card came before the results: ${phases.join(' > ')}`);
  const s1 = save();
  const unlocked = M().results?.unlocked ?? [];
  const got = { cheese: (s1.cheese ?? 0) - before.cheese, m30: s1.missions?.M30 ?? null, rank: s1.rank, rewardsApplied: (s1.rewardsApplied ?? []).includes('M30'), owned: s1.cosmetics?.owned ?? [], unlocked };
  note(`after: ${JSON.stringify(got)}`);
  if (!got.m30 || got.m30.completed !== true) return fail(`the save has no M30 completion: ${JSON.stringify(got.m30)}`);
  if (got.cheese < 60) return fail(`the run paid ${got.cheese} cheese, not the 60 of the reward`);
  if (got.rank !== 'made_rat') return fail(`the save's rank is ${got.rank}, not made_rat`);
  if (!got.rewardsApplied) return fail("M30's rewards were not applied");
  if (!unlocked.some((n) => /haori/i.test(n))) return fail(`the results do not list the Mini Haori as unlocked: ${JSON.stringify(unlocked)}`);
  if ((s1.cardsSeen ?? []).includes('ch3_complete')) return fail('Chapter 3 complete was marked seen before the results were left');
  await S.uiIdle('the results to draw in');
  await S.shot('m30_finale_skip_results');

  // P5-010: Next is M31 (built); Back to den, by keyboard like a player.
  const r = ui().results;
  const next = (r.items || []).find((it) => it.id === 'next');
  note(`results rows ${JSON.stringify((r.items || []).map((it) => `${it.id}${it.disabled ? ' (off)' : ''}`))}`);
  if (!next || next.disabled) return fail('the results offer no Next after M30, but M31 is built');
  const at = (id) => r.items.findIndex((it) => it.id === id);
  if (at('den') < 0) return fail(`no Back to den row: ${JSON.stringify(r.items)}`);
  for (let i = 0; i < 6 && ui().results.focus !== 'den'; i++) await S.key(at('den') > at(ui().results.focus) ? 'ArrowDown' : 'ArrowUp');
  if (ui().results.focus !== 'den') return fail(`results focus ${ui().results.focus}, wanted den`);
  const cc = () => ui().chapterCard || {};
  const hist0 = (cc().history || []).length;
  await S.key('Enter');
  for (let i = 1; i <= 1; i++) {
    await reach(`chapter card ${i}`, () => cc().visible && (cc().history || []).length - hist0 === i - 1 && cc().phase === 'hold', 30000);
    note(`card ${i}: ${JSON.stringify({ chapter: cc().chapter, kind: cc().kind })}`);
    // P5-050: the card's hold stands still through the shot and the short minimum (a shot under load outlasts the hold).
    D.ui('chapterCardHold', { on: true });
    try {
      await S.shot('m30_finale_skip_card');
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
  await reach('the den hub playable', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 90000);
  sampling = false;
  const shown = (cc().history || []).slice(hist0).map((h) => ({ chapter: h.chapter, kind: h.kind, skipped: h.skipped }));
  note(`phases ${phases.join(' > ')}; cards ${JSON.stringify(shown)}`);
  const wantCards = '3:complete';
  if (shown.map((h) => `${h.chapter}:${h.kind}`).join(',') !== wantCards) return fail(`chapter cards after the results ${JSON.stringify(shown)}, wanted ${wantCards}`);
  if (!shown.every((h) => h.skipped)) return fail(`Enter did not skip every card: ${JSON.stringify(shown)}`);
  const order = ['results', 'card', 'loading'];
  let k = 0;
  for (const p of phases.slice(phases.indexOf('results'))) if (p === order[k]) k++;
  if (k !== order.length) return fail(`phases ${phases.join(' > ')} do not run ${order.join(' > ')}`);
  const cards = save().cardsSeen ?? [];
  if (!cards.includes('ch3_complete')) return fail(`card ch3_complete not marked seen: ${JSON.stringify(cards)}`);
  if (cards.includes('ch4_start')) return fail(`the Chapter 4 card was marked seen on the den path (it belongs to M31's first start): ${JSON.stringify(cards)}`);
  return { ok: true, log, summary: { got: { cheese: got.cheese, m30: got.m30, rank: got.rank, unlocked }, end: end[0].data, phases, cards: shown } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  sampling = false;
  D.input('ui_confirm', false);
  D.input('gnaw', false);
}
