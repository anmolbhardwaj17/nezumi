// P3-021 Chapter 2 in the den hub. Debug only to get there (reset the save, a debug save with Chapter 1 done, the hub
// entry, Haru put in front of Obaa Miso); the talk and the card pages are input.
// - With M10 done the first hub visit plays Ginko's Chapter 2 line (den:event den_ch2_arcade, CH2_070) once (shot
//   den_hub_ch2_ginko), and her card names M11 Golden Dragon with its Ginko line; not built, Start is "Coming soon" and
//   disabled, and pressing on it never starts a mission (shot den_hub_ch2_m11).
// - Obaa Miso's Talk says her Chapter 2 line (CH2_090) (shot den_hub_ch2_miso).
// - With M11 and the held back M12 and M13 done, the next visit plays Ginko's pest control line (CH2_060), her card names
//   M16 White Vans (shot den_hub_ch2_m16), and Mission select shows Chapter 2 "1 of 5" with only M11 (shot
//   den_hub_ch2_select).
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const lineSince = (t0, line) => D.events().some((e) => e.type === 'dialogue:line' && e.t >= t0 && e.data && e.data.line === line);
const endSince = (t0, id) => D.events().some((e) => e.type === 'dialogue:end' && e.t >= t0 && e.data && e.data.id === id);
const subtitle = () => {
  const box = document.querySelector('.subtitle-box');
  return box && !box.hidden ? box.textContent || '' : null;
};
const enterHub = async (what) => {
  await D.ui('den', { enter: true });
  await S.until(what, () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
};
// Move input is camera relative: each frame turns the world direction to the target into stick axes (den_hub_continue).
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
      if ((ui().hud.prompt || '').includes('Talk to Ginko') && d < spot.radius) {
        ok = true;
        break;
      }
      move(spot.pos[0] - p[0], spot.pos[2] + 0.15 - p[2]);
      await S.frames(1);
    }
  } finally {
    D.input('move', null);
  }
  if (!ok) throw new Error(`no Talk to Ginko prompt: at ${D.state().player.pos}, prompt ${ui().hud.prompt}`);
  await S.press('interact');
  await S.until('the briefing card', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the card to draw in');
  const tc = den().talkCamera;
  note(`briefing two-shot ${JSON.stringify(tc)}`);
  if (!tc || tc.kind !== 'card') throw new Error(`no briefing two-shot: ${JSON.stringify(tc)}`);
  return den().card;
};
const closeCard = async () => {
  for (let i = 0; i < 3 && den().card.visible; i++) await S.key('Escape');
  await S.until('the card to close', () => !den().card.visible, 3, { paused: true });
};
/** The card for a job: its title, Ginko's quote, and Start as the build state says (Coming soon when not built). */
const checkCard = (card, b, title, quote) => {
  note(`card ${card.title}: ${JSON.stringify(card.items)} footnote ${card.footnote}`);
  if (card.title !== title) return `card title ${card.title}, expected ${title}`;
  if (!card.text.includes(quote)) return `the card does not quote Ginko's line "${quote}": ${card.text}`;
  const start = card.items.find((it) => it.id === 'start');
  if (!start) return 'no Start row';
  if (!b.built && (!start.disabled || start.tag !== 'Coming soon')) return `Start on the unbuilt ${b.id} should be disabled Coming soon: ${JSON.stringify(start)}`;
  if (b.built && start.disabled) return `Start on the built ${b.id} is disabled`;
  return null;
};

