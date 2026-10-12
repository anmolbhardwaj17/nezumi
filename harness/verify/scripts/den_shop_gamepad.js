// P2-027 with a fake Xbox pad (a getGamepads stub, so the real GamepadDevice -> bindings -> action path runs). A debug save
// between missions: 12 cheese, M01 to M05 core missions done (Miso's runner invite already heard), the toothpick owned. At the stall (staged by respawn) X (interact) opens the
// shop; the sunglasses (30) are disabled; D-pad down to Pantry goods and A opens that page (P2-160), D-pad to Sesame seeds
// and A buys one: 7 cheese, one in the pantry, the purchase jingle. B goes back a page, B again leaves. At the wardrobe X opens it; D-pad to the mouth row and right puts the toothpick on (save and
// rat); B closes it. Timing (P2-122): a tap holds the button for whole render frames. Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const prompt = () => (ui().hud.prompt || '').trim();
const rowOf = (page, id) => page.items.find((it) => it.id === id);
const pad = { connected: true, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
const realPads = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : null;
const tap = async (b) => {
  pad.buttons[b] = { pressed: true, value: 1 };
  await S.frames(3);
  pad.buttons[b] = { pressed: false, value: 0 };
  await S.frames(3);
};
const A = 0, B = 1, X = 2, DOWN = 13, RIGHT = 15;
const focusRow = async (read, id) => {
  for (let i = 0; i < 12 && read().focus !== id; i++) await tap(DOWN);
  if (read().focus !== id) throw new Error(`could not focus ${id} with the D-pad (focus ${read().focus})`);
};
const stand = async (anchor, text) => {
  D.respawn(anchor);
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until(`the ${text} prompt`, () => prompt().endsWith(text), 3);
};
try {
  navigator.getGamepads = () => [pad];
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 12, completed: ['M01', 'M02', 'M04', 'M05'], owned: ['toothpick'], equipped: {}, cardsSeen: ['ch1_start'], eventsSeen: ['den_miso_runner'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });

  // ---- Shop: X opens it, D-pad and A buy sesame seeds, B leaves.
  await stand('shop_stall', 'Shop');
  await tap(X);
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  if (ui().device !== 'gamepad') return fail(`device ${ui().device}`);
  let pg = den().shop.page;
  note(`shop: cheese ${pg.cheese}, focus ${pg.focus}, rows ${JSON.stringify(pg.items.filter((it) => it.kind === 'button').map((it) => `${it.id} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}`))}, keys "${document.querySelector('.den-shop .menu-keys').textContent}"`);
  const sun = rowOf(pg, 'buy_sunglasses');
  if (!sun || sun.tag !== '30' || !sun.disabled) return fail(`sunglasses row with 12 cheese ${JSON.stringify(sun)}`);
  if (rowOf(pg, 'buy_toothpick')?.tag !== 'Owned') return fail('the owned toothpick is not marked Owned');
  // P2-160: the pantry goods are on their own page behind the Pantry goods row.
  await focusRow(() => den().shop.page, 'pantry');
  await tap(A);
  await S.until('the pantry page', () => den().shop.page.page === 'shop_pantry', 2, { paused: true });
  await focusRow(() => den().shop.page, 'buy_sesame_seed');
  await tap(A);
  const sv = D.mission('save');
  const last = den().shop.purchases.slice(-1)[0];
  note(`after A: cheese ${sv.cheese}, pantry ${JSON.stringify(sv.ingredients)}, purchase ${JSON.stringify(last)}`);
  if (sv.cheese !== 7 || sv.ingredients.sesame_seed !== 1) return fail(`buying sesame seeds with the pad: cheese ${sv.cheese}, pantry ${JSON.stringify(sv.ingredients)}`);
  if (!last || last.id !== 'sesame_seed' || last.sfx !== 'sfx_ui_purchase') return fail(`purchase log ${JSON.stringify(last)}`);
  await tap(B);
  await S.until('B back to the first shop page', () => den().shop.page.page === 'shop', 2, { paused: true });
  await tap(B);
  await S.until('the shop to close', () => !den().shop.page.visible && !D.clock().paused, 3, { paused: true });
  if (ui().screen !== 'play') return fail(`B over the shop gave screen ${ui().screen}`);

  // ---- Wardrobe: X opens it, D-pad to the mouth row, right puts the toothpick on, B closes.
  await stand('wardrobe', 'Wardrobe');
  await tap(X);
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 3, { paused: true });
  await focusRow(() => den().wardrobe.page, 'slot_mouth');
  await tap(RIGHT);
  const eq = D.mission('save').cosmetics.equipped;
  const on = D.region('playerInfo').cosmetics;
  note(`after right: save ${JSON.stringify(eq)}, rat ${JSON.stringify(on)}, row ${JSON.stringify(rowOf(den().wardrobe.page, 'slot_mouth'))}`);
  if (eq.mouth !== 'toothpick') return fail('the pad did not put the toothpick on (save)');
  if (on.mouth !== 'toothpick') return fail('the rat does not wear the toothpick');
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_pad_toothpick');
  await tap(B);
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible && !D.clock().paused, 3, { paused: true });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
} finally {
  if (realPads) navigator.getGamepads = realPads;
}
