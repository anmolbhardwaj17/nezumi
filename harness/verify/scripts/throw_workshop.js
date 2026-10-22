// P4-007 the pouch slot in Denki's workshop, keyboard. A debug save after M18 with both throwables owned: the Thread-Line in the
// gadget slot, the pepper pellet in the pouch. At Denki's bench (anchor denki_bench, staged by respawn) E opens the workshop: the
// Gadgets heading with the Thread-Line (Equipped), the Pouch heading with the pepper pellet (In pouch) and the firecracker
// (shot throw_workshop_pouch). Enter on the firecracker opens its page (Uses per job: 1, "Put in the pouch"); Enter puts it in
// the pouch: the save's pouch is the firecracker, the gadget slot still the Thread-Line, the row says In pouch (shot
// throw_workshop_page); the region's ready throwable is the firecracker. Escape twice closes it. Page-side: the body of an async
// function.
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
  D.ui('den', { save: { cheese: 40, completed: done, owned: [], equipped: {}, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start'], eventsSeen: seen, parts: {}, gadgets: { owned: ['thread_line', 'pepper_pellet', 'firecracker'], equipped: 'thread_line', pouch: 'pepper_pellet', upgrades: { thread_line_long: 1 } } } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  D.respawn('denki_bench');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  const t0 = D.region('throw');
  note(`den: ready ${t0.item} ${t0.left}/${t0.max}, throwing allowed ${t0.enabled}`);
  if (t0.enabled) return fail('throwing is allowed in the den hub');
  await S.until('the Workshop prompt', () => prompt().endsWith('Workshop'), 3);
  await S.key('KeyE');
  await S.until('the workshop', () => wpage().visible, 3, { paused: true });
  await S.uiIdle('the workshop to draw in');
  let pg = wpage();
  note(`workshop rows ${rows(pg)}`);
  const ids = pg.items.map((it) => it.id);
  if (ids.indexOf('h_pouch') < 0 || ids.indexOf('h_pouch') < ids.indexOf('gadget_thread_line')) return fail('no Pouch heading after the gadgets');
  if (rowOf(pg, 'gadget_thread_line')?.tag !== 'Equipped') return fail(`Thread-Line row ${JSON.stringify(rowOf(pg, 'gadget_thread_line'))}`);
  if (rowOf(pg, 'gadget_pepper_pellet')?.tag !== 'In pouch') return fail(`pellet row ${JSON.stringify(rowOf(pg, 'gadget_pepper_pellet'))}`);
  if (!rowOf(pg, 'gadget_firecracker') || rowOf(pg, 'gadget_firecracker').tag === 'In pouch') return fail(`firecracker row ${JSON.stringify(rowOf(pg, 'gadget_firecracker'))}`);
  const f1 = fits('first page');
  if (f1) return fail(f1);
  await window.__shot('throw_workshop_pouch');

  await focusRow('gadget_firecracker');
  await S.key('Enter');
  await S.until('the firecracker page', () => wpage().page === 'gadget_firecracker', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  pg = wpage();
  note(`firecracker page ${rows(pg)}`);
  if (!pg.items.some((it) => it.kind === 'note' && it.label === 'Uses per job: 1')) return fail('the page does not say Uses per job: 1');
  if (rowOf(pg, 'equip')?.label !== 'Put in the pouch') return fail(`equip row ${JSON.stringify(rowOf(pg, 'equip'))}`);
  await focusRow('equip');
  await S.key('Enter');
  await S.uiIdle('the page to redraw');
  pg = wpage();
  const sv = D.mission('save');
  note(`after: save gadgets ${JSON.stringify(sv.gadgets)}; rows ${rows(pg)}`);
  if (sv.gadgets.pouch !== 'firecracker' || sv.gadgets.equipped !== 'thread_line') return fail(`save gadgets ${JSON.stringify(sv.gadgets)}`);
  if (rowOf(pg, 'equip')?.label !== 'In your pouch' || rowOf(pg, 'equip')?.tag !== 'In pouch') return fail(`equip row after ${JSON.stringify(rowOf(pg, 'equip'))}`);
  const f2 = fits('firecracker page');
  if (f2) return fail(f2);
  await window.__shot('throw_workshop_page');
  const t1 = D.region('throw');
  note(`ready now: ${t1.item} ${t1.left}/${t1.max}`);
  if (t1.item !== 'firecracker' || t1.max !== 1) return fail(`the ready throwable is ${t1.item}`);
  await S.key('Escape');
  await S.until('the first page again', () => wpage().page === 'workshop', 2, { paused: true });
  pg = wpage();
  if (rowOf(pg, 'gadget_firecracker')?.tag !== 'In pouch' || rowOf(pg, 'gadget_pepper_pellet')?.tag === 'In pouch') return fail(`rows after ${rows(pg)}`);
  await S.key('Escape');
  await S.until('the workshop to close', () => !wpage().visible && !D.clock().paused, 3, { paused: true });
  return { ok: true, log, summary: { gadgets: sv.gadgets } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log, summary: log.slice(-8).join(' | ') };
}