try {
  D.mission('resetSave');
  // Chapter 1 done (the runner invite already heard), between missions.
  D.ui('den', { save: { completed: CH1, eventsSeen: ['den_miso_runner'], cardsSeen: ['ch1_start', 'ch1_complete'] } });
  const t0 = S.clock().t;
  await enterHub('the den hub after M10');

  // ---- Ginko's Chapter 2 line plays once on this visit.
  await S.until("Ginko's Chapter 2 line", () => lineSince(t0, 'CH2_070'), 6);
  const ev = D.events().filter((e) => e.t >= t0 && e.type === 'den:event').map((e) => e.data.type);
  note(`den events ${JSON.stringify(ev)}`);
  if (JSON.stringify(ev) !== '["den_ch2_arcade"]') return fail(`den:event ${JSON.stringify(ev)}`);
  await S.waitSim(0.8);
  const sub = subtitle();
  note(`subtitle "${sub}"`);
  if (!sub || !sub.includes('Brown rats are watching the arcade')) return fail(`no subtitle for Ginko's line: ${sub}`);
  await S.shot('den_hub_ch2_ginko');
  await S.until('the line to end', () => endSince(t0, 'CH2_den_ginko_2'), 10);
  if (!D.mission('save').eventsSeen.includes('den_ch2_arcade')) return fail('the save does not mark den_ch2_arcade seen');

  // ---- Ginko's card: M11 Golden Dragon.
  const b11 = den().next;
  note(`den next ${b11.id} "${b11.title}" chapter ${b11.chapter} built ${b11.built}; corner ${JSON.stringify(den().corner)}`);
  if (b11.id !== 'M11' || b11.chapter !== 2) return fail(`Ginko's next job is ${b11.id} (chapter ${b11.chapter}), expected M11`);
  const c11 = await openCard();
  const e11 = checkCard(c11, b11, 'Golden Dragon', 'Golden Dragon. Loud, bright and full of steel balls. Perfect for us.');
  if (e11) return fail(e11);
  if (!c11.text.includes('Chapter 2')) return fail(`the card kicker does not say Chapter 2: ${c11.text}`);
  await S.shot('den_hub_ch2_m11');
  if (!b11.built) {
    // Up to Start and press (the focus skips the disabled row, so a press lands elsewhere or nowhere): nothing starts.
    for (let i = 0; i < 3; i++) await S.key('ArrowUp');
    note(`focus after ArrowUp ${den().card.focus}`);
    if (den().card.focus === 'start') {
      await S.key('Enter');
      await S.frames(20);
    }
    const st = D.mission('state').status;
    if (!den().active || (st !== 'idle' && st !== 'none' && st !== 'complete' && st !== undefined)) return fail(`a press on Coming soon started something: hub ${den().active}, mission ${st}`);
    if (!den().card.visible) return fail('the card closed on a press on Coming soon');
  }
  await closeCard();

  // ---- Obaa Miso's Chapter 2 Talk line.
  D.respawn('hub_at_miso');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Talk to Obaa Miso prompt', () => (ui().hud.prompt || '').includes('Talk to Obaa Miso'), 3);
  const tm = S.clock().t;
  await S.press('interact');
  await S.until("Miso's Chapter 2 line", () => lineSince(tm, 'CH2_090'), 4);
  await S.waitSim(0.8);
  if (!subtitle()) return fail('no subtitle for Miso');
  await S.shot('den_hub_ch2_miso');
  await S.until('Miso to finish', () => endSince(tm, 'CH2_den_miso_2'), 10);

  // ---- M11 and the held back M12 and M13 done: the pest control line and the M16 card.
  D.ui('den', { save: { completed: ['M11', 'M12', 'M13'] } });
  const t1 = S.clock().t;
  await enterHub('the den hub after M11');
  await S.until("Ginko's pest control line", () => lineSince(t1, 'CH2_060'), 6);
  const ev1 = D.events().filter((e) => e.t >= t1 && e.type === 'den:event').map((e) => e.data.type);
  if (JSON.stringify(ev1) !== '["den_ch2_pest"]') return fail(`den:event after M11 ${JSON.stringify(ev1)}`);
  await S.until('the line to end', () => endSince(t1, 'CH2_den_ginko_1'), 10);
  const b16 = den().next;
  note(`den next ${b16.id} "${b16.title}" built ${b16.built}`);
  if (b16.id !== 'M16') return fail(`Ginko's next job is ${b16.id}, expected M16 (held back M12 and M13 never show)`);
  const c16 = await openCard();
  const e16 = checkCard(c16, b16, 'White Vans', 'White vans. Kujo Pest Control. They are laying bait in the alley.');
  if (e16) return fail(e16);
  await S.shot('den_hub_ch2_m16');

  // ---- Mission select: Chapter 2 counts only its core missions; M12 and M13 never show.
  const sel = c16.items.find((it) => it.id === 'select');
  if (!sel || sel.tag !== '8 done') return fail(`Mission select tag ${sel && sel.tag}, expected 8 done (7 + M11)`);
  for (let i = 0; i < 4 && den().card.focus !== 'select'; i++) await S.key('ArrowDown');
  if (den().card.focus !== 'select') return fail(`focus ${den().card.focus}, expected select`);
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  const items = den().card.items;
  const heads = items.filter((it) => it.kind === 'heading').map((it) => it.label);
  const rows = items.filter((it) => it.id.startsWith('replay_')).map((it) => it.id);
  note(`select headings ${JSON.stringify(heads)} rows ${JSON.stringify(rows)}`);
  if (!heads.some((h) => /Chapter 1/.test(h) && /7 of 7/.test(h))) return fail(`no Chapter 1 "7 of 7" heading: ${JSON.stringify(heads)}`);
  if (!heads.some((h) => /Chapter 2/.test(h) && /1 of 5/.test(h))) return fail(`no Chapter 2 "1 of 5" heading: ${JSON.stringify(heads)}`);
  if (rows.some((r) => /M1[2-5]|M19/.test(r))) return fail(`a held back mission shows: ${JSON.stringify(rows)}`);
  if (!rows.includes('replay_M11')) return fail(`M11 is not in the select: ${JSON.stringify(rows)}`);
  // Down to Back at the end of the list so the Chapter 2 rows are on screen.
  for (let i = 0; i < 12 && den().card.focus !== 'select_back'; i++) await S.key('ArrowDown');
  await S.uiIdle('the list to scroll');
  await S.shot('den_hub_ch2_select');
  await closeCard();
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
