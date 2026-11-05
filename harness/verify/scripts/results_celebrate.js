// P6-004: the results reveal. Debug only to get to each results screen (real rewards from a real mission end); the reveal
// plays with ui('results', {play: true}), held at each stage for a shot.
// A: M41 (Gold Aviators, a shop cosmetic): rows tick in order, cheese counts up, stamp, For S, the card with the turning Haru.
// B: M02 (a dish) on a fresh save: skip by Enter jumps to the end, the next Enter is Next.
// C: M10 (rank up, a reward only cosmetic, a dish): all the cards; the turning Haru disposes on leaving (no live preview).
// D: reduced motion: the final screen at once, Haru still, one stamp sound.
// E: a click on Next during the reveal acts at once.
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const R = (a) => D.ui('results', a);
const finish = async (id) => {
  await D.startMission(id);
  await S.until(`${id} running`, () => ms().status === 'running' && ms().id === id, 60, { wallMs: 90000 });
  await S.waitSim(0.3);
  for (let i = 0; i < 400 && ms().status !== 'complete'; i++) {
    const o = ms().objective;
    if (o) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    await S.frames(3);
  }
  if (ms().status !== 'complete') throw new Error(`${id}: status ${ms().status}, objective ${ms().objective && ms().objective.id}`);
  S.progress && S.progress(`${id} complete`);
};
const settle = () => new Promise((r) => setTimeout(r, 420));
const shot = async (name) => {
  await settle();
  await window.__shot(name);
};
const sfxCount = (id) => (D.audio('state').oneShots || []).filter((o) => o.id === id).length;
try {
  // ---- A: the whole reveal, cosmetic unlock.
  D.mission('resetSave');
  R({ play: true, holdAt: 'row', reduced: false });
  await finish('M41');
  await S.until('the results (first row)', () => ui().screen === 'results' && R().held, 8, { paused: true, wallMs: 20000 });
  const a0 = R();
  note(`first hold: ${JSON.stringify(a0.log)}`);
  if (!a0.playing) return fail('the reveal is not playing');
  if (a0.rows.filter((r) => r.shown).length !== 1) return fail(`one row should be in: ${JSON.stringify(a0.rows)}`);
  if (a0.stamped) return fail('the grade stamped before the rows');
  const nextEarly = ui().results.items.find((it) => it.id === 'next' || it.id === 'den');
  if (!nextEarly) return fail('no way forward on the card during the reveal');
  await shot('results_celebrate_a_rows');
  R({ holdAt: 'stamp' });
  await S.until('the rows to finish', () => R().held && R().stamped, 20, { paused: true, wallMs: 20000 });
  const a1 = R();
  note(`rows ticked in: ${a1.log.filter((e) => e.kind === 'row').map((e) => `${e.id}@${e.t}`).join(' ')}; cheese ${a1.cheeseShown}, grade ${a1.grade}, For S "${a1.forS}"`);
  const order = a1.log.filter((e) => e.kind === 'row').map((e) => e.id);
  if (order.join() !== a1.rows.map((r) => r.id).join()) return fail(`row order ${order} vs ${a1.rows.map((r) => r.id)}`);
  const gaps = a1.log.filter((e) => e.kind === 'row').map((e) => e.t);
  if (gaps[1] - gaps[0] < 100 || gaps[1] - gaps[0] > 260) return fail(`row step ${gaps[1] - gaps[0]} ms`);
  if (!/^\+\d+$/.test(a1.cheeseShown) || a1.cheeseShown === '+0') return fail(`cheese shown ${a1.cheeseShown}`);
  const ticks = sfxCount('sfx_ui_results_tick');
  const stamps = sfxCount('sfx_ui_results_stamp');
  note(`sounds: ${ticks} ticks, ${stamps} stamp`);
  if (ticks < a1.rows.length || stamps !== 1) return fail(`a click per row and one stamp: ${ticks} ticks, ${stamps} stamps`);
  await window.__shot('results_celebrate_a_stamp_land');
  await shot('results_celebrate_a_stamp');
  if (a1.grade !== 'S') {
    if (a1.forS) {
      R({ holdAt: 'forS' });
      await S.until('the For S line', () => R().forSShown, 20, { paused: true, wallMs: 20000 });
      await shot('results_celebrate_a_fors');
    }
  }
  R({ holdAt: null });
  await S.until('the reveal to end', () => R().done && !R().playing, 20, { paused: true, wallMs: 20000 });
  await S.until('the turning Haru', () => R().preview.current && R().preview.current.frames > 12, 10, { paused: true, wallMs: 20000 });
  const a2 = R();
  note(`cards ${JSON.stringify(a2.cards)}, preview ${JSON.stringify(a2.preview)}`);
  const av = a2.cards.find((c) => c.kind === 'cosmetic');
  if (!av || !/aviators/i.test(av.title)) return fail(`no Gold Aviators card: ${JSON.stringify(a2.cards)}`);
  if (!a2.preview.current.wear.includes('eyes:aviatorsGold')) return fail(`Haru does not wear them: ${JSON.stringify(a2.preview.current)}`);
  const yaw0 = a2.preview.current.yaw;
  await shot('results_celebrate_a_card');
  const yaw1 = R().preview.current.yaw;
  await new Promise((r) => setTimeout(r, 900));
  const yaw2 = R().preview.current.yaw;
  if (Math.max(yaw0, yaw1, yaw2) - Math.min(yaw0, yaw1, yaw2) < 0.02) return fail(`Haru does not turn: ${yaw0} ${yaw1} ${yaw2}`);
  await window.__shot('results_celebrate_a_card_turned');

  // Leaving disposes the preview (the debug start of the next mission closes the card).
  // ---- B: dish unlock, skip by Enter, Next still works.
  D.mission('resetSave');
  R({ play: true, holdAt: 'row' });
  await finish('M02');
  await S.until('the results (B)', () => ui().screen === 'results' && R().held, 8, { paused: true, wallMs: 20000 });
  const liveB = R().preview;
  if (liveB.live !== 0) return fail(`a preview outlived its card: ${JSON.stringify(liveB)}`);
  R({ holdAt: null });
  await S.key('Enter');
  const b1 = R();
  note(`after skip: ${JSON.stringify({ done: b1.done, skipped: b1.skipped, cheese: b1.cheeseShown, stamped: b1.stamped, cards: b1.cards })}`);
  if (!b1.done || !b1.skipped) return fail(`Enter did not skip: ${JSON.stringify(b1)}`);
  if (b1.rows.some((r) => !r.shown) || !b1.stamped || b1.cards.some((c) => !c.shown)) return fail(`the skip left pieces hidden: ${JSON.stringify(b1)}`);
  if (ui().screen !== 'results') return fail('the skip press also acted on the menu');
  const dish = b1.cards.find((c) => c.kind === 'dish');
  if (!dish || !/ramen/i.test(dish.title)) return fail(`no dish card: ${JSON.stringify(b1.cards)}`);
  await shot('results_celebrate_b_dish');
  const t0 = S.clock().t;
  await S.key('Enter');
  await S.until('M04 to start', () => D.events().some((e) => e.type === 'start' && e.t >= t0 && e.data && e.data.id === 'M04'), 30, { paused: true, wallMs: 60000 });
  await S.until('M04 running', () => ms().status === 'running' && ms().id === 'M04', 30, { wallMs: 60000 });
  note('the Enter after the skip was Next');

  // ---- C: rank up, cosmetic and dish cards together; the preview dies with the card.
  D.mission('resetSave');
  R({ play: true });
  await finish('M10');
  await S.until('the results (C)', () => ui().screen === 'results', 8, { paused: true, wallMs: 20000 });
  await S.until('the reveal to end (C)', () => R().done && R().preview.current, 30, { paused: true, wallMs: 30000 });
  const c1 = R();
  note(`M10 cards ${JSON.stringify(c1.cards)}, panel ${JSON.stringify(c1.panel)}, For S "${c1.forS}"`);
  if (!c1.cards.some((c) => c.kind === 'rank' && c.title === 'Courier I')) return fail(`no rank card: ${JSON.stringify(c1.cards)}`);
  if (!c1.cards.some((c) => c.kind === 'cosmetic') || !c1.cards.some((c) => c.kind === 'dish')) return fail(`missing cards: ${JSON.stringify(c1.cards)}`);
  const over = c1.cards.find((c) => c.box[3] > window.innerHeight || c.box[0] < c1.panel[2]);
  if (over) return fail(`a card leaves the screen or sits on the panel: ${JSON.stringify(over)} panel ${c1.panel}`);
  await shot('results_celebrate_c_rank');

  // ---- D: reduced motion.
  D.mission('resetSave');
  R({ play: true, reduced: true });
  await finish('M41');
  await S.until('the results (D)', () => ui().screen === 'results', 8, { paused: true, wallMs: 20000 });
  const d0 = R();
  note(`reduced: ${JSON.stringify({ playing: d0.playing, instant: d0.instant, stamped: d0.stamped, rows: d0.rows.every((r) => r.shown) })}`);
  if (d0.playing || !d0.instant || !d0.stamped || d0.rows.some((r) => !r.shown) || d0.cards.some((c) => !c.shown)) return fail(`reduced motion still animates: ${JSON.stringify(d0)}`);
  await S.until('the still Haru', () => R().preview.current, 10, { paused: true, wallMs: 20000 });
  const yawD = R().preview.current.yaw;
  await shot('results_celebrate_d_reduced');
  const d1 = R();
  if (d1.preview.current.yaw !== yawD || d1.preview.current.frames !== 1) return fail(`Haru moves under reduced motion: ${JSON.stringify(d1.preview.current)}`);
  R({ reduced: null, play: false });
  // Back to den frees the preview (the mouse, at once: a click on a row needs no skip).
  const den = document.querySelector('.variant-results .menu-row[data-id="den"]');
  if (!den) return fail('no Back to den row');
  den.click();
  await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const end = R();
  note(`after leaving: ${JSON.stringify(end.preview)}`);
  if (end.preview.live !== 0 || end.preview.built < 3) return fail(`preview leak: ${JSON.stringify(end.preview)}`);

  // ---- E: a click on Next during the reveal acts at once.
  D.mission('resetSave');
  R({ play: true, holdAt: 'row' });
  await finish('M02');
  await S.until('the results (E)', () => ui().screen === 'results' && R().held, 8, { paused: true, wallMs: 20000 });
  const t1 = S.clock().t;
  document.querySelector('.variant-results .menu-row[data-id="next"]').click();
  await S.until('M04 to start (click)', () => D.events().some((e) => e.type === 'start' && e.t >= t1 && e.data && e.data.id === 'M04'), 30, { paused: true, wallMs: 60000 });
  note('a click on Next during the reveal started M04');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
