// P5-009 the Chapter 4 dish at Obaa Miso's stove, end to end. A debug save knows the Eel Skewer and has its three
// ingredients (eel scrap, tare drop, charcoal bit). At the stove (staged by respawn) interact opens the dish picker: the
// row says Ready and its card names the speed buff (recipe card shot cook_ch4_card_eel). Enter opens the minigame (its
// first step card, shot cook_ch4_eel_step) and the cook bot (action input only) cooks it through heat, stir and plate at A
// or S (grade quoted). The pantry is empty after. The next TEST run has the buff (chip shot cook_ch4_chip_eel): the
// player's speed multiplier is 1.15; completing TEST uses it up and the run after has speed 1 again.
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
const PANTRY = { eel_scrap: 1, tare_drop: 1, charcoal_bit: 1 };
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
const helpLine = () => (document.querySelector('[aria-label="Obaa Miso\'s stove"] .menu-note-line') || {}).textContent || '';
const toStove = async () => {
  D.respawn('stove');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Cook prompt', () => /Cook$/.test(prompt()), 3);
};
const openPicker = async () => {
  await toStove();
  await S.press('interact');
  await S.until('the dish picker', () => den().stove.picker.visible, 3, { paused: true });
  await S.uiIdle('the picker to draw in');
};
/** Cooks the focused dish from the open picker with the bot; returns its result. */
const cookFocused = async (dish, steps, stepShot) => {
  await S.key('Enter');
  await untilFrames('the cooking to open', () => ck().open, 120);
  if (ck().dish.id !== dish) throw new Error(`cooking ${ck().dish.id}, wanted ${dish}`);
  note(`${dish}: steps ${ck().steps}`);
  if (JSON.stringify(ck().steps) !== JSON.stringify(steps)) throw new Error(`${dish} steps ${JSON.stringify(ck().steps)}, wanted ${JSON.stringify(steps)}`);
  const bot = D.cook({ grade: 'A' });
  if (stepShot) {
    await untilFrames('the first step card', (s = ck()) => s.open && s.index === 0 && s.phase === 'ready' && s.view && s.view.card);
    await still(stepShot);
  }
  const r = await bot;
  if (!r.ok) throw new Error(`the cook bot failed on ${dish}: ${r.reason}`);
  note(`${dish}: grade ${r.grade}, score ${r.score.toFixed(3)} (${r.steps.map((s) => `${s.kind} ${s.grade}`).join(', ')})`);
  if (!['A', 'S'].includes(r.grade)) throw new Error(`the bot aimed A and got ${r.grade} on ${dish}`);
  await untilFrames('the cooking to close', () => !ck().open, 60);
  return r;
};
const startTest = async (what) => {
  await D.startMission('TEST');
  await S.until(what, () => ms().status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
};
const completeTest = async () => {
  for (const id of ['reach_lane', 'talk', 'reach_course']) {
    for (let i = 0; i < 30 && !ms().done.includes(id) && ms().status === 'running'; i++) {
      D.mission('complete', { id });
      await S.frames(2);
    }
  }
  await S.until('TEST complete', () => ms().status === 'complete', 10, { paused: true, wallMs: 30000 });
};
const chipShot = async (dishName, shot) => {
  D.region('health', { fight: true });
  await S.waitSim(0.5);
  await S.uiIdle('the HUD to settle');
  if (!new RegExp(dishName).test(ui().hud.buff || '')) throw new Error(`no ${dishName} chip in the TEST run ("${ui().hud.buff}")`);
  await window.__shot(shot);
  D.region('health', { fight: false });
};
const enterDen = async (what) => {
  await D.ui('den', { enter: true });
  await S.until(what, () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
};
try {
  D.mission('resetSave');
  D.ui('den', { kitchen: { ingredients: PANTRY, dishes: ['eel_skewer'], buff: null, tipsSeen: [] } });
  await enterDen('the den hub');
  D.ui('setting', { path: 'access.subtitles', value: false });
  await openPicker();
  const pk = den().stove.picker;
  note(`picker rows ${JSON.stringify(pk.items.map((it) => `${it.label}${it.tag ? ` [${it.tag}]` : ''}`))}`);
  const row = pk.items.find((it) => it.id === 'dish_eel_skewer');
  if (!row || row.tag !== 'Ready' || row.disabled) return fail(`the picker row for eel_skewer: ${JSON.stringify(row)}`);
  await focusRow('dish_eel_skewer');
  const help = helpLine();
  note(`eel card: ${help}`);
  if (!/[Ss]peed|[Ff]aster/.test(help) || !/Eel/i.test(help)) return fail(`the Eel Skewer card says "${help}"`);
  await window.__shot('cook_ch4_card_eel');

  // ---- The Eel Skewer: heat, stir, plate.
  await cookFocused('eel_skewer', ['heat', 'stir', 'plate'], 'cook_ch4_eel_step');
  const sv = D.mission('save');
  note(`after eel: pantry ${JSON.stringify(sv.ingredients)}, buff ${JSON.stringify(sv.buff)}`);
  if (!sv.buff || sv.buff.dish !== 'eel_skewer') return fail(`buff ${JSON.stringify(sv.buff)}`);
  if (JSON.stringify(sv.ingredients) !== '{}') return fail(`eel ingredients left ${JSON.stringify(sv.ingredients)}`);

  // ---- The next TEST run is faster; completing it uses the buff up.
  await startTest('TEST with the Eel Skewer');
  const tu = D.region('playerTuning');
  note(`TEST with the Eel Skewer: tuning ${JSON.stringify(tu)}, buff ${JSON.stringify(D.region('playerInfo').buff)}`);
  if (Math.abs(tu.speedMul - 1.15) > 1e-6) return fail(`speed x${tu.speedMul} with the Eel Skewer at ${sv.buff.grade}, wanted 1.15`);
  await chipShot('Eel Skewer', 'cook_ch4_chip_eel');
  await completeTest();
  if (D.mission('save').buff !== null) return fail(`the Eel Skewer buff was not used up: ${JSON.stringify(D.mission('save').buff)}`);
  await startTest('TEST without a buff');
  const tu1 = D.region('playerTuning');
  note(`next TEST: tuning ${JSON.stringify(tu1)}`);
  if (tu1.speedMul !== 1) return fail(`the speed buff stayed after it was used up: x${tu1.speedMul}`);
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
