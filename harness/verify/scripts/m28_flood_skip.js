// M28 "Flood Night" ending (P4-033): skipping the flood scene still awards. Page-side: the body of an async function.
// The scenario starts M28 at cp_drain (young Tetsu on the shrine dais, the last pup about to be swept into the water).
// Staging only: the flood clock and the last pup are forced done (debug.mission('complete'): the swim and the delivery are
// the bot run's job), so the flood scene (M28_flood) plays on m28_end. It is watched into the back alley (the den grate
// shot, then the dogcatcher's van across the mouth and the kitten in his basket: the alley's staging), then skipped there by
// holding confirm as a player would. Checks: the scene played on m28_end, the alley loaded inside the mission in the past
// era with the van parked and the kitten staged, the skip (cutscene:end skipped), the mission complete, the results and the
// save read back: 40 cheese or more paid, M28 done; the alley's staging reset (no van, no kitten, the basket home).
// Shots m28_flood_skip_alley (the basket shot before the skip), m28_flood_skip_results.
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
  if (m0.id !== 'M28' || m0.checkpoint !== 'cp_drain') return fail(`not M28 at cp_drain: ${m0.id} ${m0.checkpoint}`);
  const s0 = save();
  const before = { cheese: s0.cheese ?? 0, m28: s0.missions?.M28?.completed === true };
  note(`before: ${JSON.stringify(before)}, objective ${m0.objective?.id}`);
  if (before.m28) return fail('the save already holds M28 before the run');
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);

  await until('the last pup objective', () => M().objective?.id === 'm28_last', 10);
  D.mission('complete', { id: 'm28_flood' });
  D.mission('complete', { id: 'm28_last' });
  await until('the flood scene', () => cut().playing && cut().id === 'M28_flood', 30, { wallMs: 60000 });
  if (M().objective?.id !== 'm28_end') return fail(`the flood scene plays on objective ${M().objective?.id}, not m28_end`);
  await until('the basket shot in the alley', () => cut().shot === 'M28_flood_s3' && D.state().region === 'back_alley', 30, { wallMs: 60000 });
  await S.waitSim(1.6);
  const era = D.region('eraInfo')?.era;
  const st = D.region('floodNight');
  const player = D.state().player?.variant;
  note(`alley: era ${era}, staging ${JSON.stringify(st)}, player ${player}`);
  if (era !== 'past') return fail(`the flood scene's alley is not the past era: ${era}`);
  if (!st || st.van !== 'park' || st.kitten !== 'mew') return fail(`the van is not parked or the kitten not staged: ${JSON.stringify(st)}`);
  if (M().status !== 'running') return fail(`the mission is not running in the alley: ${M().status}`);
  await S.shot('m28_flood_skip_alley');

  // Skip: hold confirm (a press held from before must be let go first).
  D.input('ui_confirm', false);
  await S.frames(2);
  D.input('ui_confirm', true);
  await until('the skip', () => !cut().playing, 10);
  D.input('ui_confirm', false);
  const end = since().filter((e) => e.type === 'cutscene:end');
  note(`cutscene:end ${JSON.stringify(end.map((e) => e.data))}`);
  if (end.length !== 1 || end[0].data.id !== 'M28_flood' || end[0].data.skipped !== true) return fail('the flood scene did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 10);
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  const s1 = save();
  const got = { cheese: (s1.cheese ?? 0) - before.cheese, m28: s1.missions?.M28 ?? null };
  note(`after: ${JSON.stringify(got)}`);
  if (!got.m28 || got.m28.completed !== true) return fail(`the save has no M28 completion: ${JSON.stringify(got.m28)}`);
  if (got.cheese < 40) return fail(`the run paid ${got.cheese} cheese, not the 40 of the reward`);
  const after = D.region('floodNight');
  if (after && (after.van !== 'off' || after.kitten !== null || after.basket !== 'home')) return fail(`the alley's staging is not reset: ${JSON.stringify(after)}`);
  await S.shot('m28_flood_skip_results');
  return { ok: true, log, summary: { got, end: end[0].data } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('ui_confirm', false);
}
