// P3-020 the Chapter 2 dishes at Obaa Miso's stove, end to end. A debug save knows Onigiri Bite and the Tsukune Skewer
// and has all six ingredients in the pantry (rice clump, nori scrap, umeboshi bit; chicken scrap, tare drop, scallion
// end) plus M17's charcoal bit. At the stove (staged by respawn) interact opens the dish picker: both rows say Ready; the
// recipe card of each (the focused row with what it does and uses; shots den_cook_ch2_card_onigiri,
// den_cook_ch2_card_tsukune). Enter on Onigiri Bite opens the minigame (its first step card, shot
// den_cook_ch2_onigiri_step) and the cook bot (action input only) finishes it at A or S: its ingredients are used up, the
// buff waits in the save. The next TEST run has 4 health pips and the HUD buff chip (shot den_cook_ch2_chip_onigiri,
// pips shown); completing TEST uses it up (3 pips again). Back in the den the Tsukune Skewer cooks the same way; the next
// TEST run gnaws 1.35 times as fast (tuning) with its chip (shot den_cook_ch2_chip_tsukune); completing TEST clears it.
// The charcoal bit stays in the pantry: no dish used it.
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const ck = () => D.ui('cooking');
const ms = () => D.mission('state');
const prompt = () => (ui().hud.prompt || '').trim();
const PANTRY = { rice_clump: 1, nori_scrap: 1, umeboshi_bit: 1, chicken_scrap: 1, tare_drop: 1, scallion_end: 1, charcoal_bit: 1 };
const untilFrames = async (what, fn, max = 60 * 60) => {
  for (let i = 0; i < max; i++) {
    const v = fn();
    if (v) return v;
    await S.frames(1);
  }
  const s = ck();
  throw new Error(`timeout waiting for ${what} (${JSON.stringify({ open: s.open, phase: s.phase, index: s.index, screen: ui().screen })})`);
};
/** Holds the cooking clock and the CSS animations for a still. */
const still = async (name) => {
  D.ui('cookingHold', { on: true });
  const running = document.getAnimations().filter((a) => a.playState === 'running');
  for (const a of running) if (Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity)) a.finish();
  try {
    await S.frames(2);
    await window.__shot(name);
  } finally {
    D.ui('cookingHold', { on: false });
  }
};
const focusRow = async (id) => {
  for (let i = 0; i < 8 && den().stove.picker.focus !== id; i++) await S.key('ArrowDown');
  if (den().stove.picker.focus !== id) throw new Error(`could not focus ${id} (focus ${den().stove.picker.focus})`);
  await S.uiIdle('the picker to settle');
};
/** The focused row's help line in the stove picker (it replaces the footnote while the row has focus). */
const helpLine = () => (document.querySelector('[aria-label="Obaa Miso\'s stove"] .menu-note-line') || {}).textContent || '';
const toStove = async () => {
  D.respawn('stove');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Cook prompt', () => /Cook$/.test(prompt()), 3);
};
/** Cooks the focused dish from the open picker with the bot; returns its result. */
const cookFocused = async (dish, stepShot) => {
  await S.key('Enter');
  await untilFrames('the cooking to open', () => ck().open, 120);
  if (ck().dish.id !== dish) throw new Error(`cooking ${ck().dish.id}, wanted ${dish}`);
  note(`${dish}: steps ${ck().steps}, tips ${JSON.stringify(ck().tips)}`);
  const bot = D.cook({ grade: 'A' });
  if (stepShot) {
    await untilFrames('the first step card', (s = ck()) => s.open && s.index === 0 && s.phase === 'ready' && s.view && s.view.card);
    await still(stepShot);
  }
  const r = await bot;
  if (!r.ok) throw new Error(`the cook bot failed on ${dish}: ${r.reason}`);
  note(`${dish}: ${r.grade} ${r.score.toFixed(3)} (${r.steps.map((s) => `${s.kind} ${s.grade}`).join(', ')})`);
  if (!['A', 'S'].includes(r.grade)) throw new Error(`the bot aimed A and got ${r.grade} on ${dish}`);
  await untilFrames('the cooking to close', () => !ck().open, 60);
  return r;
};
/** A TEST run with the waiting buff: checks it, shoots the chip, completes TEST and checks the buff is gone. */
const testRun = async (dishName, checkOn, checkOff, shot) => {
  await D.startMission('TEST');
  await S.until('TEST running', () => ms().status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
  checkOn();
  // The pips show in a fight (or when not full): show them for the still.
  D.region('health', { fight: true });
  await S.waitSim(0.5);
  await S.uiIdle('the HUD to settle');
  if (!new RegExp(dishName).test(ui().hud.buff || '')) throw new Error(`no ${dishName} chip in the TEST run ("${ui().hud.buff}")`);
  await window.__shot(shot);
  D.region('health', { fight: false });
  for (const id of ['reach_lane', 'talk', 'reach_course']) {
    for (let i = 0; i < 30 && !ms().done.includes(id) && ms().status === 'running'; i++) {
      D.mission('complete', { id });
      await S.frames(2);
    }
  }
  await S.until('TEST complete', () => ms().status === 'complete', 10, { paused: true, wallMs: 30000 });
  if (D.mission('save').buff !== null) throw new Error(`the ${dishName} buff was not used up: ${JSON.stringify(D.mission('save').buff)}`);
  await D.startMission('TEST');
  await S.until('TEST running again', () => ms().status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
  checkOff();
  D.mission('abandon');
};
try {
  D.mission('resetSave');
  D.ui('den', { kitchen: { ingredients: PANTRY, dishes: ['onigiri_bite', 'yakitori_tsukune'], buff: null, tipsSeen: [] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  D.ui('setting', { path: 'access.subtitles', value: false });
  await toStove();
  await S.press('interact');
  await S.until('the dish picker', () => den().stove.picker.visible, 3, { paused: true });
  await S.uiIdle('the picker to draw in');
  const pk = den().stove.picker;
  note(`picker rows ${JSON.stringify(pk.items.map((it) => `${it.label}${it.tag ? ` [${it.tag}]` : ''}`))}, footnote ${pk.footnote}`);
  for (const id of ['onigiri_bite', 'yakitori_tsukune']) {
    const row = pk.items.find((it) => it.id === `dish_${id}`);
    if (!row || row.tag !== 'Ready' || row.disabled) return fail(`the picker row for ${id}: ${JSON.stringify(row)}`);
  }
  await focusRow('dish_yakitori_tsukune');
  const helpT = helpLine();
  note(`tsukune card: ${helpT}`);
  await window.__shot('den_cook_ch2_card_tsukune');
  await focusRow('dish_onigiri_bite');
  const helpO = helpLine();
  note(`onigiri card: ${helpO}`);
  if (!/Tougher/.test(helpO) || !/Rice clump/.test(helpO)) return fail(`the Onigiri Bite card says "${helpO}"`);
  if (!/Faster gnawing/.test(helpT) || !/Chicken scrap/.test(helpT)) return fail(`the Tsukune Skewer card says "${helpT}"`);
  await window.__shot('den_cook_ch2_card_onigiri');

  // Onigiri Bite: cook it, then a TEST run with 4 pips.
  await cookFocused('onigiri_bite', 'den_cook_ch2_onigiri_step');
  let sv = D.mission('save');
  note(`after onigiri: pantry ${JSON.stringify(sv.ingredients)}, buff ${JSON.stringify(sv.buff)}`);
  if (!sv.buff || sv.buff.dish !== 'onigiri_bite') return fail(`buff ${JSON.stringify(sv.buff)}`);
  if (sv.ingredients.rice_clump || sv.ingredients.nori_scrap || sv.ingredients.umeboshi_bit) return fail(`onigiri ingredients left ${JSON.stringify(sv.ingredients)}`);
  await testRun(
    'Onigiri Bite',
    () => {
      const h = D.region('health');
      note(`TEST with Onigiri Bite: health ${h.pips}/${h.max}`);
      if (h.max !== 4 || h.pips !== 4) throw new Error(`health ${h.pips}/${h.max} with Onigiri Bite, wanted 4/4`);
    },
    () => {
      const h = D.region('health');
      note(`next TEST: health ${h.pips}/${h.max}`);
      if (h.max !== 3) throw new Error(`health max ${h.max} after the buff was used up`);
    },
    'den_cook_ch2_chip_onigiri',
  );

  // Back in the den: the Tsukune Skewer.
  await D.ui('den', { enter: true });
  await S.until('the den hub again', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await toStove();
  await S.press('interact');
  await S.until('the dish picker again', () => den().stove.picker.visible, 3, { paused: true });
  await S.uiIdle('the picker to draw in');
  const pk2 = den().stove.picker;
  const oni2 = pk2.items.find((it) => it.id === 'dish_onigiri_bite');
  note(`second picker: ${JSON.stringify(pk2.items.map((it) => `${it.id}${it.tag ? ` [${it.tag}]` : ''}`))}`);
  if (!oni2 || !oni2.disabled) return fail(`Onigiri Bite should need ingredients now: ${JSON.stringify(oni2)}`);
  await focusRow('dish_yakitori_tsukune');
  await cookFocused('yakitori_tsukune', null);
  sv = D.mission('save');
  note(`after tsukune: pantry ${JSON.stringify(sv.ingredients)}, buff ${JSON.stringify(sv.buff)}`);
  if (!sv.buff || sv.buff.dish !== 'yakitori_tsukune') return fail(`buff ${JSON.stringify(sv.buff)}`);
  if (JSON.stringify(sv.ingredients) !== '{"charcoal_bit":1}') return fail(`pantry after both cooks ${JSON.stringify(sv.ingredients)} (only the charcoal bit should be left)`);
  await testRun(
    'Tsukune Skewer',
    () => {
      const pi = D.region('playerInfo');
      note(`TEST with Tsukune Skewer: gnawSpeedMul ${pi.tuning.gnawSpeedMul}, health max ${D.region('health').max}`);
      if (Math.abs(pi.tuning.gnawSpeedMul - 1.35) > 1e-6) throw new Error(`gnaw speed ${pi.tuning.gnawSpeedMul}, wanted 1.35`);
      if (D.region('health').max !== 3) throw new Error('the Tsukune Skewer changed the health');
    },
    () => {
      const pi = D.region('playerInfo');
      note(`next TEST: gnawSpeedMul ${pi.tuning.gnawSpeedMul}`);
      if (Math.abs(pi.tuning.gnawSpeedMul - 1) > 1e-6) throw new Error(`gnaw speed still ${pi.tuning.gnawSpeedMul}`);
    },
    'den_cook_ch2_chip_tsukune',
  );
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
