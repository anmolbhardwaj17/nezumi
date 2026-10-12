// P2-027 at phone width (390 x 800, the scenario sets the viewport): Obaa Miso's shop fits the screen with no horizontal
// overflow, every row and the purse readable, item icons at 64 px (shot shop_page_390x800); the Pantry goods page fits too
// (P2-160, shot shop_pantry_390x800). Then the wardrobe: the card sits
// low and Haru shows whole above it (shot wardrobe_page_390x800). Staging by debug (the save and the hub entry; the pages
// open without the walk). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const inside = (r) => r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5;
try {
  // A save with something to show: 20 cheese, M01 to M05 core missions done (Miso's runner invite already heard), the sunglasses owned and worn.
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 20, completed: ['M01', 'M02', 'M04', 'M05'], owned: ['sunglasses'], equipped: { eyes: 'sunglasses' }, cardsSeen: ['ch1_start'], eventsSeen: ['den_miso_runner'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  D.respawn('shop_stall');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  D.ui('den', { shop: true });
  await S.until('the shop', () => den().shop.page.visible, 2, { paused: true });
  await S.uiIdle('the shop to draw in');
  await S.until('the icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true });
  const panel = document.querySelector('.den-shop .menu-panel').getBoundingClientRect();
  note(`viewport ${innerWidth}x${innerHeight}, shop panel ${[panel.left, panel.top, panel.right, panel.bottom].map(Math.round)}, page scroll width ${document.documentElement.scrollWidth}`);
  if (!inside(panel)) return fail('the shop is off screen');
  if (document.documentElement.scrollWidth > innerWidth) return fail('horizontal overflow');
  for (const row of document.querySelectorAll('.den-shop .menu-row')) {
    const r = row.getBoundingClientRect();
    if (r.left < 0 || r.right > innerWidth + 0.5 || row.scrollWidth > row.clientWidth + 1) return fail(`row "${row.textContent}" overflows`);
    const label = row.querySelector('.label');
    if (label && label.scrollWidth > label.clientWidth + 1) return fail(`label "${label.textContent}" is clipped`);
  }
  for (const img of document.querySelectorAll('.den-shop .row-icon img')) {
    const r = img.getBoundingClientRect();
    if (Math.round(r.width) !== 64) return fail(`an icon is ${Math.round(r.width)} px wide on a phone`);
  }
  const list = document.querySelector('.den-shop .menu-list');
  note(`list ${list.clientHeight}/${list.scrollHeight} px`);
  if (list.scrollHeight > list.clientHeight + 1) return fail(`the shop list needs a scroll bar at 390 x 800 (${list.scrollHeight} > ${list.clientHeight})`);
  await window.__shot('shop_page_390x800');
  // P2-160: the Pantry goods page fits a phone too (four Chapter 1 goods, 64 px icons, no scroll bar).
  for (let i = 0; i < 12 && den().shop.page.focus !== 'pantry'; i++) await S.key('ArrowDown');
  if (den().shop.page.focus !== 'pantry') return fail(`could not focus Pantry goods (${den().shop.page.focus})`);
  await S.key('Enter');
  await S.until('the pantry page', () => den().shop.page.page === 'shop_pantry', 2, { paused: true });
  await S.uiIdle('the pantry page to draw in');
  await S.until('the pantry icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true });
  for (const row of document.querySelectorAll('.den-shop .menu-row')) {
    const r = row.getBoundingClientRect();
    if (r.left < 0 || r.right > innerWidth + 0.5 || row.scrollWidth > row.clientWidth + 1) return fail(`pantry row "${row.textContent}" overflows`);
    const label = row.querySelector('.label');
    if (label && label.scrollWidth > label.clientWidth + 1) return fail(`pantry label "${label.textContent}" is clipped`);
  }
  for (const img of document.querySelectorAll('.den-shop .row-icon img')) {
    if (Math.round(img.getBoundingClientRect().width) !== 64) return fail('a pantry icon is not 64 px on a phone');
  }
  const plist = document.querySelector('.den-shop .menu-list');
  note(`pantry list ${plist.clientHeight}/${plist.scrollHeight} px`);
  if (plist.scrollHeight > plist.clientHeight + 1) return fail(`the pantry list needs a scroll bar at 390 x 800 (${plist.scrollHeight} > ${plist.clientHeight})`);
  await window.__shot('shop_pantry_390x800');
  await S.key('Escape');
  await S.until('the first shop page again', () => den().shop.page.page === 'shop', 2, { paused: true });
  await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 2, { paused: true });

  D.respawn('wardrobe');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  D.ui('den', { wardrobe: true });
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 2, { paused: true });
  await S.uiIdle('the wardrobe to draw in');
  const card = document.querySelector('.den-wardrobe .menu-panel').getBoundingClientRect();
  const rat = D.region('ratDrawn');
  note(`wardrobe card ${[card.left, card.top, card.right, card.bottom].map(Math.round)}, rat ${rat && [rat.x0, rat.y0, rat.x1, rat.y1].map(Math.round)}`);
  if (!inside(card)) return fail('the wardrobe card is off screen');
  if (!rat || rat.y1 > card.top - 4 || rat.y0 < 0 || rat.x0 < 0 || rat.x1 > innerWidth) return fail('Haru is not whole above the wardrobe card on a phone');
  await window.__shot('wardrobe_page_390x800');
  await S.key('Escape');
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible, 2, { paused: true });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
