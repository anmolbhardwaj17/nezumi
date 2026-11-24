// P4-017 Chapter 3 in the den hub. Debug only to get there (reset the save, a debug save, the hub entry, Haru put at
// the stall); the card and the shop pages are input.
// - With M20 done the first hub visit plays the Chapter 3 intro once (den:event ch3_intro, Ginko's CH3_010 "The capsule
//   is gone") (shot den_hub_ch3_ginko); her card names M22 A Crow Wants Shiny Things with her card text and her line;
//   not built, Start is "Coming soon" and a press starts nothing (shot den_hub_ch3_m22).
// - The Chapter 3 start, M22's loading screen (debug loadingDemo; P7-175 merged the start card into it, P7-205): Chapter 3,
//   白猫, The White Cat over A Crow Wants Shiny Things (shot den_hub_ch3_load).
// - With M22, M23 and M24 done (and the held back M21 and M25), the next visit plays den_after_M24 (CH3_100), her card
//   names M26 Steam (shot den_hub_ch3_m26), Obaa Miso's pantry page sells the Chapter 3 goods: inari skin, dashi drop,
//   ginger sliver and soy drop (shot den_hub_ch3_shop).
// - P4-037: Tetsu's Talk says his Chapter 3 line after M24 (CH3_310) (shot den_hub_ch3_tetsu); Obaa Miso's shop opens with
//   her inari goods line (CH3_den_miso_shop_M24) (shot den_hub_ch3_shop_line).
// - With every Chapter 3 core job done, the den plays den_after_M30 then the outro, the corner says Made Rat (shot
//   den_hub_ch3_made_rat) and Mission select shows Chapter 3 "7 of 7" without M21, M25, M29.
// Nothing shown names Shiro before M27 (card titles, card text, subtitles).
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
const CARDS = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete'];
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
/** The card for a job: title, Ginko's card text and quote, Chapter 3, and Start Coming soon while it is not built. */
const checkCard = (card, b, title, text, quote) => {
  note(`card ${card.title}: ${JSON.stringify(card.items.map((it) => `${it.id}${it.tag ? ` [${it.tag}]` : ''}${it.disabled ? ' disabled' : ''}`))} footnote ${card.footnote}`);
  if (card.title !== title) return `card title ${card.title}, expected ${title}`;
  if (!card.text.includes(text)) return `the card does not show Ginko's card text "${text}": ${card.text}`;
  if (quote && !card.text.includes(quote)) return `the card does not quote Ginko's line "${quote}": ${card.text}`;
  if (!card.text.includes('Chapter 3')) return `the card kicker does not say Chapter 3: ${card.text}`;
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
const noShiro = (what, s) => (/shiro/i.test(s || '') ? `${what} names Shiro before M27: ${s}` : null);

try {
  D.mission('resetSave');
  D.ui('den', { save: { completed: [...CH1, ...CH2], eventsSeen: ['den_miso_runner'], cardsSeen: CARDS, cheese: 60 } });
  const t0 = S.clock().t;
  await enterHub('the den hub after M20');

  // ---- The Chapter 3 intro plays once on this visit: Ginko first.
  await S.until("Ginko's Chapter 3 line", () => lineSince(t0, 'CH3_010'), 6);
  if (JSON.stringify(denEvents(t0)) !== '["ch3_intro"]') return fail(`den:event ${JSON.stringify(denEvents(t0))}`);
  await S.waitSim(0.8);
  const sub = subtitle();
  note(`subtitle "${sub}"`);
  if (!sub || !sub.includes('The capsule is gone')) return fail(`no subtitle for Ginko's Chapter 3 line: ${sub}`);
  await S.shot('den_hub_ch3_ginko');
  await S.until('Tetsu to answer', () => lineSince(t0, 'CH3_020'), 10);
  await S.until('the intro to end', () => endSince(t0, 'CH3_intro'), 10);
  if (!D.mission('save').eventsSeen.includes('ch3_intro')) return fail('the save does not mark ch3_intro seen');

  // ---- Ginko's card: M22.
  const b22 = den().next;
  note(`den next ${b22.id} "${b22.title}" chapter ${b22.chapter} built ${b22.built}; corner ${JSON.stringify(den().corner)}`);
  if (b22.id !== 'M22' || b22.chapter !== 3) return fail(`Ginko's next job is ${b22.id} (chapter ${b22.chapter}), expected M22`);
  const c22 = await openCard();
  const e22 = checkCard(c22, b22, 'A Crow Wants Shiny Things', 'Karasu trades secrets for shiny things.', 'The Dobu-kai took our capsule. Karasu sees every roof. He wants three shiny things.');
  if (e22) return fail(e22);
  await S.shot('den_hub_ch3_m22');
  const p22 = await pressStart(b22);
  if (p22) return fail(p22);
  await closeCard();

  // ---- P7-205: the Chapter 3 start is M22's loading screen (P7-175 merged the start card into it: the chapter's number and
  // name over the mission title, no card of its own). Staged with debug loadingDemo (M22's card, as its first start shows it).
  D.ui('loadingDemo', { mission: 'M22', title: 'A Crow Wants Shiny Things', progress: 0.5 });
  const loadArt = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
  await S.until('the loading screen and its key art', () => ui().loading.visible && loadArt().length > 0 && loadArt().every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 10000 });
  const lc = ui().loading;
  note(`chapter start (loading screen): ${lc.kicker} | ${lc.title} | art ${lc.image}`);
  if (lc.chapter !== 3 || lc.chapterName !== 'The White Cat' || !(lc.kicker || '').includes('白猫') || lc.title !== 'A Crow Wants Shiny Things') return fail(`chapter start loading screen ${JSON.stringify(lc)}`);
  await S.uiIdle('the screen to settle');
  await window.__shot('den_hub_ch3_load');
  D.ui('loadingDemo', { hide: true });
  await S.until('the loading screen to go', () => !ui().loading.visible, 4, { paused: true, wallMs: 8000 });

  // ---- M22, M23 and M24 done (and the held back M21 and M25): den_after_M24, the M26 card, the Chapter 3 pantry.
  D.ui('den', { save: { completed: ['M21', 'M22', 'M23', 'M24', 'M25'] } });
  const t1 = S.clock().t;
  await enterHub('the den hub after M24');
  await S.until("Ginko's after M24 line", () => lineSince(t1, 'CH3_100'), 6);
  if (JSON.stringify(denEvents(t1)) !== '["den_after_M24"]') return fail(`den:event after M24 ${JSON.stringify(denEvents(t1))}`);
  for (let k = 0; k < 40 && !endSince(t1, 'CH3_den_M24'); k++) {
    const e = noShiro('a den subtitle', subtitle());
    if (e) return fail(e);
    await S.waitSim(0.5);
  }
  await S.until('the scene to end', () => endSince(t1, 'CH3_den_M24'), 10);
  const b26 = den().next;
  note(`den next ${b26.id} "${b26.title}" built ${b26.built}`);
  if (b26.id !== 'M26') return fail(`Ginko's next job is ${b26.id}, expected M26 (held back M25 never shows)`);
  const c26 = await openCard();
  const e26 = checkCard(c26, b26, 'Steam', "Thursday is Mori's bath day.", 'Thursday. Mori bathes. His notebook is in locker twelve.');
  if (e26) return fail(e26);
  const s26 = noShiro('the M26 card', c26.text) || noShiro('the M26 card title', c26.title);
  if (s26) return fail(s26);
  await S.shot('den_hub_ch3_m26');
  const p26 = await pressStart(b26);
  if (p26) return fail(p26);
  // Mission select: Chapter 3 "3 of 7" with M22, M23, M24 only.
  for (let i = 0; i < 4 && den().card.focus !== 'select'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  const heads = den().card.items.filter((it) => it.kind === 'heading').map((it) => it.label);
  const rows = den().card.items.filter((it) => it.id.startsWith('replay_')).map((it) => it.id);
  note(`select headings ${JSON.stringify(heads)} rows ${JSON.stringify(rows)}`);
  if (!heads.some((h) => /Chapter 3/.test(h) && /3 of 7/.test(h))) return fail(`no Chapter 3 "3 of 7" heading: ${JSON.stringify(heads)}`);
  if (rows.some((r) => /M21|M25|M29/.test(r))) return fail(`a held back mission shows: ${JSON.stringify(rows)}`);
  const titles = den().card.items.filter((it) => it.id.startsWith('replay_')).map((it) => it.label).join(' | ');
  if (!/The Offering Table/.test(titles)) return fail(`M23 is not "The Offering Table" in the select: ${titles}`);
  const s23 = noShiro('the mission select', titles);
  if (s23) return fail(s23);
  await closeCard();

  // P4-037: Tetsu's Chapter 3 Talk line after M24 (CH3_310, not the Courier rank line).
  D.respawn('hub_at_tetsu');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Talk to Tetsu prompt', () => prompt().includes('Talk to Tetsu'), 3);
  const tt = S.clock().t;
  await S.press('interact');
  await S.until("Tetsu's Chapter 3 line", () => lineSince(tt, 'CH3_310'), 4);
  const tTalk = den().talks.filter((t) => t.who === 'tetsu').at(-1);
  note(`tetsu talk ${JSON.stringify(tTalk)}`);
  if (!tTalk || tTalk.dialogue !== 'CH3_den_tetsu_M24') return fail(`Tetsu's Talk is not his Chapter 3 M24 line: ${JSON.stringify(tTalk)}`);
  await S.waitSim(0.8);
  const tSub = subtitle();
  note(`tetsu subtitle "${tSub}"`);
  if (!tSub || !tSub.includes('It tasted of long ago')) return fail(`no subtitle for Tetsu's Chapter 3 line: ${tSub}`);
  await S.shot('den_hub_ch3_tetsu');
  await S.until('Tetsu to finish', () => endSince(tt, 'CH3_den_tetsu_M24'), 10);
  await S.until('the follow camera back', () => den().talkCamera === null, 2);

  // Obaa Miso's shop: her Chapter 3 shop line (P4-037: the inari goods after M24), then the pantry page sells the goods.
  D.respawn('shop_stall');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Shop prompt', () => prompt().endsWith('Shop'), 3);
  await S.press('interact');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  await S.until("Obaa Miso's shop line", () => /Inari skin/.test(document.querySelector('.den-shop .brief-quote')?.textContent || ''), 2, { paused: true, wallMs: 5000 });
  const shopQuote = document.querySelector('.den-shop .brief-quote')?.textContent || '';
  note(`shop line "${shopQuote}"`);
  await window.__shot('den_hub_ch3_shop_line');
  for (let i = 0; i < 12 && den().shop.page.focus !== 'pantry'; i++) await S.key('ArrowDown');
  if (den().shop.page.focus !== 'pantry') return fail(`could not focus the Pantry goods row (${den().shop.page.focus})`);
  await S.key('Enter');
  await S.until('the pantry page', () => den().shop.page.page === 'shop_pantry', 2, { paused: true });
  await S.uiIdle('the pantry page to draw in');
  await S.until('the pantry icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 8000 });
  const goods = den().shop.page.items.filter((it) => it.id.startsWith('buy_')).map((it) => it.id.slice(4));
  note(`pantry goods ${JSON.stringify(goods)}`);
  for (const g of ['inari_skin', 'dashi_drop', 'ginger_sliver', 'soy_drop']) if (!goods.includes(g)) return fail(`the Chapter 3 pantry does not sell ${g}: ${JSON.stringify(goods)}`);
  // Down to the Chapter 3 goods (the end of the list) for the still.
  for (let i = 0; i < 14 && den().shop.page.focus !== 'buy_ginger_sliver'; i++) await S.key('ArrowDown');
  await S.uiIdle('the list to scroll');
  await window.__shot('den_hub_ch3_shop');
  for (let i = 0; i < 3 && den().shop.page.visible; i++) await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 3, { paused: true });

  // ---- Every Chapter 3 core job done: the M30 scene, the outro, Made Rat.
  D.ui('den', { save: { completed: ['M26', 'M27', 'M28', 'M30'], eventsSeen: ['den_miso_runner', 'ch3_intro', 'den_after_M24'] } });
  const t2 = S.clock().t;
  await enterHub('the den hub after M30');
  await S.until("Obaa Miso's Made Rat line", () => lineSince(t2, 'CH3_155'), 6);
  await S.waitSim(0.8);
  const corner = den().corner;
  note(`after M30: corner ${JSON.stringify(corner)}, rank ${JSON.stringify(den().rank)}, subtitle "${subtitle()}"`);
  if (den().rank.id !== 'made_rat' || !/Made Rat/.test(JSON.stringify(corner))) return fail(`the corner does not say Made Rat: ${JSON.stringify(corner)}`);
  await S.shot('den_hub_ch3_made_rat');
  await S.until('the M30 scene to end', () => endSince(t2, 'CH3_den_M30'), 20);
  await S.until('the outro', () => lineSince(t2, 'CH3_030'), 8);
  if (JSON.stringify(denEvents(t2)) !== '["den_after_M30","ch3_outro"]') return fail(`den:event after M30 ${JSON.stringify(denEvents(t2))}`);
  await S.until('the outro to end', () => endSince(t2, 'CH3_outro'), 20);
  const b31 = den().next;
  note(`den next after M30: ${b31.id} chapter ${b31.chapter}`);
  if (b31.id !== 'M31' || b31.chapter !== 4) return fail(`after M30 the next job is ${b31.id}, expected M31`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
