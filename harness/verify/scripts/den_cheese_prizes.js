// P6-006 the hidden cheese prizes in the den, keyboard. A debug save with Chapters 1 and 2 done, Chapter 1 one cheese short of
// the set (20 of 21): the shop's prize row reads "Find all cheese in Chapter 1", tag 20 of 21 (shot shop_prize_row); it opens
// the prize page, Chapter 1 and 2 rows with their tallies, the hats not owned (shot shop_prize_page). The last cheese joins the
// save: the rind hat is owned, the row moves on to Chapter 2, the page shows it owned (shot shop_prize_owned). At the wardrobe the
// head row offers the hat and the arrow keys put it on (save and rat; shot wardrobe_rind_hat). Mission select heads Chapter 1
// with Cheese 21 of 21. A TEST run starts with the hat on (shot rind_hat_gameplay).
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const prompt = () => (ui().hud.prompt || '').trim();
const rowOf = (page, id) => page.items.find((it) => it.id === id);
const focusRow = async (read, id) => {
  for (let i = 0; i < 14 && read().focus !== id; i++) await S.key('ArrowDown');
  if (read().focus !== id) throw new Error(`could not focus ${id} (focus ${read().focus})`);
};
const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const three = (id) => ({ cheeseFound: [`${id}_a`, `${id}_b`, `${id}_c`] });
const records = Object.fromEntries(CH1.map((id) => [id, three(id)]));
records.M09 = { cheeseFound: ['M09_a', 'M09_b'] };
records.M11 = { cheeseFound: ['M11_a'] };
try {
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 50, completed: [...CH1, ...CH2], records, owned: [], equipped: {}, cardsSeen: ['ch1_start', 'ch2_start', 'ch3_start'], eventsSeen: ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'ch3_intro'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });

  D.respawn('shop_stall');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Shop prompt', () => prompt().endsWith('Shop'), 3);
  await S.key('KeyE');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  const row = rowOf(den().shop.page, 'prizes');
  note(`prize row ${JSON.stringify(row)}`);
  if (!row || row.label !== 'Find all cheese in Chapter 1' || row.tag !== '20 of 21') return fail(`prize row ${JSON.stringify(row)}`);
  await focusRow(() => den().shop.page, 'prizes');
  await S.uiIdle('the shop to settle');
  const box = document.querySelector('.den-shop .menu-list') || document.querySelector('.den-shop');
  note(`list scroll ${box.scrollHeight} of ${box.clientHeight}`);
  await window.__shot('shop_prize_row');

  await S.key('Enter');
  await S.until('the prize page', () => den().shop.page.page === 'shop_prizes', 2, { paused: true });
  await S.uiIdle('the prize page to draw in');
  const pg = den().shop.page;
  note(`prize page ${JSON.stringify(pg.items.map((it) => `${it.label} [${it.tag || ''}]`))}`);
  const r1 = rowOf(pg, 'prize_rind_hat');
  const r2 = rowOf(pg, 'prize_wax_hat_red');
  if (!r1 || r1.tag !== '20 of 21' || !r2 || r2.label !== 'Find all cheese in Chapter 2' || r2.tag !== '1 of 15') return fail(`prize page ${JSON.stringify(pg.items)}`);
  await window.__shot('shop_prize_page');
  await S.key('Escape');
  await S.until('the shop root', () => den().shop.page.page === 'shop', 2, { paused: true });
  await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 3, { paused: true });

  // The last wedge of Chapter 1 (the run's own path is in cheeseSet.test.ts: applyRun lists the hat on the results).
  D.ui('den', { save: { records: { ...records, M09: three('M09') } } });
  const owned = D.mission('save').cosmetics.owned;
  note(`owned ${JSON.stringify(owned)}`);
  if (!owned.includes('rind_hat')) return fail('no rind hat after the full set');
  await S.key('KeyE');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  const next = rowOf(den().shop.page, 'prizes');
  if (next.label !== 'Find all cheese in Chapter 2') return fail(`row after the set ${JSON.stringify(next)}`);
  await focusRow(() => den().shop.page, 'prizes');
  await S.key('Enter');
  await S.until('the prize page', () => den().shop.page.page === 'shop_prizes', 2, { paused: true });
  await S.uiIdle('the prize page to draw in');
  const won = rowOf(den().shop.page, 'prize_rind_hat');
  note(`owned row ${JSON.stringify(won)}`);
  if (won.tag !== 'Owned' || won.label !== 'Cheese Rind Hat') return fail(`owned row ${JSON.stringify(won)}`);
  await window.__shot('shop_prize_owned');
  await S.key('Escape');
  await S.until('the shop root', () => den().shop.page.page === 'shop', 2, { paused: true });
  await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 3, { paused: true });

  D.respawn('wardrobe');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Wardrobe prompt', () => prompt().endsWith('Wardrobe'), 3);
  await S.key('KeyE');
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 3, { paused: true });
  await S.uiIdle('the wardrobe to draw in');
  await focusRow(() => den().wardrobe.page, 'slot_head');
  for (let i = 0; i < 6 && rowOf(den().wardrobe.page, 'slot_head').value !== 'rind_hat'; i++) await S.key('ArrowRight');
  await S.frames(2);
  const eq = D.mission('save').cosmetics.equipped.head;
  const on = D.region('playerInfo').cosmetics.head;
  note(`head: save ${eq}, rat ${on}`);
  if (eq !== 'rindHat' || on !== 'rindHat') return fail(`head: save ${eq}, rat ${on}`);
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_rind_hat');
  await S.key('Escape');
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible && !D.clock().paused, 3, { paused: true });

  await D.startMission('TEST');
  await S.until('TEST running', () => D.mission('state').status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
  const cos = D.region('playerInfo').cosmetics;
  note(`TEST run cosmetics ${JSON.stringify(cos)}`);
  if (cos.head !== 'rindHat') return fail(`the mission rat wears ${JSON.stringify(cos)}`);
  await S.uiIdle('the HUD to settle');
  await window.__shot('rind_hat_gameplay');
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
