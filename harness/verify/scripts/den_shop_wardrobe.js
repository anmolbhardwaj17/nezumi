// P2-027 Obaa Miso's shop and the wardrobe, keyboard. A debug save between missions: 40 cheese, M01 to M05 core missions done (M04 unlocks
// the sunglasses for 30 and the toothpick for 15 in the shop), nothing owned. In the den hub Haru stands at the stall
// (staged by respawn), the Shop prompt shows, E opens the shop: both cosmetics are rows with icons and a Pantry goods row
// opens the four Chapter 1 pantry goods on their own page (P2-160), the gold chain (reward only) is not. Arrow keys and Enter buy the sunglasses: 10 cheese left, the purchase
// jingle played, the toothpick row (15) is disabled with its price and the sunglasses row says Owned (shot shop_page).
// Escape closes it. At the wardrobe (staged by respawn) E opens the wardrobe: Haru turns into the room and a close camera
// frames him left of the card (shot wardrobe_page); Arrow keys put the sunglasses on the eyes slot: the save keeps them and
// the rat in the preview wears them (shot wardrobe_preview_sunglasses). Escape closes it and gives the follow camera back.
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
/** The DOM row of a menu item in an open den page. */
const domRow = (cls, id) => document.querySelector(`.${cls} .menu-row[data-id="${id}"]`);
/** Moves the keyboard focus to a row (ArrowDown until it has focus). */
const focusRow = async (read, id) => {
  for (let i = 0; i < 12 && read().focus !== id; i++) await S.key('ArrowDown');
  if (read().focus !== id) throw new Error(`could not focus ${id} with the arrow keys (focus ${read().focus})`);
};
/** Stands Haru on a den anchor and waits for a prompt. */
const stand = async (anchor, text) => {
  D.respawn(anchor);
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until(`the ${text} prompt`, () => prompt().endsWith(text), 3);
};
try {
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 40, completed: ['M01', 'M02', 'M04', 'M05'], owned: [], equipped: {}, cardsSeen: ['ch1_start'], eventsSeen: ['den_miso_runner'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });

  // ---- The shop: E at the stall opens it.
  await stand('shop_stall', 'Shop');
  await S.key('KeyE');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  let pg = den().shop.page;
  note(`shop: cheese ${pg.cheese}, focus ${pg.focus}, rows ${JSON.stringify(pg.items.filter((it) => it.kind === 'button').map((it) => `${it.id} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}${it.icon ? ' icon' : ''}`))}`);
  if (!D.clock().paused || ui().screen !== 'play') return fail('the game is not paused under the shop');
  const sun0 = rowOf(pg, 'buy_sunglasses');
  const pick0 = rowOf(pg, 'buy_toothpick');
  if (!sun0 || sun0.tag !== '30' || sun0.disabled) return fail(`sunglasses row ${JSON.stringify(sun0)}`);
  if (!pick0 || pick0.tag !== '15' || pick0.disabled) return fail(`toothpick row ${JSON.stringify(pick0)}`);
  // P2-160: the pantry goods are a page of their own behind the Pantry goods row.
  const pantryRow = rowOf(pg, 'pantry');
  if (!pantryRow || pantryRow.tag !== '4 for sale' || pantryRow.disabled) return fail(`pantry row ${JSON.stringify(pantryRow)}`);
  if (rowOf(pg, 'buy_gold_chain')) return fail('the gold chain (reward only) is for sale');
  const noIcon = pg.items.filter((it) => it.id.startsWith('buy_') && !it.icon);
  if (noIcon.length) return fail(`rows without an icon file: ${noIcon.map((it) => it.id)}`);
  if (pg.cheese !== 40) return fail(`purse ${pg.cheese}`);
  if (!/40/.test(document.querySelector('.den-shop .shop-purse').textContent)) return fail('the purse does not show 40');

  // Arrow keys to the sunglasses, Enter buys them.
  const ev0 = den().shop.purchases.length;
  await focusRow(() => den().shop.page, 'buy_sunglasses');
  await S.key('Enter');
  const sv1 = D.mission('save');
  pg = den().shop.page;
  const bought = den().shop.purchases.slice(ev0);
  note(`bought: ${JSON.stringify(bought)}, cheese ${sv1.cheese}, owned ${JSON.stringify(sv1.cosmetics.owned)}, focus ${pg.focus}`);
  if (sv1.cheese !== 10) return fail(`cheese after buying the sunglasses: ${sv1.cheese} (want 10)`);
  if (JSON.stringify(sv1.cosmetics.owned) !== '["sunglasses"]') return fail(`owned ${JSON.stringify(sv1.cosmetics.owned)}`);
  if (bought.length !== 1 || bought[0].id !== 'sunglasses' || bought[0].sfx !== 'sfx_ui_purchase') return fail(`purchase log ${JSON.stringify(bought)}`);
  const sun1 = rowOf(pg, 'buy_sunglasses');
  const pick1 = rowOf(pg, 'buy_toothpick');
  if (!sun1 || sun1.tag !== 'Owned' || !sun1.disabled) return fail(`sunglasses row after buying ${JSON.stringify(sun1)}`);
  if (!pick1 || pick1.tag !== '15' || !pick1.disabled) return fail(`toothpick row with 10 cheese ${JSON.stringify(pick1)}`);
  const pickEl = domRow('den-shop', 'buy_toothpick');
  if (!pickEl || pickEl.getAttribute('aria-disabled') !== 'true' || !/15/.test(pickEl.textContent)) return fail(`toothpick DOM row: ${pickEl && pickEl.outerHTML.slice(0, 200)}`);
  if (!/10/.test(document.querySelector('.den-shop .shop-purse').textContent)) return fail('the purse does not show 10');
  // Enter on a disabled row is impossible (focus skips it); a debug buy of it is refused too.
  D.ui('den', { buy: 'toothpick' });
  if (D.mission('save').cheese !== 10) return fail('the toothpick was sold for more than the purse holds');
  // Icons drawn at 64 px.
  const img = pickEl.querySelector('.row-icon img');
  const ir = img && img.getBoundingClientRect();
  note(`icon box ${ir && [Math.round(ir.width), Math.round(ir.height)]}, loaded ${img && img.complete && img.naturalWidth}`);
  if (!ir || Math.round(ir.width) !== 64 || Math.round(ir.height) !== 64) return fail('the item icons are not 64 px');
  await S.until('the icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true });
  const panel = document.querySelector('.den-shop .menu-panel').getBoundingClientRect();
  if (panel.left < 0 || panel.right > innerWidth || panel.top < 0 || panel.bottom > innerHeight) return fail('the shop panel is off screen');
  for (const el of document.querySelectorAll('.den-shop .menu-row .label, .den-shop .menu-row .tag, .den-shop .shop-purse')) {
    if (el.scrollWidth > el.clientWidth + 1) return fail(`"${el.textContent}" is clipped`);
  }
  // Haru shows beside the card (an over the shoulder view of the stall), not under it.
  const ratShop = D.region('ratDrawn');
  note(`shop view: rat ${ratShop && [ratShop.x0, ratShop.y0, ratShop.x1, ratShop.y1].map(Math.round)}, card left ${Math.round(panel.left)}, camera ${JSON.stringify(den().wardrobe.preview && den().wardrobe.preview.index)}`);
  if (!ratShop || !(ratShop.x1 < panel.left - 8) || ratShop.x0 < 0) return fail('Haru is under the shop card');
  const list = document.querySelector('.den-shop .menu-list');
  note(`list ${list.clientHeight}/${list.scrollHeight} px`);
  if (list.scrollHeight > list.clientHeight + 1) return fail(`the shop list needs a scroll bar at 1280 x 720 (${list.scrollHeight} > ${list.clientHeight})`);
  await S.uiIdle('the shop to settle');
  await window.__shot('shop_page');

  // ---- P2-160: Pantry goods (Enter on its row): the four Chapter 1 goods (scallion and menma moved in from held back M03
  // and M06), 64 px icons, no scroll bar; Escape goes back to the first page.
  await focusRow(() => den().shop.page, 'pantry');
  await S.key('Enter');
  await S.until('the pantry page', () => den().shop.page.page === 'shop_pantry', 2, { paused: true });
  await S.uiIdle('the pantry page to draw in');
  await S.until('the pantry icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true });
  const pp = den().shop.page;
  note(`pantry: focus ${pp.focus}, rows ${JSON.stringify(pp.items.filter((it) => it.kind === 'button').map((it) => `${it.id} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}${it.icon ? ' icon' : ''}`))}`);
  const goods = pp.items.filter((it) => it.id.startsWith('buy_'));
  if (JSON.stringify(goods.map((it) => `${it.id} ${it.tag}`)) !== '["buy_sesame_seed 5","buy_soy_drop 5","buy_scallion_end 5","buy_menma 6"]') return fail(`pantry rows ${JSON.stringify(goods)}`);
  if (goods.some((it) => it.disabled || !it.icon)) return fail(`a pantry row is disabled or has no icon: ${JSON.stringify(goods)}`);
  for (const img of document.querySelectorAll('.den-shop .row-icon img')) {
    const r = img.getBoundingClientRect();
    if (Math.round(r.width) !== 64) return fail(`a pantry icon is ${Math.round(r.width)} px wide`);
  }
  const plist = document.querySelector('.den-shop .menu-list');
  note(`pantry list ${plist.clientHeight}/${plist.scrollHeight} px`);
  if (plist.scrollHeight > plist.clientHeight + 1) return fail(`the pantry list needs a scroll bar at 1280 x 720 (${plist.scrollHeight} > ${plist.clientHeight})`);
  await window.__shot('shop_pantry');
  await S.key('Escape');
  await S.until('the first shop page again', () => den().shop.page.visible && den().shop.page.page === 'shop', 2, { paused: true });

  // Escape closes the shop and the game runs again.
  await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible && !D.clock().paused, 3, { paused: true });
  if (ui().screen !== 'play') return fail(`Escape over the shop gave screen ${ui().screen}`);

  // ---- The wardrobe: E opens it, Haru turns into the room, the preview camera frames him left of the card.
  await stand('wardrobe', 'Wardrobe');
  const yaw0 = D.state().player.yaw;
  await S.key('KeyE');
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 3, { paused: true });
  await S.uiIdle('the wardrobe to draw in');
  let wd = den().wardrobe;
  note(`wardrobe: focus ${wd.page.focus}, rows ${JSON.stringify(wd.page.items.map((it) => `${it.id}${it.value ? `=${it.value}` : ''}${it.tag ? ` [${it.tag}]` : ''}`))}, preview ${JSON.stringify(wd.preview && { index: wd.preview.index, yaw: +wd.preview.yaw.toFixed(2) })}, yaw ${yaw0.toFixed(2)} -> ${D.state().player.yaw.toFixed(2)}`);
  const eyes = rowOf(wd.page, 'slot_eyes');
  if (!eyes || eyes.kind !== 'choice' || JSON.stringify(eyes.options) !== '["none","sunglasses"]' || eyes.value !== 'none') return fail(`eyes row ${JSON.stringify(eyes)}`);
  for (const slot of ['neck', 'mouth', 'head', 'body']) {
    const r = rowOf(wd.page, `slot_${slot}`);
    if (!r || !r.disabled || r.tag !== 'Nothing yet') return fail(`${slot} row ${JSON.stringify(r)}`);
  }
  if (!wd.preview) return fail('no preview camera at the wardrobe');
  const rat = D.region('ratDrawn');
  const card = document.querySelector('.den-wardrobe .menu-panel').getBoundingClientRect();
  note(`rat on screen ${rat && [rat.x0, rat.y0, rat.x1, rat.y1].map(Math.round)}, card left ${Math.round(card.left)}`);
  if (!rat || !(rat.x1 < card.left - 8) || rat.x0 < 0 || rat.y0 < 0 || rat.y1 > innerHeight) return fail('Haru is not whole on screen left of the wardrobe card');
  if (!(rat.y1 - rat.y0 > innerHeight * 0.18)) return fail(`Haru is small in the preview (${Math.round(rat.y1 - rat.y0)} px tall)`);
  await window.__shot('wardrobe_page');

  // Arrow keys: the eyes row, right puts the sunglasses on.
  await focusRow(() => den().wardrobe.page, 'slot_eyes');
  await S.key('ArrowRight');
  await S.frames(2);
  wd = den().wardrobe;
  const info = D.region('playerInfo');
  note(`after right: eyes ${rowOf(wd.page, 'slot_eyes').value}, save ${JSON.stringify(D.mission('save').cosmetics.equipped)}, on the rat ${JSON.stringify(info.cosmetics)}`);
  if (D.mission('save').cosmetics.equipped.eyes !== 'sunglasses') return fail('the save does not keep the sunglasses on the eyes');
  if (info.cosmetics.eyes !== 'sunglasses') return fail(`the rat in the preview does not wear them (${JSON.stringify(info.cosmetics)})`);
  if (!/Sunglasses/.test(domRow('den-wardrobe', 'slot_eyes').textContent)) return fail('the eyes row does not say Sunglasses');
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_preview_sunglasses');

  // Escape closes it: the game runs, the follow camera is back.
  await S.key('Escape');
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible && !D.clock().paused, 3, { paused: true });
  if (den().wardrobe.preview) return fail('the preview camera stayed after the wardrobe closed');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
