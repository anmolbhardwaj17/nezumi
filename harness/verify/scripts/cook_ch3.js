// P4-017 the Chapter 3 dishes at Obaa Miso's stove, end to end. A debug save knows Dancing Bonito and Inari Broth and has
// their five ingredients (katsuobushi, soy drop; inari skin, dashi drop, ginger sliver). At the stove (staged by respawn)
// interact opens the dish picker: both rows say Ready (recipe card shot cook_ch3_card_bonito). Enter on Dancing Bonito
// opens the minigame (its first step card, shot cook_ch3_bonito_step) and the cook bot (action input only) cooks it at A
// or S through heat and season (grade quoted). The next TEST run has the buff (chip shot cook_ch3_chip_bonito): the cats'
// distraction is armed at 5 s and a cat asking twice gets its sniff once; completing TEST uses it up. Back in the den
// Inari Broth cooks through stir, heat and season (grade quoted, first step shot cook_ch3_inari_step); the next TEST run
// heals a lost pip after 5 s, not 10 (chip shot cook_ch3_chip_inari); completing it clears the buff and the next run
// heals after 10 s again.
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
const PANTRY = { katsuobushi: 1, soy_drop: 1, inari_skin: 1, dashi_drop: 1, ginger_sliver: 1 };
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
/** Takes a pip and measures the sim seconds until it comes back. */
const regenTime = async () => {
  D.region('health', { refill: true });
  await S.waitSim(0.2);
  const hit = D.region('damage', { n: 1, source: 'cook_ch3' });
  if (hit.lost !== 1) throw new Error(`the staged damage took ${hit.lost} pips`);
  const t0 = S.clock().t;
  await S.until('the pip to come back', () => D.region('health').pips === D.region('health').max, 14);
  return S.clock().t - t0;
};
const enterDen = async (what) => {
  await D.ui('den', { enter: true });
  await S.until(what, () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
};
try {
  D.mission('resetSave');
  D.ui('den', { kitchen: { ingredients: PANTRY, dishes: ['bonito_flakes', 'inari_broth'], buff: null, tipsSeen: [] } });
  await enterDen('the den hub');
  D.ui('setting', { path: 'access.subtitles', value: false });
  await openPicker();
  const pk = den().stove.picker;
  note(`picker rows ${JSON.stringify(pk.items.map((it) => `${it.label}${it.tag ? ` [${it.tag}]` : ''}`))}`);
  for (const id of ['bonito_flakes', 'inari_broth']) {
    const row = pk.items.find((it) => it.id === `dish_${id}`);
    if (!row || row.tag !== 'Ready' || row.disabled) return fail(`the picker row for ${id}: ${JSON.stringify(row)}`);
  }
  await focusRow('dish_inari_broth');
  const helpI = helpLine();
  await focusRow('dish_bonito_flakes');
  const helpB = helpLine();
  note(`bonito card: ${helpB} | inari card: ${helpI}`);
  if (!/Cats/.test(helpB) || !/Bonito flakes/i.test(helpB)) return fail(`the Dancing Bonito card says "${helpB}"`);
  if (!/Heal/.test(helpI) || !/Dashi/i.test(helpI)) return fail(`the Inari Broth card says "${helpI}"`);
  await window.__shot('cook_ch3_card_bonito');

  // ---- Dancing Bonito: heat, season; then a TEST run where each cat sniffs once.
  await cookFocused('bonito_flakes', ['heat', 'season'], 'cook_ch3_bonito_step');
  let sv = D.mission('save');
  note(`after bonito: pantry ${JSON.stringify(sv.ingredients)}, buff ${JSON.stringify(sv.buff)}`);
  if (!sv.buff || sv.buff.dish !== 'bonito_flakes') return fail(`buff ${JSON.stringify(sv.buff)}`);
  if (sv.ingredients.katsuobushi || sv.ingredients.soy_drop) return fail(`bonito ingredients left ${JSON.stringify(sv.ingredients)}`);
  await startTest('TEST with Dancing Bonito');
  const cd0 = D.region('catDistract');
  note(`TEST with Dancing Bonito: catDistract ${JSON.stringify(cd0)}, buff ${JSON.stringify(D.region('playerInfo').buff)}`);
  if (cd0.seconds !== 5) return fail(`cat distraction ${cd0.seconds} s with Dancing Bonito at A, wanted 5`);
  const first = D.region('catDistract', { try: 'stage_cat' }).tried;
  const again = D.region('catDistract', { try: 'stage_cat' }).tried;
  const other = D.region('catDistract', { try: 'shiro' }).tried;
  note(`a cat asks twice: ${first} then ${again}; another cat: ${other}`);
  if (first !== 5 || again !== 0 || other !== 5) return fail(`once per cat: ${first}, ${again}, ${other}`);
  await chipShot('Dancing Bonito', 'cook_ch3_chip_bonito');
  await completeTest();
  if (D.mission('save').buff !== null) return fail(`the Dancing Bonito buff was not used up: ${JSON.stringify(D.mission('save').buff)}`);
  await startTest('TEST without a buff');
  const cd1 = D.region('catDistract');
  note(`next TEST: catDistract ${JSON.stringify(cd1)}`);
  if (cd1.seconds !== 0 || cd1.used.length !== 0) return fail(`the cat distraction stayed after the buff was used up: ${JSON.stringify(cd1)}`);
  D.mission('abandon');

  // ---- Inari Broth: stir, heat, season; then a TEST run that heals after 5 s.
  await enterDen('the den hub again');
  await openPicker();
  await focusRow('dish_inari_broth');
  await cookFocused('inari_broth', ['stir', 'heat', 'season'], 'cook_ch3_inari_step');
  sv = D.mission('save');
  note(`after inari: pantry ${JSON.stringify(sv.ingredients)}, buff ${JSON.stringify(sv.buff)}`);
  if (!sv.buff || sv.buff.dish !== 'inari_broth') return fail(`buff ${JSON.stringify(sv.buff)}`);
  if (JSON.stringify(sv.ingredients) !== '{}') return fail(`pantry after both cooks ${JSON.stringify(sv.ingredients)}`);
  await startTest('TEST with Inari Broth');
  const h = D.region('health');
  if (h.regenAfter !== 5) return fail(`regen delay ${h.regenAfter} s with Inari Broth at A, wanted 5`);
  const tBuff = await regenTime();
  note(`TEST with Inari Broth: a pip back after ${tBuff.toFixed(2)} s`);
  if (tBuff < 4.8 || tBuff > 5.6) return fail(`with Inari Broth a pip came back after ${tBuff.toFixed(2)} s, wanted 5`);
  await chipShot('Inari Broth', 'cook_ch3_chip_inari');
  await completeTest();
  if (D.mission('save').buff !== null) return fail(`the Inari Broth buff was not used up: ${JSON.stringify(D.mission('save').buff)}`);
  await startTest('TEST without a buff');
  const tNone = await regenTime();
  note(`next TEST: a pip back after ${tNone.toFixed(2)} s (regen ${D.region('health').regenAfter} s)`);
  if (tNone < 9.8 || tNone > 10.6) return fail(`without a buff a pip came back after ${tNone.toFixed(2)} s, wanted 10`);
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
