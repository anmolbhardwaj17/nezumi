// M16 "White Vans" ending (P3-032): skipping the den scene still awards. Page-side: the body of an async function.
// The scenario starts M16 at cp_den (the den, the pups behind Haru at the culvert). Staging only, no movement: the home
// beat is forced done (debug.mission('complete'): the walk home is the bot run's job), the home talk is skipped line by
// line (debug.mission('skipDialogue')), then the flood cutscene (M16_flood) is skipped by holding confirm as a player
// would (debug.input ui_confirm, about a second). Checks: the cutscene started on the m16_flood objective with the den's
// own sleepers hidden and the cast's four pups in the nest, the flood and onigiri events, the skip (cutscene:end skipped),
// the mission complete, and the save read back: M16 done (the knit scarf is sold in Obaa Miso's shop from now on, listed as
// unlocked on the results) and the Onigiri Bite taught (in the save's dishes), the den's
// sleepers shown again. Shots m16_flood_skip_s1 (the scene's first shot), m16_flood_skip_results.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const cut = () => D.ui('state').cutscene;
const save = () => D.mission('save');
const ctx = () => `${M().status} ${M().objective?.id} | cut ${cut().playing ? cut().shot : 'none'}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });

try {
  const m0 = M();
  if (m0.id !== 'M16' || m0.checkpoint !== 'cp_den') return fail(`not M16 at cp_den: ${m0.id} ${m0.checkpoint}`);
  const s0 = save();
  const had = { m16: s0.missions?.M16?.completed === true, onigiri: (s0.dishes ?? []).includes('onigiri_bite') };
  note(`before: M16 done ${had.m16}, onigiri taught ${had.onigiri}, objective ${m0.objective?.id}`);
  if (had.m16 || had.onigiri) return fail('the save already holds M16 and its rewards before the run');
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);

  await until('the home objective', () => M().objective?.id === 'm16_home', 10);
  D.mission('complete', { id: 'm16_home' });
  // The home talk (Kobu's "Are they safe?", Ginko's "Otsukare"), skipped line by line.
  await until('the home talk', () => M().objective?.id === 'm16_end' || M().objective?.id === 'm16_flood', 10);
  await until('the flood scene', () => {
    if (!cut().playing) D.mission('skipDialogue');
    return cut().playing && cut().id === 'M16_flood';
  }, 40);
  if (M().objective?.id !== 'm16_flood') return fail(`the cutscene plays on objective ${M().objective?.id}, not m16_flood`);
  await until('the first shot', () => cut().shot === 'M16_flood_s1', 5);
  await S.waitSim(1.2);
  const cast = cut().cast;
  note(`cast: ${JSON.stringify({ rats: cast.rats.map((r) => r.who), pups: cast.pups.map((p) => p.who), hidden: cast.hidden })}`);
  if (!cast.hidden.includes('pups')) return fail('the den\'s own sleeping pups are not hidden for the scene');
  if (cast.pups.length !== 4) return fail(`the scene has ${cast.pups.length} pups in the nest, not 4`);
  if (!cast.rats.some((r) => r.who === 'tetsu')) return fail('no Tetsu in the scene');
  const flood = since().find((e) => e.type === 'den_flood_scene');
  const onigiri = since().find((e) => e.type === 'onigiri_unlocked');
  if (!flood || !onigiri) return fail(`missing events: den_flood_scene ${!!flood}, onigiri_unlocked ${!!onigiri}`);
  await S.shot('m16_flood_skip_s1');

  // Skip: hold confirm (a press held from before must be let go first).
  D.input('ui_confirm', false);
  await S.frames(2);
  D.input('ui_confirm', true);
  await until('the skip', () => !cut().playing, 10);
  D.input('ui_confirm', false);
  const end = since().filter((e) => e.type === 'cutscene:end');
  note(`cutscene:end ${JSON.stringify(end.map((e) => e.data))}`);
  if (end.length !== 1 || end[0].data.id !== 'M16_flood' || end[0].data.skipped !== true) return fail('the flood scene did not end skipped');
  await until('the mission complete', () => M().status === 'complete', 10);
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  // The knit scarf is a shop cosmetic (items.json cost 45, unlock M16): unlocked means Obaa Miso sells it from now on,
  // which the shop reads from the save's M16 completion (src/meta/shop.ts); bought, it would be owned. The Onigiri Bite is
  // a recipe: taught means it is in the save's dishes.
  const s1 = save();
  const unlockedNames = M().results?.unlocked ?? [];
  const got = { m16: s1.missions?.M16 ?? null, onigiri: (s1.dishes ?? []).includes('onigiri_bite'), resultsUnlocked: unlockedNames };
  note(`after: ${JSON.stringify(got)}; owned ${JSON.stringify(s1.cosmetics?.owned)}, dishes ${JSON.stringify(s1.dishes)}`);
  if (!got.m16 || got.m16.completed !== true) return fail(`the save has no M16 completion (the scarf's shop unlock): ${JSON.stringify(got.m16)}`);
  if (!unlockedNames.some((n) => /scarf/i.test(n))) return fail(`the results do not list the knit scarf as unlocked: ${JSON.stringify(unlockedNames)}`);
  if (!got.onigiri) return fail('skipping the scene did not teach the Onigiri Bite (onigiri_bite)');
  if (!unlockedNames.some((n) => /onigiri/i.test(n))) return fail(`the results do not list the Onigiri Bite: ${JSON.stringify(unlockedNames)}`);
  if (cut().cast.hidden.length !== 0 || cut().cast.pups.length !== 0) return fail(`the cast is not cleared: ${JSON.stringify(cut().cast)}`);
  await S.shot('m16_flood_skip_results');
  return { ok: true, log, summary: { got, end: end[0].data } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('ui_confirm', false);
}
