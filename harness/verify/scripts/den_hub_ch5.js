// P6-010 Chapter 5 in the den hub. Debug only to get there (reset the save, a debug save, the hub entry, Haru put at a
// den anchor); the card and the shop pages are input.
// - With M40 done (the Chapter 4 scenes heard) the first hub visit plays the Chapter 5 intro once (den:event ch5_intro,
//   Ginko's CH5_010 "Sirens at the noren"); the den is not raided yet and Tetsu is on his mat; her card names M41 Sirens
//   with her CH5.json card text and her M41 line; Start is live (M41 is built since P6-012; an unbuilt job's Start would be
//   "Coming soon" and a press would start nothing) (shot den_hub_ch5_m41). The Chapter 5 start, M41's loading screen (P7-205; the start card is merged into it): Chapter 5, 溝の誓い, Oath of the Gutter over Sirens (shot den_hub_ch5_load).
// - With M41 (and the held back M42) done: the den is raided (den().look.raided, the dressing up, Tetsu not in the clan),
//   Ginko's CH5_100 "Gas on the walls" plays; at Tetsu's empty mat there is no Talk to Tetsu (shot den_hub_ch5_raided), the
//   knocked over bowls by Obaa Miso's stove (shot den_hub_ch5_bowls); the next job is M43 Kujo Facility, built with a live
//   Start (P6-017) (shot den_hub_ch5_m43); Obaa Miso's shop opens with her broken bowls line, lists the gold aviators and the pantry sells the
//   miso dab (shot den_hub_ch5_shop).
// - With the ending flag (ch5_ending) the den is clean again, Tetsu is back on his mat and Ginko wears his haori (shot
//   den_hub_ch5_ginko_haori, her card's two-shot; den_hub_ch5_ginko_haori_close). Still close looks at the dressing:
//   den_hub_ch5_bowls_close, den_hub_ch5_mat_close.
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
const CH4 = ['M31', 'M33', 'M35', 'M38', 'M40'];
const CARDS = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start', 'ch4_complete'];
const SEEN = ['den_miso_runner', 'ch3_intro', 'den_after_M30', 'ch3_outro', 'ch4_intro', 'ch4_outro'];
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
/** The card for a job: title, Ginko's card text and quote, Chapter 5, and Start Coming soon while it is not built. */
const checkCard = (card, b, title, text, quote) => {
  note(`card ${card.title}: ${JSON.stringify(card.items.map((it) => `${it.id}${it.tag ? ` [${it.tag}]` : ''}${it.disabled ? ' disabled' : ''}`))}`);
  if (card.title !== title) return `card title ${card.title}, expected ${title}`;
  if (!card.text.includes(text)) return `the card does not show Ginko's card text "${text}": ${card.text}`;
  if (quote && !card.text.includes(quote)) return `the card does not quote Ginko's line "${quote}": ${card.text}`;
  if (!card.text.includes('Chapter 5')) return `the card kicker does not say Chapter 5: ${card.text}`;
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

const look = () => den().look || {};
const clanIds = () => den().clan.map((c) => c.id);
/** Lets the den's due story scenes play out (each line ends) so a shot has no subtitle over it. */
const quiet = async (t0, dialogues) => {
  for (const id of dialogues) await S.until(`${id} to end`, () => endSince(t0, id), 20);
  await S.until('no line playing', () => !subtitle(), 6);
};

try {
  D.mission('resetSave');
  D.ui('den', { save: { completed: [...CH1, ...CH2, ...CH3, ...CH4], eventsSeen: SEEN, cardsSeen: CARDS, cheese: 400, gadgets: { owned: ['thread_line'], equipped: 'thread_line', upgrades: {} } } });
  const t0 = S.clock().t;
  await enterHub('the den hub after M40');

  // ---- The Chapter 5 intro plays once on this visit: Ginko first, then Haru.
  await S.until("Ginko's Chapter 5 line", () => lineSince(t0, 'CH5_010'), 6);
  if (JSON.stringify(denEvents(t0)) !== '["ch5_intro"]') return fail(`den:event ${JSON.stringify(denEvents(t0))}`);
  await S.waitSim(0.8);
  const sub0 = subtitle();
  note(`subtitle "${sub0}"`);
  if (!sub0 || !sub0.includes('Sirens at the noren')) return fail(`no subtitle for Ginko's Chapter 5 line: ${sub0}`);
  await quiet(t0, ['CH5_intro']);
  if (!D.mission('save').eventsSeen.includes('ch5_intro')) return fail('the save does not mark ch5_intro seen');
  note(`after M40: look ${JSON.stringify(look())} clan ${JSON.stringify(clanIds())}`);
  if (look().raided || den().aftermath) return fail(`the den is raided before M41: ${JSON.stringify(look())}`);
  if (!clanIds().includes('tetsu')) return fail(`Tetsu is not on his mat before M41: ${JSON.stringify(clanIds())}`);

  // ---- Ginko's card: M41.
  const b41 = den().next;
  note(`den next ${b41.id} "${b41.title}" chapter ${b41.chapter} built ${b41.built}`);
  if (b41.id !== 'M41' || b41.chapter !== 5) return fail(`Ginko's next job is ${b41.id} (chapter ${b41.chapter}), expected M41`);
  const c41 = await openCard();
  const e41 = checkCard(c41, b41, 'Sirens', "Carry Tetsu's oath scroll", 'Slowly. Bulky means no squeezing.');
  if (e41) return fail(e41);
  await S.shot('den_hub_ch5_m41');
  const p41 = await pressStart(b41);
  if (p41) return fail(p41);
  await closeCard();

  // ---- P7-205: the Chapter 5 start is M41's loading screen (P7-175 merged the start card into it: the chapter's number and
  // name over the mission title, no card of its own). Staged with debug loadingDemo (M41's card, as its first start shows it).
  D.ui('loadingDemo', { mission: 'M41', title: 'Sirens', progress: 0.5 });
  const loadArt = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
  await S.until('the loading screen and its key art', () => ui().loading.visible && loadArt().length > 0 && loadArt().every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 10000 });
  const lc = ui().loading;
  note(`chapter start (loading screen): ${lc.kicker} | ${lc.title} | art ${lc.image}`);
  if (lc.chapter !== 5 || lc.chapterName !== 'Oath of the Gutter' || !(lc.kicker || '').includes('溝の誓い') || lc.title !== 'Sirens') return fail(`chapter start loading screen ${JSON.stringify(lc)}`);
  await S.uiIdle('the screen to settle');
  await window.__shot('den_hub_ch5_load');
  D.ui('loadingDemo', { hide: true });
  await S.until('the loading screen to go', () => !ui().loading.visible, 4, { paused: true, wallMs: 8000 });

  // ---- M41 (and the held back M42) done: the raided den, Ginko on the damage, no Tetsu.
  D.ui('den', { save: { completed: ['M41', 'M42'] } });
  const t1 = S.clock().t;
  await enterHub('the den hub after M41');
  note(`after M41: look ${JSON.stringify(look())} clan ${JSON.stringify(clanIds())} aftermath ${JSON.stringify(den().aftermath)}`);
  if (!look().raided || !den().aftermath) return fail(`the den is not raided after M41: ${JSON.stringify(look())}`);
  if (clanIds().includes('tetsu') || look().tetsuHome) return fail(`Tetsu stands in the raided den: ${JSON.stringify(clanIds())}`);
  await S.until("Ginko's raid line", () => lineSince(t1, 'CH5_100'), 8);
  await S.waitSim(0.8);
  const sub1 = subtitle();
  note(`subtitle "${sub1}"`);
  if (!sub1 || !sub1.includes('Gas on the walls')) return fail(`no subtitle for Ginko's raid line: ${sub1}`);
  if (JSON.stringify(denEvents(t1)) !== '["den_ginko_ch5_1"]') return fail(`den:event after M41 ${JSON.stringify(denEvents(t1))}`);
  await quiet(t1, ['CH5_den_ginko_1']);
  // Tetsu's mat is empty: no Talk to Tetsu there.
  await stand('hub_at_tetsu');
  await S.waitSim(0.6);
  if (prompt().includes('Tetsu')) return fail(`a Tetsu prompt at his empty mat: ${prompt()}`);
  await S.uiIdle('the den to settle');
  await S.shot('den_hub_ch5_raided');
  await stand('hub_at_miso');
  await S.waitSim(0.4);
  await S.uiIdle('the den to settle');
  await S.shot('den_hub_ch5_bowls');
  // The next job: M43.
  const b43 = den().next;
  if (b43.id !== 'M43') return fail(`after M41 the next job is ${b43.id}, expected M43 (held back M42 never shows)`);
  if (!b43.built) return fail('M43 is not built in the story flow (P6-017: its card starts it)');
  const c43 = await openCard();
  const e43 = checkCard(c43, b43, 'Kujo Facility', 'Karasu counted the white vans', 'Cold light, cameras, staff who see well.');
  if (e43) return fail(e43);
  await S.shot('den_hub_ch5_m43');
  const p43 = await pressStart(b43);
  if (p43) return fail(p43);
  await closeCard();

  // Obaa Miso's shop: her broken bowls line, the gold aviators, the miso dab on the pantry page.
  await stand('shop_stall');
  await S.until('the Shop prompt', () => prompt().endsWith('Shop'), 3);
  await S.press('interact');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await S.uiIdle('the shop to draw in');
  await S.until("Obaa Miso's bowls line", () => /Half my bowls are broken/.test(document.querySelector('.den-shop .brief-quote')?.textContent || ''), 2, { paused: true, wallMs: 5000 });
  const rows = den().shop.page.items.map((it) => it.id);
  note(`shop rows ${JSON.stringify(rows)}`);
  if (!rows.some((r) => r.includes('aviators_gold'))) return fail(`the shop does not list the gold aviators after M41: ${JSON.stringify(rows)}`);
  if (rows.some((r) => r.includes('silent_bell'))) return fail('the shop sells the silent bell (M49 reward only)');
  for (let i = 0; i < 12 && den().shop.page.focus !== 'pantry'; i++) await S.key('ArrowDown');
  if (den().shop.page.focus !== 'pantry') return fail(`could not focus the Pantry goods row (${den().shop.page.focus})`);
  await S.key('Enter');
  await S.until('the pantry page', () => den().shop.page.page === 'shop_pantry', 2, { paused: true });
  await S.uiIdle('the pantry page to draw in');
  const goods = den().shop.page.items.filter((it) => it.id.startsWith('buy_')).map((it) => it.id.slice(4));
  note(`pantry goods ${JSON.stringify(goods)}`);
  if (!goods.includes('miso_dab')) return fail(`the Chapter 5 pantry does not sell the miso dab: ${JSON.stringify(goods)}`);
  for (let i = 0; i < 24 && den().shop.page.focus !== 'buy_miso_dab'; i++) await S.key('ArrowDown');
  await S.uiIdle('the list to scroll');
  await S.until('the pantry icons to load', () => [...document.querySelectorAll('.den-shop .row-icon img')].every((i) => i.complete && i.naturalWidth > 0), 3, { paused: true, wallMs: 8000 });
  await window.__shot('den_hub_ch5_shop');
  for (let i = 0; i < 3 && den().shop.page.visible; i++) await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible, 3, { paused: true });
  // Close looks at the dressing (a still camera, for the review): Obaa Miso's knocked over bowls, Tetsu's empty mat.
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.setCamera({ pos: [-0.05, 0.28, -0.85], target: [-0.45, 0.0, -1.45] });
  await S.frames(6);
  await window.__shot('den_hub_ch5_bowls_close');
  D.setCamera({ pos: [3.0, 0.3, 0.3], target: [3.6, 0.05, 1.3] });
  await S.frames(6);
  await window.__shot('den_hub_ch5_mat_close');
  D.ui('setting', { path: 'access.subtitles', value: true });

  // ---- The ending flag: the den is clean, Tetsu is home, Ginko wears his haori.
  D.ui('den', { save: { eventsSeen: [...D.mission('save').eventsSeen, 'ch5_ending'] } });
  await enterHub('the den hub after the ending');
  note(`after the ending: look ${JSON.stringify(look())} clan ${JSON.stringify(clanIds())}`);
  if (look().raided || den().aftermath) return fail(`the den is still raided after the ending: ${JSON.stringify(look())}`);
  if (!clanIds().includes('tetsu')) return fail(`Tetsu is not home after the ending: ${JSON.stringify(clanIds())}`);
  if (!look().ginkoHaori || look().ginkoBody !== 'cosmetic:haori_ginko') return fail(`Ginko does not wear the haori: ${JSON.stringify(look())}`);
  // Ginko's card two-shot shows her in the haori beside Haru.
  await openCard();
  await S.shot('den_hub_ch5_ginko_haori');
  await closeCard();
  // And close on her (a still camera, for the review).
  const g = den().clan.find((c) => c.id === 'ginko');
  D.setCamera({ pos: [g.pos[0] - 0.42, 0.16, g.pos[2] - 0.3], target: [g.pos[0], 0.05, g.pos[2]] });
  await S.frames(6);
  await window.__shot('den_hub_ch5_ginko_haori_close');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
