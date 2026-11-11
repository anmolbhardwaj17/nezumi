// P7-175: the Chapter 4 start is merged into the job's loading screen (no start card); the checks below were for the card.
// P5-010 (from P4-027's m22_card): the Chapter 4 card shows the first time M31 starts. A debug save with Chapters 1 to 3 done
// (the Chapter 4 intro already heard) enters the den hub; Ginko's card names M31 and its Start is open (M31 is built); a press
// on Start shows the Chapter 4 start card (Chapter 4, 水没区, Drowned Quarter; shot m31_chapter_card) before the job's load; the
// card goes on a click and M31 runs in the storm drains (shot m31_card_start); the save marks the card seen, so a second
// start of M31 from the card goes straight to the load (no card).
// Page-side: the body of an async function. The card and the den are driven by input (keys, a click).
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
const SEEN = ['den_miso_runner', 'ch3_intro', 'den_after_M30', 'ch3_outro', 'ch4_intro'];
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
/** Start on Ginko's open card: focus the Start row, Enter. */
const pressStart = async () => {
  for (let i = 0; i < 4 && den().card.focus !== 'start'; i++) await S.key('ArrowUp');
  if (den().card.focus !== 'start') throw new Error(`Start never took the focus (focus ${den().card.focus})`);
  await S.key('Enter');
};
const running = () => D.state().mission === 'M31' && D.mission('state').status === 'running' && D.state().region === 'storm_drains';

try {
  D.mission('resetSave');
  D.ui('den', { save: { completed: [...CH1, ...CH2, ...CH3], eventsSeen: SEEN, cardsSeen: CARDS, cheese: 60 } });
  await enterHub('the den hub after M30');
  await S.waitSim(0.6);
  const b = den().next;
  note(`den next ${b.id} "${b.title}" chapter ${b.chapter} built ${b.built}`);
  if (b.id !== 'M31' || !b.built) return fail(`Ginko's next job is ${b.id} (built ${b.built}), expected the built M31`);
  const card = await openCard();
  const start = card.items.find((it) => it.id === 'start');
  if (!start || start.disabled) return fail(`Start on M31's card is not open: ${JSON.stringify(start)}`);
  // P7-175: no Chapter 4 card: the chapter start is merged into the job's loading screen (Chapter 4, its name and
  // 水没区 over the mission's title, a tip under it). The screen is held up for the shot (debug hold, not added time).
  D.ui('loadingHold', { on: true });
  let cardSeen = false;
  try {
    await pressStart();
    await S.until('the loading screen', () => {
      if (ui().chapterCard.visible) cardSeen = true;
      return ui().loading.visible;
    }, 6, { paused: true, wallMs: 15000 });
    await S.until('the region ready under the screen', () => {
      if (ui().chapterCard.visible) cardSeen = true;
      return ui().loading.stage === 'ready';
    }, 40, { paused: true, wallMs: 90000 });
    await S.until('the key art to load', () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')].every((i) => i.complete && i.naturalWidth > 0), 2, { paused: true, wallMs: 10000 });
    const ld = ui().loading;
    note(`loading screen: ${ld.kicker} | name ${ld.chapterName} | ${ld.title} | tip ${ld.tipId} | art ${ld.art}`);
    if (cardSeen) return fail('a chapter card showed before the load (it is merged into the loading screen)');
    if (ld.chapter !== 4 || !/^Chapter 4/.test(ld.kicker || '') || ld.chapterName !== 'Drowned Quarter' || !(ld.kicker || '').includes('水没区') || ld.title !== 'Into the Drowned Quarter' || !ld.tipId) return fail(`loading screen ${JSON.stringify(ld)}`);
    await S.uiIdle('the screen to settle');
    await window.__shot('m31_chapter_load');
  } finally {
    D.ui('loadingHold', { on: false });
  }
  if (!D.mission('save').cardsSeen.includes('ch4_start')) return fail(`the save does not mark ch4_start seen: ${JSON.stringify(D.mission('save').cardsSeen)}`);

  // ---- M31 runs in the storm drains at night.
  await S.until('M31 running in the storm drains', running, 40, { paused: true, wallMs: 90000 });
  await S.until('the loading screen to go', () => !ui().loading.visible, 20, { paused: true, wallMs: 30000 });
  await S.waitSim(1.5);
  const st = D.state();
  note(`after the card: mission ${st.mission} ${D.mission('state').status} region ${st.region} objective ${st.objective}`);
  if (!String(st.objective || '').startsWith('m31_gate')) return fail(`the first objective is not m31_gate: ${st.objective}`);
  await S.shot('m31_card_start');

  // ---- A second start of M31 shows no card.
  D.mission('abandon');
  D.ui('den', { save: { completed: [...CH1, ...CH2, ...CH3], eventsSeen: SEEN, cardsSeen: [...CARDS, 'ch4_start'], cheese: 60 } });
  await enterHub('the den hub again');
  await S.waitSim(0.6);
  await openCard();
  await pressStart();
  const t0 = performance.now();
  let card2 = false;
  while (performance.now() - t0 < 6000 && !running()) {
    if (ui().chapterCard.visible) card2 = true;
    await S.frames(2);
  }
  if (card2) return fail('a chapter card showed on a second start of M31');
  await S.until('M31 running again', running, 40, { paused: true, wallMs: 90000 });
  note('second start: no card, M31 running');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', null);
}
