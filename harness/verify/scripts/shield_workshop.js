// P5-012 the bottle-cap shield in Denki's workshop, keyboard. A debug save with the Thread-Line in the gadget slot and the
// shield owned (a spring, a magnet and 100 cheese for the Wider parry window). At Denki's bench (anchor denki_bench, staged by
// respawn) E opens the workshop: the Gadgets heading with the Thread-Line (Equipped) and the Bottle-cap Shield with its icon
// (shot shield_workshop_list). Enter on the shield opens its page: what it does, "Perfect block window: 0.2 s", the controls
// line from the live bindings (keyboard, mouse and pad: "Hold Q or RMB to raise it, LB on a pad."), the Wider parry window
// (80) and "Put in the gadget slot". Enter on that row: the save's slot is the shield, the Thread-Line is out of it, the row
// says In your gadget slot (Equipped), the player's slot holds the shield with the cap on his foreleg (shot
// shield_workshop_page). The upgrade is built: 0.3 s on the page and on the player. Back on the list the shield is Equipped
// and the Thread-Line is not (one gadget at a time). Escape twice closes it. Page side: the body of an async function.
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
  D.ui('den', { save: { cheese: 100, completed: done, owned: [], equipped: {}, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start'], eventsSeen: seen, parts: { spring: 1, magnet: 1 }, gadgets: { owned: ['thread_line', 'bottlecap_shield'], equipped: 'thread_line', pouch: null, upgrades: { thread_line_long: 1 } } } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  D.respawn('denki_bench');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  const g0 = D.region('gadget');
  note(`before: slot ${g0.save.equipped}, player shield equipped ${g0.shield.equipped}, cap worn ${g0.shield.gear.worn}`);
  if (g0.shield.equipped || g0.shield.gear.worn) return fail('the shield is on the player before it was equipped');
  await S.until('the Workshop prompt', () => prompt().endsWith('Workshop'), 3);
  await S.key('KeyE');
  await S.until('the workshop', () => wpage().visible, 3, { paused: true });
  await S.uiIdle('the workshop to draw in');
  let pg = wpage();
  note(`workshop rows ${rows(pg)}`);
  const sh = rowOf(pg, 'gadget_bottlecap_shield');
  if (!sh) return fail('no Bottle-cap Shield row');
  if (sh.label !== 'Bottle-cap Shield' || sh.icon !== true) return fail(`shield row ${JSON.stringify(sh)}`);
  if (rowOf(pg, 'gadget_thread_line')?.tag !== 'Equipped') return fail(`Thread-Line row ${JSON.stringify(rowOf(pg, 'gadget_thread_line'))}`);
  if (sh.tag === 'Equipped') return fail('the shield is Equipped before it was put in the slot');
  const f1 = fits('first page');
  if (f1) return fail(f1);
  await window.__shot('shield_workshop_list');

  await focusRow('gadget_bottlecap_shield');
  await S.key('Enter');
  await S.until('the shield page', () => wpage().page === 'gadget_bottlecap_shield', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  pg = wpage();
  note(`shield page ${rows(pg)}`);
  const notes = pg.items.filter((it) => it.kind === 'note').map((it) => it.label);
  if (!notes.includes('Perfect block window: 0.2 s')) return fail(`the page does not say the 0.2 s window: ${JSON.stringify(notes)}`);
  const controls = rowOf(pg, 'gadget_controls')?.label ?? '';
  note(`controls line: "${controls}"`);
  const m = /^Hold (\S+) or (\S+) to raise it, (\S+) on a pad\.$/.exec(controls);
  if (!m) return fail(`the controls line reads "${controls}"`);
  const prompts = { keyboard: m[1], mouse: m[2], gamepad: m[3] };
  if (prompts.keyboard !== 'Q' || prompts.mouse !== 'RMB' || prompts.gamepad !== 'LB') return fail(`prompts ${JSON.stringify(prompts)}`);
  if (rowOf(pg, 'equip')?.label !== 'Put in the gadget slot') return fail(`equip row ${JSON.stringify(rowOf(pg, 'equip'))}`);
  if (!rowOf(pg, 'upgrade_shield_parry')) return fail('no Wider parry window row');
  await focusRow('equip');
  await S.key('Enter');
  await S.uiIdle('the page to redraw');
  pg = wpage();
  const sv = D.mission('save');
  const g1 = D.region('gadget');
  note(`after equip: save gadgets ${JSON.stringify(sv.gadgets)}; player shield ${JSON.stringify(g1.shield)}; rows ${rows(pg)}`);
  if (sv.gadgets.equipped !== 'bottlecap_shield') return fail(`save slot ${sv.gadgets.equipped}`);
  if (rowOf(pg, 'equip')?.label !== 'In your gadget slot' || rowOf(pg, 'equip')?.tag !== 'Equipped') return fail(`equip row after ${JSON.stringify(rowOf(pg, 'equip'))}`);
  if (!g1.shield.equipped || !g1.shield.gear.worn) return fail('the player does not hold the shield after equipping it');
  const f2 = fits('shield page');
  if (f2) return fail(f2);
  await window.__shot('shield_workshop_page');
  // The Wider parry window: 0.3 s on the page and on the player.
  await focusRow('upgrade_shield_parry');
  await S.key('Enter');
  await S.uiIdle('the page to redraw');
  pg = wpage();
  const g2 = D.region('gadget');
  const notes2 = pg.items.filter((it) => it.kind === 'note').map((it) => it.label);
  note(`after the upgrade: player window ${g2.shield.window}; notes ${JSON.stringify(notes2)}`);
  if (!notes2.includes('Perfect block window: 0.3 s') || g2.shield.window !== 0.3) return fail('the Wider parry window did not give 0.3 s');
  await S.key('Escape');
  await S.until('the first page again', () => wpage().page === 'workshop', 2, { paused: true });
  pg = wpage();
  note(`list after ${rows(pg)}`);
  if (rowOf(pg, 'gadget_bottlecap_shield')?.tag !== 'Equipped' || rowOf(pg, 'gadget_thread_line')?.tag === 'Equipped') return fail(`rows after ${rows(pg)}`);
  await S.key('Escape');
  await S.until('the workshop to close', () => !wpage().visible && !D.clock().paused, 3, { paused: true });
  return { ok: true, log, summary: { prompts, gadgets: sv.gadgets, window: g2.shield.window } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log, summary: log.slice(-8).join(' | ') };
}
