// P2-017 den cooking, end to end. A debug save between missions knows Cheese Rind Ramen and has its three ingredients
// (cheese_rind, scallion_end, menma) in the pantry. In the den hub Haru walks to Obaa Miso's stove (steered every frame,
// input only) until the Cook prompt shows; interact opens the dish picker (shot den_cook_picker), Enter on the ready dish
// opens the minigame with Obaa Miso's chop tip on the first chop step (a dialogue:line CH1_tip_chop; shot
// den_cook_minigame), the cook bot (debug.cook, action input only) finishes it at A or S. The ingredients are used up, the
// buff waits in the save and the HUD buff chip shows the dish (shot den_cook_buff_chip, nothing over the rat). A second
// cook (pantry refilled by debug) shows no chop tip. The next TEST run has a stamina bar 1.25 times as big (playerInfo),
// and after TEST is completed the buff is used up (save, tuning back to 1, a new TEST run at 1).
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
const PANTRY = { cheese_rind: 1, scallion_end: 1, menma: 1 };
const untilFrames = async (what, fn, max = 60 * 60) => {
  for (let i = 0; i < max; i++) {
    const v = fn();
    if (v) return v;
    await S.frames(1);
  }
  const s = ck();
  throw new Error(`timeout waiting for ${what} (${JSON.stringify({ open: s.open, phase: s.phase, index: s.index, screen: ui().screen })})`);
};
const tipLines = (t0, dialogue) => D.events().filter((e) => e.type === 'dialogue:line' && e.t >= t0 && e.data && e.data.dialogue === dialogue);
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
try {
  D.mission('resetSave');
  D.ui('den', { kitchen: { ingredients: PANTRY, dishes: ['cheese_rind_ramen'], buff: null, tipsSeen: [] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const h0 = den();
  note(`pantry ${JSON.stringify(h0.stove.pantry)}, dishes ${JSON.stringify(h0.stove.dishes.map((d) => `${d.id} ${d.cookable}`))}`);
  if (!h0.stove.dishes.some((d) => d.id === 'cheese_rind_ramen' && d.cookable)) return fail('Cheese Rind Ramen is not cookable on the debug save');

  // Walk to the stove's Cook spot (input only, steered every frame): over the hub's crate lid across the drain, then to
  // the stove, until the prompt reads Cook.
  const spot = h0.stove.spot;
  const path = [[0.95, -0.85], [0.3, -0.88], [spot[0], spot[2]]];
  let prompt = '';
  let low = Infinity;
  for (let i = 0, w = 0; i < 1200; i++) {
    prompt = (ui().hud.prompt || '').trim();
    if (/Cook$/.test(prompt)) break;
    const p = D.state().player.pos;
    low = Math.min(low, p[1]);
    const goal = path[w];
    const dx = goal[0] - p[0];
    const dz = goal[1] - p[2];
    const d = Math.hypot(dx, dz);
    if (d < 0.08 && w < path.length - 1) {
      w++;
      continue;
    }
    const yaw = D.region('cameraYaw');
    const k = w === path.length - 1 && d < 0.15 ? 0.4 : 1;
    D.input('move', [((dx / d) * -Math.cos(yaw) + (dz / d) * Math.sin(yaw)) * k, ((dx / d) * Math.sin(yaw) + (dz / d) * Math.cos(yaw)) * k]);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.3);
  prompt = (ui().hud.prompt || '').trim();
  const at = D.state().player.pos;
  note(`at the stove ${at.map((n) => +n.toFixed(2))}, prompt "${prompt}", lowest feet ${low.toFixed(3)} m`);
  if (low < -0.02) return fail(`Haru dropped into the drain on the way to the stove (lowest feet ${low.toFixed(3)} m)`);
  if (!/Cook$/.test(prompt)) return fail(`no Cook prompt at the stove (prompt "${prompt}")`);

  // Interact opens the dish picker.
  await S.press('interact');
  await S.until('the dish picker', () => den().stove.picker.visible, 3, { paused: true });
  await S.uiIdle('the picker to draw in');
  const pk = den().stove.picker;
  note(`picker: focus ${pk.focus}, rows ${JSON.stringify(pk.items.map((it) => `${it.label}${it.tag ? ` [${it.tag}]` : ''}`))}, footnote ${pk.footnote}`);
  const row = pk.items.find((it) => it.id === 'dish_cheese_rind_ramen');
  if (!row || row.tag !== 'Ready' || row.disabled) return fail(`the picker row for Cheese Rind Ramen: ${JSON.stringify(row)}`);
  if (!pk.items.some((it) => it.id === 'leave' && it.label === 'Leave')) return fail('no Leave row in the picker');
  if (pk.focus !== 'dish_cheese_rind_ramen') return fail(`picker focus ${pk.focus}`);
  if (ui().screen !== 'play' || !D.clock().paused) return fail(`the game is not paused under the picker (screen ${ui().screen}, paused ${D.clock().paused})`);
  await window.__shot('den_cook_picker');

  // Enter cooks the focused dish: the minigame opens; the bot plays it (action input only).
  const t1 = S.clock().t;
  const ev1 = D.events().length;
  await S.key('Enter');
  await untilFrames('the cooking to open', () => ck().open, 120);
  if (ck().dish.id !== 'cheese_rind_ramen') return fail(`cooking ${ck().dish.id}`);
  note(`cooking: steps ${ck().steps}, tips ${JSON.stringify(ck().tips)}`);
  if (JSON.stringify(ck().tips) !== '["chop","heat","season"]') return fail(`tips for a fresh save ${JSON.stringify(ck().tips)}`);
  const bot = D.cook({ grade: 'A' });
  await untilFrames('the chop step with its tip', (s = ck()) => s.open && s.index === 0 && s.phase === 'play' && s.step.t > 0.9 && s.view.tip);
  await still('den_cook_minigame');
  const tipText = ck().view.tip;
  const r = await bot;
  note(`bot: ${r.ok ? `${r.grade} ${r.score.toFixed(3)} (${r.steps.map((s) => `${s.kind} ${s.grade}`).join(', ')})` : r.reason}`);
  if (!r.ok) return fail(`the cook bot failed: ${r.reason}`);
  if (!['A', 'S'].includes(r.grade)) return fail(`the bot aimed A and got ${r.grade}`);
  await untilFrames('the cooking to close', () => !ck().open, 60);
  const chop1 = D.events().slice(ev1).filter((e) => e.type === 'dialogue:line' && e.data && e.data.dialogue === 'CH1_tip_chop');
  note(`first cook: chop tip "${tipText}", dialogue:line CH1_tip_chop x${chop1.length} (line ${chop1[0] && chop1[0].data.line})`);
  if (chop1.length !== 1) return fail(`the chop tip showed ${chop1.length} times on the first cook`);
  if (chop1[0].data.line !== 'CH1_010' || chop1[0].data.speaker !== 'miso') return fail(`chop tip line ${JSON.stringify(chop1[0].data)}`);
  if (tipLines(t1, 'CH1_tip_heat').length !== 1 || tipLines(t1, 'CH1_tip_season').length !== 1) return fail('the heat and season tips did not show once each on the first cook');

  // The ingredients are used up, the buff waits in the save, cheese was paid, the HUD chip shows the dish.
  const sv = D.mission('save');
  const h1 = den();
  note(`after: pantry ${JSON.stringify(sv.ingredients)}, buff ${JSON.stringify(sv.buff)}, cheese ${sv.cheese}, tipsSeen ${sv.tipsSeen}, lastCook ${JSON.stringify(h1.stove.lastCook)}`);
  if (Object.keys(sv.ingredients).length !== 0) return fail(`ingredients left ${JSON.stringify(sv.ingredients)}`);
  if (!sv.buff || sv.buff.dish !== 'cheese_rind_ramen' || sv.buff.grade !== r.grade) return fail(`buff ${JSON.stringify(sv.buff)}`);
  if (!(sv.cheese > 0)) return fail('no cheese paid for the cook');
  if (D.clock().paused) return fail('the game stayed paused after the cook');
  await S.waitSim(0.6);
  await S.uiIdle('the HUD to settle');
  const hud = ui().hud;
  note(`hud buff chip "${hud.buff}", rat overlap ${JSON.stringify(hud.ratOverlap)}`);
  if (!/Cheese Rind Ramen/.test(hud.buff || '')) return fail(`HUD buff chip "${hud.buff}"`);
  const ov = D.ui('hudOverlap');
  if (ov.overlap && ov.overlap.length > 0) return fail(`HUD over the rat: ${JSON.stringify(ov.overlap)}`);
  await window.__shot('den_cook_buff_chip');

  // A second cook: the chop tip does not show again.
  D.ui('den', { kitchen: { ingredients: PANTRY } });
  const t2 = S.clock().t;
  const ev2 = D.events().length;
  D.ui('den', { cook: 'cheese_rind_ramen' });
  await untilFrames('the second cook to open', () => ck().open, 120);
  note(`second cook: tips ${JSON.stringify(ck().tips)}`);
  const r2 = await D.cook({ grade: 'A' });
  if (!r2.ok) return fail(`second cook: ${r2.reason}`);
  await untilFrames('the second cook to close', () => !ck().open, 60);
  const chop2 = D.events().slice(ev2).filter((e) => e.type === 'dialogue:line' && e.data && e.data.dialogue === 'CH1_tip_chop');
  const grade2 = D.events().slice(ev2).filter((e) => e.type === 'dialogue:line' && e.data && /^CH1_grade_/.test(e.data.dialogue || ''));
  note(`second cook ${r2.grade}: chop tip x${chop2.length}, any tip x${tipLines(t2, 'CH1_tip_heat').length + tipLines(t2, 'CH1_tip_season').length}, grade line x${grade2.length}`);
  if (chop2.length !== 0) return fail('the chop tip showed again on the second cook');

  // A third cook is left early: Escape opens the pause menu, Leave the stove closes the cook, nothing is used up.
  D.ui('den', { kitchen: { ingredients: PANTRY } });
  D.ui('den', { cook: 'cheese_rind_ramen' });
  await untilFrames('the third cook to open', () => ck().open, 120);
  await untilFrames('the third cook to play', () => ck().phase === 'play', 300);
  await S.key('Escape');
  await untilFrames('the pause menu over the cooking', () => ui().pause && ui().pause.items, 60);
  const rows = ui().pause.items.map((it) => it.id);
  note(`pause over the cooking: ${rows}`);
  if (!rows.includes('leave_stove')) return fail(`no Leave the stove row in the pause menu: ${rows}`);
  for (let i = 0; i < 8 && ui().pause.focus !== 'leave_stove'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await untilFrames('the cook to close', () => !ck().open && !ui().pause, 60);
  const left = D.mission('save');
  note(`left early: lastCook ${JSON.stringify(den().stove.lastCook)}, pantry ${JSON.stringify(left.ingredients)}, paused ${D.clock().paused}`);
  if (den().stove.lastCook.grade !== null) return fail('leaving early still finished the cook');
  if (JSON.stringify(left.ingredients) !== JSON.stringify(PANTRY)) return fail(`leaving early used ingredients: ${JSON.stringify(left.ingredients)}`);
  if (D.clock().paused) return fail('the game stayed paused after leaving the stove');
  D.ui('den', { kitchen: { ingredients: {} } });

  // The next TEST run: the stamina bar is 1.25 times as big; completing TEST uses the buff up.
  await D.startMission('TEST');
  await S.until('TEST running', () => ms().status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
  const pi = D.region('playerInfo');
  note(`TEST run: staminaMax ${pi.staminaMax}, stamina ${pi.stamina.toFixed(3)}, tuning ${JSON.stringify(pi.tuning)}, buff ${JSON.stringify(pi.buff)}`);
  if (Math.abs(pi.staminaMax - 1.25) > 1e-6 || Math.abs(pi.tuning.staminaMaxMul - 1.25) > 1e-6) return fail(`stamina max ${pi.staminaMax} (tuning ${pi.tuning.staminaMaxMul}), wanted 1.25`);
  if (Math.abs(pi.stamina - 1.25) > 1e-3) return fail(`the bar did not start full at 1.25 (${pi.stamina})`);
  if (!/Cheese Rind Ramen/.test(ui().hud.buff || '')) return fail(`no buff chip in the TEST run ("${ui().hud.buff}")`);
  for (const id of ['reach_lane', 'talk', 'reach_course']) {
    for (let i = 0; i < 30 && !ms().done.includes(id) && ms().status === 'running'; i++) {
      D.mission('complete', { id });
      await S.frames(2);
    }
  }
  await S.until('TEST complete', () => ms().status === 'complete', 10, { paused: true, wallMs: 30000 });
  const after = D.mission('save');
  const pi2 = D.region('playerInfo');
  note(`after TEST: buff ${JSON.stringify(after.buff)}, staminaMax ${pi2.staminaMax}`);
  if (after.buff !== null) return fail(`the buff was not used up: ${JSON.stringify(after.buff)}`);
  if (Math.abs(pi2.tuning.staminaMaxMul - 1) > 1e-6) return fail(`tuning still buffed after TEST: ${JSON.stringify(pi2.tuning)}`);
  await D.startMission('TEST');
  await S.until('TEST running again', () => ms().status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.2);
  const pi3 = D.region('playerInfo');
  note(`next TEST run: staminaMax ${pi3.staminaMax}`);
  if (Math.abs(pi3.staminaMax - 1) > 1e-6) return fail(`the next run still has stamina max ${pi3.staminaMax}`);
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
