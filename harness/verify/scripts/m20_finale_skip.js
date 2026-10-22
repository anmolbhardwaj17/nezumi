// M20 "The Ambush" ending (P3-036): skipping the Chapter 2 finale still awards. Page-side: the body of an async function.
// The scenario starts M20 at cp_alley (the arcade's back landing, the thief ahead in the flooded alley). Staging only: the
// alley beat is forced done (debug.mission('complete'): the chase is the bot run's job) and Haru is put on the alley drain
// (debug.respawn: the walk against the flood is the bot run's job), which takes the gated link down into the storm drains.
// On the landing the grate is reached and the finale (CH2_end) plays on m20_end; it is skipped by holding confirm as a
// player would (debug.input ui_confirm, about a second), which jumps to the two chapter cards; a press skips each card.
// Checks: the cutscene played on m20_end in the storm drains with the staged thief, the skip (cutscene:end skipped), both
// cards shown (Chapter 2 complete, Chapter 3 start, marked seen in the save), the mission complete, the results and the save
// read back: 50 cheese or more paid, M20 done, the fedora listed as unlocked; the region's staging reset (no Gonzo, no thief, the cutscene lights off).
// Shots m20_finale_skip_s1 (the first shot), m20_finale_skip_card, m20_finale_skip_results.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const cut = () => D.ui('state').cutscene;
const save = () => D.mission('save');
const ctx = () => `${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? cut().shot : 'none'} | ${D.ui('state').screen}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });

try {
  const m0 = M();
  if (m0.id !== 'M20' || m0.checkpoint !== 'cp_alley') return fail(`not M20 at cp_alley: ${m0.id} ${m0.checkpoint}`);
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
  await until('the first shot', () => cut().shot === 'CH2_end_s1', 10);
  await S.waitSim(1.3);
  const st = D.region('drainInfo')?.staging;
  note(`staging at s1: ${JSON.stringify(st)}`);
  if (!st || !st.thief) return fail('the thief is not staged in the first shot');
  // P4-038: the chamber's cutscene lights are on from the first shot (the wide shots read too dark without them).
  if (st.light !== 1) return fail(`the chamber's cutscene lights are not on in the first shot: ${JSON.stringify(st.light)}`);
  await S.shot('m20_finale_skip_s1');

  // Skip: hold confirm (a press held from before must be let go first). It jumps to the chapter cards.
  D.input('ui_confirm', false);
  await S.frames(2);
  D.input('ui_confirm', true);
  await until('the skip to the cards', () => !cut().playing || cut().skippedToCards, 10);
  D.input('ui_confirm', false);
  const cards = [];
  for (let i = 0; i < 2; i++) {
    await until(`card ${i + 1}`, () => D.ui('state').screen === 'chapterCard', 10, { paused: true, wallMs: 20000 });
    cards.push(JSON.stringify(D.ui('state').chapterCard ?? null));
    if (i === 0) await S.shot('m20_finale_skip_card');
    // A press skips the card (let go first, so it counts as a new press).
    await S.frames(20);
    D.input('ui_confirm', true);
    await S.frames(3);
    D.input('ui_confirm', false);
    await until(`card ${i + 1} gone`, () => D.ui('state').screen !== 'chapterCard', 10, { paused: true, wallMs: 20000 });
  }
  note(`cards: ${cards.join(' | ')}`);
  const end = since().filter((e) => e.type === 'cutscene:end');
  note(`cutscene:end ${JSON.stringify(end.map((e) => e.data))}`);
  if (end.length !== 1 || end[0].data.id !== 'CH2_end' || end[0].data.skipped !== true) return fail('the finale did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 10);
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  const s1 = save();
  const unlocked = M().results?.unlocked ?? [];
  const got = { cheese: (s1.cheese ?? 0) - before.cheese, m20: s1.missions?.M20 ?? null, unlocked, cards: s1.cardsSeen ?? [] };
  note(`after: ${JSON.stringify(got)}`);
  if (!got.m20 || got.m20.completed !== true) return fail(`the save has no M20 completion: ${JSON.stringify(got.m20)}`);
  if (got.cheese < 50) return fail(`the run paid ${got.cheese} cheese, not the 50 of the reward`);
  if (!unlocked.some((n) => /fedora/i.test(n))) return fail(`the results do not list the fedora as unlocked: ${JSON.stringify(unlocked)}`);
  for (const k of ['ch2_complete', 'ch3_start']) if (!got.cards.includes(k)) return fail(`card ${k} not marked seen: ${JSON.stringify(got.cards)}`);
  const after = D.region('drainInfo')?.staging;
  if (after && (after.gonzo || after.thief || after.light !== 0)) return fail(`the staging is not reset: ${JSON.stringify(after)}`);
  await S.shot('m20_finale_skip_results');
  return { ok: true, log, summary: { got, end: end[0].data } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('ui_confirm', false);
}
