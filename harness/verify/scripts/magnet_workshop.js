// P5-016 the magnet charm in Denki's workshop, keyboard. A debug save with the shield in the gadget slot and the Thread-Line, the
// shield and the magnet charm owned (a magnet part and 100 cheese for Stronger pull). At Denki's bench (anchor denki_bench,
// staged by respawn) E opens the workshop: the Magnet Charm row with its icon (shot magnet_workshop_list). Enter on it opens
// its page: what it does, "Pull range: 3 m", the controls line from the live bindings (keyboard, mouse and pad: "Press G or M5
// with small metal in front to pull it, ... on a pad."), Stronger pull (70) and "Put in the gadget slot". Enter on that row:
// the save's slot is the magnet, the shield is out of it, the row says In your gadget slot (Equipped), the player's slot
// holds the magnet with the charm on his right foreleg and the shield cap off his left (shot magnet_workshop_page). The
// upgrade is built: 4.5 m on the page and on the player. Back on the list the magnet is Equipped and the shield is not (one
// gadget at a time). Escape twice closes it. Page side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: log.slice(-8).join(' | ') });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const wpage = () => den().workshop.page;
const prompt = () => (ui().hud.prompt || '').trim();
const rowOf = (page, id) => page.items.find((it) => it.id === id);
const rows = (page) => JSON.stringify(page.items.map((it) => `${it.id} ${it.label} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}`));
const focusRow = async (id) => {
  for (let i = 0; i < 14 && wpage().focus !== id; i++) await S.key('ArrowDown');
  if (wpage().focus !== id) throw new Error(`could not focus ${id} with the arrow keys (focus ${wpage().focus})`);
};
const fits = (what) => {
  const panel = document.querySelector('.den-workshop .menu-panel').getBoundingClientRect();
  if (panel.left < 0 || panel.right > innerWidth || panel.top < 0 || panel.bottom > innerHeight) return `${what}: the panel is off screen`;
  for (const el of document.querySelectorAll('.den-workshop .menu-row .label, .den-workshop .menu-row .tag')) {
    if (el.scrollWidth > el.clientWidth + 1) return `${what}: "${el.textContent}" is clipped`;
  }
  return null;
};
try {
  D.mission('resetSave');
  const done = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18'];
  const seen = ['den_miso_runner', 'den_ch2_arcade', 'den_ch2_pest', 'den_ch2_tetsu', 'den_ch2_denki'];
  D.ui('den', { save: { cheese: 100, completed: done, owned: [], equipped: {}, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start'], eventsSeen: seen, parts: { magnet: 1 }, gadgets: { owned: ['thread_line', 'bottlecap_shield', 'magnet_charm'], equipped: 'bottlecap_shield', pouch: null, upgrades: {} } } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  D.respawn('denki_bench');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  const g0 = D.region('gadget');
  note(`before: slot ${g0.save.equipped}, magnet ${JSON.stringify(g0.magnet)}, shield cap ${g0.shield.gear.worn}`);
  if (g0.magnet.equipped || g0.magnet.charm.worn) return fail('the magnet is on the player before it was equipped');
  if (!g0.shield.gear.worn) return fail('the shield cap is not on the player with the shield in the slot');
  await S.until('the Workshop prompt', () => prompt().endsWith('Workshop'), 3);
  await S.key('KeyE');
  await S.until('the workshop', () => wpage().visible, 3, { paused: true });
  await S.uiIdle('the workshop to draw in');
  let pg = wpage();
  note(`workshop rows ${rows(pg)}`);
  const mr = rowOf(pg, 'gadget_magnet_charm');
  if (!mr) return fail('no Magnet Charm row');
  if (mr.label !== 'Magnet Charm' || mr.icon !== true) return fail(`magnet row ${JSON.stringify(mr)}`);
  if (rowOf(pg, 'gadget_bottlecap_shield')?.tag !== 'Equipped') return fail(`shield row ${JSON.stringify(rowOf(pg, 'gadget_bottlecap_shield'))}`);
  if (mr.tag === 'Equipped') return fail('the magnet is Equipped before it was put in the slot');
  const f1 = fits('first page');
  if (f1) return fail(f1);
  await focusRow('gadget_magnet_charm');
  await S.uiIdle('the focus to settle');
  await window.__shot('magnet_workshop_list');

  await S.key('Enter');
  await S.until('the magnet page', () => wpage().page === 'gadget_magnet_charm', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  pg = wpage();
  note(`magnet page ${rows(pg)}`);
  const notes = pg.items.filter((it) => it.kind === 'note').map((it) => it.label);
  if (!notes.includes('Pull range: 3 m')) return fail(`the page does not say the 3 m range: ${JSON.stringify(notes)}`);
  const controls = rowOf(pg, 'gadget_controls')?.label ?? '';
  note(`controls line: "${controls}"`);
  const m = /^Press (\S+) or (.+?) with small metal in front to pull it, (.+) on a pad\.$/.exec(controls);
  if (!m) return fail(`the controls line reads "${controls}"`);
  const prompts = { keyboard: m[1], mouse: m[2], gamepad: m[3] };
  if (prompts.keyboard !== 'G' || prompts.mouse !== 'Mouse 5' || prompts.gamepad !== 'D-pad right') return fail(`prompts ${JSON.stringify(prompts)}`);
  if (rowOf(pg, 'equip')?.label !== 'Put in the gadget slot') return fail(`equip row ${JSON.stringify(rowOf(pg, 'equip'))}`);
  if (!rowOf(pg, 'upgrade_magnet_strong')) return fail('no Stronger pull row');
  await focusRow('equip');
  await S.key('Enter');
  await S.uiIdle('the page to redraw');
  pg = wpage();
  const sv = D.mission('save');
  const g1 = D.region('gadget');
  note(`after equip: save gadgets ${JSON.stringify(sv.gadgets)}; player magnet ${JSON.stringify(g1.magnet)}, shield cap ${g1.shield.gear.worn}; rows ${rows(pg)}`);
  if (sv.gadgets.equipped !== 'magnet_charm') return fail(`save slot ${sv.gadgets.equipped}`);
  if (rowOf(pg, 'equip')?.label !== 'In your gadget slot' || rowOf(pg, 'equip')?.tag !== 'Equipped') return fail(`equip row after ${JSON.stringify(rowOf(pg, 'equip'))}`);
  if (!g1.magnet.equipped || !g1.magnet.charm.worn) return fail('the player does not hold the magnet after equipping it');
  if (g1.shield.equipped || g1.shield.gear.worn) return fail('the shield is still on the player with the magnet in the slot');
  const f2 = fits('magnet page');
  if (f2) return fail(f2);
  await window.__shot('magnet_workshop_page');
  // Stronger pull: 4.5 m on the page and on the player.
  await focusRow('upgrade_magnet_strong');
  await S.key('Enter');
  await S.uiIdle('the page to redraw');
  pg = wpage();
  const g2 = D.region('gadget');
  const notes2 = pg.items.filter((it) => it.kind === 'note').map((it) => it.label);
  note(`after the upgrade: player range ${g2.magnet.range}; notes ${JSON.stringify(notes2)}`);
  if (!notes2.includes('Pull range: 4.5 m') || g2.magnet.range !== 4.5) return fail('Stronger pull did not give 4.5 m');
  await S.key('Escape');
  await S.until('the first page again', () => wpage().page === 'workshop', 2, { paused: true });
  pg = wpage();
  note(`list after ${rows(pg)}`);
  if (rowOf(pg, 'gadget_magnet_charm')?.tag !== 'Equipped' || rowOf(pg, 'gadget_bottlecap_shield')?.tag === 'Equipped' || rowOf(pg, 'gadget_thread_line')?.tag === 'Equipped') return fail(`rows after ${rows(pg)}`);
  await S.key('Escape');
  await S.until('the workshop to close', () => !wpage().visible && !D.clock().paused, 3, { paused: true });
  return { ok: true, log, summary: { prompts, gadgets: sv.gadgets, range: g2.magnet.range } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log, summary: log.slice(-8).join(' | ') };
}
