// P5-009 Chapter 4 in the den hub. Debug only to get there (reset the save, a debug save, the hub entry, Haru put at a
// den anchor); the card, the shop and the workshop pages are input.
// - With M30 done (the Chapter 3 scenes heard) the first hub visit plays the Chapter 4 intro once (den:event ch4_intro,
//   Ginko's CH4_010 "The Dobu-kai hold the drains") (shot den_hub_ch4_ginko); her card names M31 Into the Drowned Quarter
//   with her CH4.json card text and her M31 line; not built, Start is "Coming soon" and a press starts nothing (shot
//   den_hub_ch4_m31).
// - The Chapter 4 start, M31's loading screen (debug loadingDemo; P7-175 merged the start card into it, P7-205): Chapter 4,
//   水没区, Drowned Quarter over Into the Drowned Quarter (shot den_hub_ch4_load).
// - With M31 (and the held back M32) done: Ginko's drains line, then Kobu's question in person (Kobu stands in the den;
//   shot den_hub_ch4_kobu); the M33 card; Obaa Miso's shop opens with her eel skewer line and the pantry page sells tare
//   drop, charcoal bit, fish bone and soy drop (shot den_hub_ch4_shop); Tetsu's Talk is his Chapter 4 line.
// - With M33 done Denki's workshop lists the Bottle-cap Shield (no magnet yet) (shot den_hub_ch4_shield).
// - With M35 (and M34) done Denki boasts in person (shot den_hub_ch4_denki) and the workshop lists the Magnet Charm (shot
//   den_hub_ch4_magnet).
// - With M38 done Ginko's Gonzo line; her M40 card tells of the muster at the bridge (shot den_hub_ch4_m40); Mission select
//   shows Chapter 4 "4 of 5" with no held back job.
// - With M40 done the outro plays (then the Chapter 5 intro, P6-010) and the next job is M41 (Chapter 5).
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const CH3 = ['M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const CARDS = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete'];
const SEEN = ['den_miso_runner', 'ch3_intro', 'den_after_M30', 'ch3_outro'];
const lineSince = (t0, line) => D.events().some((e) => e.type === 'dialogue:line' && e.t >= t0 && e.data && e.data.line === line);
const endSince = (t0, id) => D.events().some((e) => e.type === 'dialogue:end' && e.t >= t0 && e.data && e.data.id === id);
const denEvents = (t0) => D.events().filter((e) => e.t >= t0 && e.type === 'den:event').map((e) => e.data.type);
const subtitle = () => {
  const box = document.querySelector('.subtitle-box');
  return box && !box.hidden ? box.textContent || '' : null;
};
const prompt = () => (ui().hud.prompt || '').trim();
const enterHub = async (what) => {
  await D.ui('den', { enter: true });
  await S.until(what, () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
};
const stand = async (anchor) => {
  D.respawn(anchor);
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
};
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
/** Walks Haru from the hub spawn to Ginko (steered every frame) until the Talk prompt is up, then Talk opens her card. */
const openCard = async () => {
  await stand('hub_spawn');
  const spot = den().clan.find((c) => c.id === 'ginko');
  const t0 = S.clock().t;
  let ok = false;
  try {
    while (S.clock().t - t0 < 12) {
      const p = D.state().player.pos;
      const d = Math.hypot(spot.pos[0] - p[0], spot.pos[2] - p[2]);
      if (prompt().includes('Talk to Ginko') && d < spot.radius) {
        ok = true;
        break;
      }
      move(spot.pos[0] - p[0], spot.pos[2] + 0.15 - p[2]);
      await S.frames(1);
    }
  } finally {
    D.input('move', null);
  }
  if (!ok) throw new Error(`no Talk to Ginko prompt: at ${D.state().player.pos}, prompt ${prompt()}`);
  await S.press('interact');
  await S.until('the briefing card', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the card to draw in');
  return den().card;
};
const closeCard = async () => {
  for (let i = 0; i < 3 && den().card.visible; i++) await S.key('Escape');
  await S.until('the card to close', () => !den().card.visible, 3, { paused: true });
};
/** The card for a job: title, Ginko's card text and quote, Chapter 4, and Start Coming soon while it is not built. */
const checkCard = (card, b, title, text, quote) => {
  note(`card ${card.title}: ${JSON.stringify(card.items.map((it) => `${it.id}${it.tag ? ` [${it.tag}]` : ''}${it.disabled ? ' disabled' : ''}`))}`);
  if (card.title !== title) return `card title ${card.title}, expected ${title}`;
  if (!card.text.includes(text)) return `the card does not show Ginko's card text "${text}": ${card.text}`;
  if (quote && !card.text.includes(quote)) return `the card does not quote Ginko's line "${quote}": ${card.text}`;
  if (!card.text.includes('Chapter 4')) return `the card kicker does not say Chapter 4: ${card.text}`;
  const start = card.items.find((it) => it.id === 'start');
  if (!start) return 'no Start row';
  if (!b.built && (!start.disabled || start.tag !== 'Coming soon')) return `Start on the unbuilt ${b.id} should be disabled Coming soon: ${JSON.stringify(start)}`;
  if (b.built && start.disabled) return `Start on the built ${b.id} is disabled`;
  return null;
};
/** A press on Start (when it can take focus) never starts an unbuilt job. */
const pressStart = async (b) => {
  if (b.built) return null;
  for (let i = 0; i < 3; i++) await S.key('ArrowUp');
  if (den().card.focus === 'start') {
    await S.key('Enter');
    await S.frames(20);
  }
  const st = D.mission('state').status;
  if (!den().active || (st !== 'idle' && st !== 'none' && st !== 'complete' && st !== undefined)) return `a press on Coming soon started something: hub ${den().active}, mission ${st}`;
  if (!den().card.visible) return 'the card closed on a press on Coming soon';
  return null;
};
/** Opens Denki's workshop at his bench and returns the gadget row ids. */
const workshopRows = async () => {
  await stand('denki_bench');
  await S.until('the Workshop prompt', () => prompt().endsWith('Workshop'), 3);
  await S.press('interact');
  await S.until('the workshop', () => den().workshop.page.visible, 3, { paused: true });
  await S.uiIdle('the workshop to draw in');
  await S.until('the icons to load', () => [...document.querySelectorAll('.den-workshop img')].every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 8000 });
  return den().workshop.page.items.filter((it) => it.id.startsWith('gadget_')).map((it) => it.id.slice(7));
};
const closeWorkshop = async () => {
  for (let i = 0; i < 4 && den().workshop.page.visible; i++) await S.key('Escape');
  await S.until('the workshop to close', () => !den().workshop.page.visible, 3, { paused: true });
};
/** Waits for a den scene's line from a guest and checks the guest stands in the den. */
const guestLine = async (t0, who, line, words, shot) => {
  const g = (den().guests || []).find((x) => x.id === who);
  note(`guests ${JSON.stringify(den().guests)}`);
  if (!g) return `${who} does not stand in the den for the scene`;
  const p = D.state().player.pos;
  const d = Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]);
  await S.until(`${who}'s line ${line}`, () => lineSince(t0, line), 14);
  await S.waitSim(0.8);
  const sub = subtitle();
  note(`${who} line ${line} at ${d.toFixed(2)} m: "${sub}"`);
  if (!sub || !sub.includes(words)) return `no subtitle for ${who}'s line: ${sub}`;
  if (d > 8) return `${who} is ${d.toFixed(1)} m from Haru (in person means within 8 m)`;
  await S.shot(shot);
  return null;
};

