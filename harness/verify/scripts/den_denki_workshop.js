// P3-018 Denki's workshop, keyboard. A debug save after M18: 40 cheese, the Thread-Line owned and in the slot, the three M18
// parts (spring, LED bead, wire coil), Chapter 1 and M11, M16, M17, M18 done, every den story line seen. In the den hub Haru
// stands at Denki's bench (anchor denki_bench, staged by respawn), the Workshop prompt shows, E opens the workshop: the purse,
// the three parts as chips, Denki's CH2.json line with his portrait, the Thread-Line row with its icon (Equipped), Leave
// (shot den_workshop_page). Enter opens the Thread-Line page: hook range 3 m, the Long line row (30 cheese) can be built
// (shot den_workshop_gadget). Enter builds it: 10 cheese left, the parts used, the save's upgrade, the purchase jingle, the
// row says Built, the page says hook range 4 m and the player's Thread-Line reaches 4 m (shot den_workshop_built). Escape
// goes back to the first page, Escape again closes it and the game runs. Window size from the scenario (1280 x 720).
// window.__workshopTag names the shots of a second run (the 1920 x 1080 step). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const tag = window.__workshopTag || '';
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const wpage = () => den().workshop.page;
const prompt = () => (ui().hud.prompt || '').trim();
const rowOf = (page, id) => page.items.find((it) => it.id === id);
const focusRow = async (read, id) => {
  for (let i = 0; i < 12 && read().focus !== id; i++) await S.key('ArrowDown');
  if (read().focus !== id) throw new Error(`could not focus ${id} with the arrow keys (focus ${read().focus})`);
};
/** The workshop panel fits the window: on screen, no clipped label, no scroll bar. */
const fits = (what) => {
  const panel = document.querySelector('.den-workshop .menu-panel').getBoundingClientRect();
  if (panel.left < 0 || panel.right > innerWidth || panel.top < 0 || panel.bottom > innerHeight) return `${what}: the panel is off screen`;
  for (const el of document.querySelectorAll('.den-workshop .menu-row .label, .den-workshop .menu-row .tag, .den-workshop .shop-purse, .den-workshop .workshop-part')) {
    if (el.scrollWidth > el.clientWidth + 1) return `${what}: "${el.textContent}" is clipped`;
  }
  const list = document.querySelector('.den-workshop .menu-list');
  if (list.scrollHeight > list.clientHeight + 1) return `${what}: the list needs a scroll bar at ${innerWidth} x ${innerHeight} (${list.scrollHeight} > ${list.clientHeight})`;
  const rat = D.region('ratDrawn');
  note(`${what}: rat ${rat && [rat.x0, rat.y0, rat.x1, rat.y1].map(Math.round)}, card left ${Math.round(panel.left)}`);
  if (!rat || !(rat.x1 < panel.left - 8) || rat.x0 < 0) return `${what}: Haru is under the workshop card`;
  return null;
};
const iconsIn = () => S.until('the icons to load', () => [...document.querySelectorAll('.den-workshop img')].every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true });
try {
  D.mission('resetSave');
  const done = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18'];
  const seen = ['den_miso_runner', 'den_ch2_arcade', 'den_ch2_pest', 'den_ch2_tetsu', 'den_ch2_denki'];
  D.ui('den', { save: { cheese: 40, completed: done, owned: [], equipped: {}, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start'], eventsSeen: seen, parts: { spring: 1, led_bead: 1, wire_coil: 1 }, gadgets: { owned: ['thread_line'], equipped: 'thread_line', upgrades: {} } } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  note(`window ${innerWidth} x ${innerHeight}, workshop open ${den().workshop.open}, spot ${JSON.stringify(den().workshop.spot)}`);
  if (D.region('gadget').range !== 3) return fail(`hook range before the upgrade ${D.region('gadget').range}`);

  // ---- The bench: E opens the workshop.
  D.respawn('denki_bench');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Workshop prompt', () => prompt().endsWith('Workshop'), 3);
  await S.key('KeyE');
  await S.until('the workshop', () => wpage().visible, 3, { paused: true });
  await S.uiIdle('the workshop to draw in');
  await iconsIn();
  let pg = wpage();
  note(`workshop: cheese ${pg.cheese}, parts ${JSON.stringify(pg.parts)}, focus ${pg.focus}, rows ${JSON.stringify(pg.items.map((it) => `${it.id} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}${it.icon ? ' icon' : ''}`))}`);
  if (!D.clock().paused || ui().screen !== 'play') return fail('the game is not paused under the workshop');
  const tl = rowOf(pg, 'gadget_thread_line');
  if (!tl || tl.tag !== 'Equipped' || tl.disabled || !tl.icon) return fail(`Thread-Line row ${JSON.stringify(tl)}`);
  if (!rowOf(pg, 'leave')) return fail('no Leave row');
  if (JSON.stringify(pg.parts) !== '[{"id":"spring","n":1},{"id":"led_bead","n":1},{"id":"wire_coil","n":1}]') return fail(`parts ${JSON.stringify(pg.parts)}`);
  const chips = [...document.querySelectorAll('.den-workshop .workshop-part')].map((c) => c.textContent);
  if (JSON.stringify(chips) !== '["Spring","LED bead","Wire coil"]') return fail(`part chips ${JSON.stringify(chips)}`);
  const quote = document.querySelector('.den-workshop .brief-quote');
  const quoteText = quote ? quote.textContent : '';
  note(`quote: ${quoteText}`);
  if (!/Denki/.test(quoteText) || !/Spring plus bead plus coil/.test(quoteText)) return fail(`Denki's line is missing (${quoteText})`);
  if (!document.querySelector('.den-workshop .brief-portrait')) return fail("Denki's portrait is missing");
  if (!/40/.test(document.querySelector('.den-workshop .shop-purse').textContent)) return fail('the purse does not show 40');
  const f1 = fits('first page');
  if (f1) return fail(f1);
  await S.uiIdle('the workshop to settle');
  await window.__shot(`den_workshop_page${tag}`);

  // ---- The Thread-Line page.
  await focusRow(wpage, 'gadget_thread_line');
  await S.key('Enter');
  await S.until('the Thread-Line page', () => wpage().page === 'gadget_thread_line', 2, { paused: true });
  await S.uiIdle('the gadget page to draw in');
  await iconsIn();
  pg = wpage();
  note(`gadget page: focus ${pg.focus}, rows ${JSON.stringify(pg.items.map((it) => `${it.id} ${it.label} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}`))}`);
  if (!pg.items.some((it) => it.kind === 'note' && it.label === 'Hook range: 3 m')) return fail('the gadget page does not say hook range 3 m');
  const up0 = rowOf(pg, 'upgrade_thread_line_long');
  if (!up0 || up0.label !== 'Long line' || up0.tag !== '30' || up0.disabled) return fail(`Long line row ${JSON.stringify(up0)}`);
  const need = rowOf(pg, 'upgrade_thread_line_long_note');
  if (!need || !/a spring, an LED bead and a wire coil/.test(need.label)) return fail(`the parts note ${JSON.stringify(need)}`);
  const f2 = fits('gadget page');
  if (f2) return fail(f2);
  await window.__shot(`den_workshop_gadget${tag}`);

  // ---- Enter builds the Long line.
  const b0 = den().workshop.built.length;
  await focusRow(wpage, 'upgrade_thread_line_long');
  await S.key('Enter');
  await S.uiIdle('the page to redraw');
  const sv = D.mission('save');
  const w = den().workshop;
  pg = w.page;
  const built = w.built.slice(b0);
  note(`built ${JSON.stringify(built)}; save cheese ${sv.cheese}, parts ${JSON.stringify(sv.parts)}, upgrades ${JSON.stringify(sv.gadgets.upgrades)}; rows ${JSON.stringify(pg.items.map((it) => `${it.id} ${it.label} [${it.tag || ''}]${it.disabled ? ' disabled' : ''}`))}`);
  if (sv.cheese !== 10) return fail(`cheese after the upgrade ${sv.cheese} (want 10)`);
  if (JSON.stringify(sv.parts) !== '{}') return fail(`parts after the upgrade ${JSON.stringify(sv.parts)}`);
  if (sv.gadgets.upgrades.thread_line_long !== 1) return fail(`upgrades ${JSON.stringify(sv.gadgets.upgrades)}`);
  if (built.length !== 1 || built[0].id !== 'thread_line_long' || built[0].sfx !== 'sfx_ui_purchase' || built[0].spent !== 30) return fail(`build log ${JSON.stringify(built)}`);
  const up1 = rowOf(pg, 'upgrade_thread_line_long');
  if (!up1 || up1.tag !== 'Built' || !up1.disabled) return fail(`Long line row after building ${JSON.stringify(up1)}`);
  if (!pg.items.some((it) => it.kind === 'note' && it.label === 'Hook range: 4 m')) return fail('the gadget page does not say hook range 4 m');
  if (!/None yet/.test(document.querySelector('.den-workshop .workshop-parts').textContent)) return fail('the parts strip still lists parts');
  const g = D.region('gadget');
  note(`player gadget ${g.gadget}, range ${g.range}`);
  if (g.gadget !== 'thread_line' || g.range !== 4) return fail(`the player's Thread-Line range is ${g.range} (want 4)`);
  // A second build is refused (debug path too).
  D.ui('den', { upgrade: 'thread_line_long' });
  if (D.mission('save').cheese !== 10) return fail('the Long line was built twice');
  const f3 = fits('built page');
  if (f3) return fail(f3);
  await window.__shot(`den_workshop_built${tag}`);

  // ---- Escape: back to the first page, then closed.
  await S.key('Escape');
  await S.until('the first workshop page again', () => wpage().visible && wpage().page === 'workshop', 2, { paused: true });
  const tl2 = rowOf(wpage(), 'gadget_thread_line');
  if (!tl2 || tl2.tag !== 'Equipped') return fail(`Thread-Line row after building ${JSON.stringify(tl2)}`);
  await S.key('Escape');
  await S.until('the workshop to close', () => !wpage().visible && !D.clock().paused, 3, { paused: true });
  if (ui().screen !== 'play') return fail(`Escape over the workshop gave screen ${ui().screen}`);
  return { ok: true, log, summary: { cheese: sv.cheese, parts: sv.parts, upgrades: sv.gadgets.upgrades, range: g.range } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log };
}
