// P6-010 the Chapter 5 cosmetics in the shop and the wardrobe, keyboard. A debug save with M41 done and cheese: Obaa
// Miso's shop lists the gold aviators (never the silent bell, M49's reward) and E on its row buys them (shot
// wardrobe_ch5_shop). The save then owns the silent bell too (M49's reward) beside the sunglasses and the gold chain. At
// the wardrobe E opens it: the eyes row offers none, the sunglasses and the gold aviators; the neck row none, the gold
// chain and the silent bell; nothing is "Not ready yet" (shot wardrobe_ch5_page). The arrow keys put both on (save and
// rat; shot wardrobe_ch5_worn, the front preview). Escape closes it; a TEST run starts with both on the rat (shot
// wardrobe_ch5_gameplay, the follow camera).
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
  for (let i = 0; i < 12 && read().focus !== id; i++) await S.key('ArrowDown');
  if (read().focus !== id) throw new Error(`could not focus ${id} with the arrow keys (focus ${read().focus})`);
};
/** Steps a choice row right until it shows `value` (the save and the rat follow at once). */
const choose = async (slot, value) => {
  await focusRow(() => den().wardrobe.page, `slot_${slot}`);
  for (let i = 0; i < 6 && rowOf(den().wardrobe.page, `slot_${slot}`).value !== value; i++) await S.key('ArrowRight');
  await S.frames(2);
  const v = rowOf(den().wardrobe.page, `slot_${slot}`).value;
  if (v !== value) throw new Error(`the ${slot} row shows ${v}, wanted ${value}`);
};
const WEAR = { aviators_gold: ['eyes', 'aviatorsGold'], silent_bell: ['neck', 'silentBell'] };
const check = (item) => {
  const [slot, wear] = WEAR[item];
  const eq = D.mission('save').cosmetics.equipped[slot];
  const on = D.region('playerInfo').cosmetics[slot];
  if (eq !== wear || on !== wear) throw new Error(`${item}: save ${eq}, on the rat ${on} (want ${wear})`);
};
const CORE = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38', 'M40', 'M41'];
const SEEN = ['ch1_intro', 'den_miso_runner', 'ch3_intro', 'den_after_M30', 'ch3_outro', 'ch4_intro', 'ch4_outro', 'ch5_intro', 'den_ginko_ch5_1'];
try {
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 400, completed: CORE, owned: ['sunglasses', 'gold_chain'], equipped: {}, cardsSeen: ['ch1_start', 'ch2_start', 'ch3_start', 'ch4_start', 'ch5_start'], eventsSeen: SEEN } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });

  // Obaa Miso's shop: the gold aviators are for sale after M41; the silent bell never is.
  D.respawn('shop_stall');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Shop prompt', () => prompt().endsWith('Shop'), 3);
  await S.key('KeyE');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  const shopRows = den().shop.page.items.map((it) => `${it.id}${it.tag ? ` [${it.tag}]` : ''}`);
  note(`shop rows ${JSON.stringify(shopRows)}`);
  if (!den().shop.page.items.some((it) => it.id === 'buy_aviators_gold')) return fail(`no gold aviators row: ${JSON.stringify(shopRows)}`);
  if (den().shop.page.items.some((it) => it.id === 'buy_silent_bell')) return fail('the shop sells the silent bell');
  await focusRow(() => den().shop.page, 'buy_aviators_gold');
  await S.key('Enter');
  await S.until('the aviators bought', () => D.mission('save').cosmetics.owned.includes('aviators_gold'), 2, { paused: true });
  // The row stays in view for the shot (owned now, so it takes no focus: the Pantry goods row just under it does).
  const bought = rowOf(den().shop.page, 'buy_aviators_gold');
  note(`aviators row after buying: ${JSON.stringify(bought)}`);
  if (!bought || !/owned/i.test(`${bought.tag || ''} ${bought.label || ''} ${bought.disabled ? 'owned' : ''}`)) return fail(`the aviators row does not show owned: ${JSON.stringify(bought)}`);
  await focusRow(() => den().shop.page, 'pantry');
  await S.uiIdle('the shop to settle');
  await S.until('the shop icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 8000 });
  await window.__shot('wardrobe_ch5_shop');
  for (let i = 0; i < 3 && den().shop.page.visible; i++) await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 3, { paused: true });

  // M49's reward: the silent bell joins the owned list (as applyMissionRewards gives it).
  D.ui('den', { save: { owned: [...D.mission('save').cosmetics.owned, 'silent_bell'] } });
  D.respawn('wardrobe');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Wardrobe prompt', () => prompt().endsWith('Wardrobe'), 3);
  await S.key('KeyE');
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 3, { paused: true });
  await S.uiIdle('the wardrobe to draw in');
  const wd = den().wardrobe;
  note(`wardrobe rows ${JSON.stringify(wd.page.items.map((it) => `${it.id}${it.options ? `=${it.options.join('|')}` : ''}${it.tag ? ` [${it.tag}]` : ''}`))}`);
  const want = { eyes: ['none', 'sunglasses', 'aviators_gold'], neck: ['none', 'gold_chain', 'silent_bell'] };
  for (const [slot, opts] of Object.entries(want)) {
    const r = rowOf(wd.page, `slot_${slot}`);
    if (!r || r.kind !== 'choice') return fail(`${slot} row is not a choice: ${JSON.stringify(r)}`);
    if (JSON.stringify([...r.options].sort()) !== JSON.stringify([...opts].sort())) return fail(`${slot} options ${JSON.stringify(r.options)}, want ${JSON.stringify(opts)}`);
  }
  if (wd.page.items.some((it) => it.tag === 'Not ready yet')) return fail('a slot still says Not ready yet');
  await window.__shot('wardrobe_ch5_page');

  await choose('eyes', 'aviators_gold');
  check('aviators_gold');
  await choose('neck', 'silent_bell');
  check('silent_bell');
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_ch5_worn');
  note(`equipped ${JSON.stringify(D.mission('save').cosmetics.equipped)}`);

  await S.key('Escape');
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible && !D.clock().paused, 3, { paused: true });
  await D.startMission('TEST');
  await S.until('TEST running', () => D.mission('state').status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
  const cos = D.region('playerInfo').cosmetics;
  note(`TEST run cosmetics ${JSON.stringify(cos)}`);
  if (cos.eyes !== 'aviatorsGold' || cos.neck !== 'silentBell') return fail(`the mission rat wears ${JSON.stringify(cos)}`);
  await S.uiIdle('the HUD to settle');
  await window.__shot('wardrobe_ch5_gameplay');
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