try {
  D.mission('resetSave');
  D.ui('den', { save: { completed: [...CH1, ...CH2, ...CH3], eventsSeen: SEEN, cardsSeen: CARDS, cheese: 60, gadgets: { owned: ['thread_line'], equipped: 'thread_line', upgrades: {} } } });
  const t0 = S.clock().t;
  await enterHub('the den hub after M30');

  // ---- The Chapter 4 intro plays once on this visit: Ginko first, then Tetsu.
  await S.until("Ginko's Chapter 4 line", () => lineSince(t0, 'CH4_010'), 6);
  if (JSON.stringify(denEvents(t0)) !== '["ch4_intro"]') return fail(`den:event ${JSON.stringify(denEvents(t0))}`);
  await S.waitSim(0.8);
  const sub = subtitle();
  note(`subtitle "${sub}"`);
  if (!sub || !sub.includes('The Dobu-kai hold the drains')) return fail(`no subtitle for Ginko's Chapter 4 line: ${sub}`);
  await S.shot('den_hub_ch4_ginko');
  await S.until('Tetsu to answer', () => lineSince(t0, 'CH4_020'), 10);
  await S.until('the intro to end', () => endSince(t0, 'CH4_intro'), 10);
  if (!D.mission('save').eventsSeen.includes('ch4_intro')) return fail('the save does not mark ch4_intro seen');

  // ---- Ginko's card: M31.
  const b31 = den().next;
  note(`den next ${b31.id} "${b31.title}" chapter ${b31.chapter} built ${b31.built}`);
  if (b31.id !== 'M31' || b31.chapter !== 4) return fail(`Ginko's next job is ${b31.id} (chapter ${b31.chapter}), expected M31`);
  const c31 = await openCard();
  const e31 = checkCard(c31, b31, 'Into the Drowned Quarter', 'The capsule came back empty.', 'Dobu-kai water. Black, cold and watched.');
  if (e31) return fail(e31);
  await S.shot('den_hub_ch4_m31');
  const p31 = await pressStart(b31);
  if (p31) return fail(p31);
  await closeCard();

  // ---- P7-205: the Chapter 4 start is M31's loading screen (P7-175 merged the start card into it: the chapter's number and
  // name over the mission title, no card of its own). Staged with debug loadingDemo (M31's card, as its first start shows it).
  D.ui('loadingDemo', { mission: 'M31', title: 'Into the Drowned Quarter', progress: 0.5 });
  const loadArt = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
  await S.until('the loading screen and its key art', () => ui().loading.visible && loadArt().length > 0 && loadArt().every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 10000 });
  const lc = ui().loading;
  note(`chapter start (loading screen): ${lc.kicker} | ${lc.title} | art ${lc.image}`);
  if (lc.chapter !== 4 || lc.chapterName !== 'Drowned Quarter' || !(lc.kicker || '').includes('水没区') || lc.title !== 'Into the Drowned Quarter') return fail(`chapter start loading screen ${JSON.stringify(lc)}`);
  await S.uiIdle('the screen to settle');
  await window.__shot('den_hub_ch4_load');
  D.ui('loadingDemo', { hide: true });
  await S.until('the loading screen to go', () => !ui().loading.visible, 4, { paused: true, wallMs: 8000 });

  // ---- M31 (and the held back M32) done: Ginko's drains line, then Kobu in person.
  D.ui('den', { save: { completed: ['M31', 'M32'] } });
  const t1 = S.clock().t;
  await enterHub('the den hub after M31');
  await stand('hub_at_kobu');
  await S.until("Ginko's drains line", () => lineSince(t1, 'CH4_060'), 8);
  const ek = await guestLine(t1, 'kobu', 'CH4_130', 'did you really swim', 'den_hub_ch4_kobu');
  if (ek) return fail(ek);
  await S.until("Kobu's scene to end", () => endSince(t1, 'CH4_den_kobu'), 10);
  if (JSON.stringify(denEvents(t1)) !== '["den_ch4_ginko_1","den_ch4_kobu"]') return fail(`den:event after M31 ${JSON.stringify(denEvents(t1))}`);
  const b33 = den().next;
  if (b33.id !== 'M33') return fail(`after M31 the next job is ${b33.id}, expected M33 (held back M32 never shows)`);
  const c33 = await openCard();
  const e33 = checkCard(c33, b33, "Gonzo's Ledger", 'Gonzo keeps a ledger', null);
  if (e33) return fail(e33);
  await closeCard();

  // Obaa Miso's shop: her eel skewer line, then the Chapter 4 goods on the pantry page.
  await stand('shop_stall');
  await S.until('the Shop prompt', () => prompt().endsWith('Shop'), 3);
  await S.press('interact');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  await S.until("Obaa Miso's eel line", () => /Eel skewer tonight/.test(document.querySelector('.den-shop .brief-quote')?.textContent || ''), 2, { paused: true, wallMs: 5000 });
  for (let i = 0; i < 12 && den().shop.page.focus !== 'pantry'; i++) await S.key('ArrowDown');
  if (den().shop.page.focus !== 'pantry') return fail(`could not focus the Pantry goods row (${den().shop.page.focus})`);
  await S.key('Enter');
  await S.until('the pantry page', () => den().shop.page.page === 'shop_pantry', 2, { paused: true });
  await S.uiIdle('the pantry page to draw in');
  await S.until('the pantry icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 8000 });
  const goods = den().shop.page.items.filter((it) => it.id.startsWith('buy_')).map((it) => it.id.slice(4));
  note(`pantry goods ${JSON.stringify(goods)}`);
  for (const g of ['tare_drop', 'charcoal_bit', 'fish_bone', 'soy_drop']) if (!goods.includes(g)) return fail(`the Chapter 4 pantry does not sell ${g}: ${JSON.stringify(goods)}`);
  for (let i = 0; i < 20 && den().shop.page.focus !== 'buy_fish_bone'; i++) await S.key('ArrowDown');
  await S.uiIdle('the list to scroll');
  await window.__shot('den_hub_ch4_shop');
  for (let i = 0; i < 3 && den().shop.page.visible; i++) await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 3, { paused: true });

  // Tetsu's Talk: his Chapter 4 water line.
  await stand('hub_at_tetsu');
  await S.until('the Talk to Tetsu prompt', () => prompt().includes('Talk to Tetsu'), 3);
  const tt = S.clock().t;
  await S.press('interact');
  await S.until("Tetsu's Chapter 4 line", () => lineSince(tt, 'CH4_110'), 4);
  await S.until('Tetsu to finish', () => endSince(tt, 'CH4_den_tetsu_1'), 10);
  await S.until('the follow camera back', () => den().talkCamera === null, 2);

  // ---- M33 done: the shield in Denki's workshop, no magnet yet.
  D.ui('den', { save: { completed: ['M33'] } });
  await enterHub('the den hub after M33');
  const rows33 = await workshopRows();
  note(`workshop after M33 ${JSON.stringify(rows33)}`);
  if (!rows33.includes('bottlecap_shield')) return fail(`no Bottle-cap Shield row after M33: ${JSON.stringify(rows33)}`);
  if (rows33.includes('magnet_charm')) return fail(`the Magnet Charm shows before M35: ${JSON.stringify(rows33)}`);
  for (let i = 0; i < 12 && den().workshop.page.focus !== 'gadget_bottlecap_shield'; i++) await S.key('ArrowDown');
  await S.uiIdle('the row to focus');
  await window.__shot('den_hub_ch4_shield');
  await closeWorkshop();

  // ---- M35 (and the held back M34) done: Denki boasts in person, the magnet joins the workshop.
  D.ui('den', { save: { completed: ['M34', 'M35'] } });
  const t3 = S.clock().t;
  await enterHub('the den hub after M35');
  await stand('hub_at_denki');
  const ed = await guestLine(t3, 'denki', 'CH4_100', 'Shield! Magnet!', 'den_hub_ch4_denki');
  if (ed) return fail(ed);
  await S.until("Denki's line to end", () => endSince(t3, 'CH4_den_denki'), 10);
  const rows35 = await workshopRows();
  note(`workshop after M35 ${JSON.stringify(rows35)}`);
  if (!rows35.includes('bottlecap_shield') || !rows35.includes('magnet_charm')) return fail(`after M35 the workshop lists ${JSON.stringify(rows35)}`);
  for (let i = 0; i < 12 && den().workshop.page.focus !== 'gadget_magnet_charm'; i++) await S.key('ArrowDown');
  await S.uiIdle('the row to focus');
  await window.__shot('den_hub_ch4_magnet');
  await closeWorkshop();

  // ---- M38 done: Ginko on Gonzo and the cat; her M40 card tells of the muster at the bridge.
  D.ui('den', { save: { completed: ['M36', 'M37', 'M38'] } });
  const t4 = S.clock().t;
  await enterHub('the den hub after M38');
  await S.until("Ginko's Gonzo line", () => lineSince(t4, 'CH4_070'), 8);
  await S.until('her line to end', () => endSince(t4, 'CH4_den_ginko_2'), 10);
  const b40 = den().next;
  note(`den next ${b40.id} "${b40.title}" built ${b40.built}`);
  if (b40.id !== 'M40') return fail(`after M38 the next job is ${b40.id}, expected M40`);
  const c40 = await openCard();
  const e40 = checkCard(c40, b40, 'King of the Gutter', 'mustered at the bridge last night', 'The Dobu-kai mustered at the bridge last night.');
  if (e40) return fail(e40);
  await S.shot('den_hub_ch4_m40');
  const p40 = await pressStart(b40);
  if (p40) return fail(p40);
  for (let i = 0; i < 4 && den().card.focus !== 'select'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  const heads = den().card.items.filter((it) => it.kind === 'heading').map((it) => it.label);
  const rows = den().card.items.filter((it) => it.id.startsWith('replay_')).map((it) => it.id);
  note(`select headings ${JSON.stringify(heads)} rows ${JSON.stringify(rows.filter((r) => /M3[1-9]|M40/.test(r)))}`);
  if (!heads.some((h) => /Chapter 4/.test(h) && /4 of 5/.test(h))) return fail(`no Chapter 4 "4 of 5" heading: ${JSON.stringify(heads)}`);
  if (rows.some((r) => /M32|M34|M36|M37|M39/.test(r))) return fail(`a held back mission shows: ${JSON.stringify(rows)}`);
  await closeCard();

  // ---- M40 done: the outro, then Chapter 5's first job.
  D.ui('den', { save: { completed: ['M39', 'M40'] } });
  const t5 = S.clock().t;
  await enterHub('the den hub after M40');
  await S.until('the Chapter 4 outro', () => lineSince(t5, 'CH4_030'), 8);
  await S.until('the outro to end', () => endSince(t5, 'CH4_outro'), 20);
  // P6-010: the Chapter 5 intro follows the outro on the same visit (den_hub_ch5 checks it).
  const ev5 = denEvents(t5);
  if (ev5[0] !== 'ch4_outro' || ev5.some((e) => e !== 'ch4_outro' && e !== 'ch5_intro')) return fail(`den:event after M40 ${JSON.stringify(ev5)}`);
  const b41 = den().next;
  note(`den next after M40: ${b41.id} chapter ${b41.chapter}`);
  if (b41.id !== 'M41' || b41.chapter !== 5) return fail(`after M40 the next job is ${b41.id}, expected M41`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
