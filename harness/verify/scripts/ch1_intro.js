// P2-121: the Chapter 1 intro (CH1_intro) on New Game. Page-side script (async function body). Input only for the flow.
//   A  New Game on a fresh save (the title, Enter): the intro plays to its end on the cutscene clock (60 to 90 s, quoted),
//      a still per intro shot (ch1_intro_s1..s8: letterbox up, a subtitle up for shots with lines, cameraInfo clear and
//      reporting the cutscene camera for in-engine shots, the rat above the subtitle box), then the Chapter 1 card
//      (ch1_intro_card, real Japanese, glyphs loaded), then M01 control at spawn_nest. The last intro frame
//      (ch1_intro_last) and the first M01 frame (ch1_intro_m01_first) have the same framing within a small move (8 cm, 6
//      degrees: M01 opens on its wake line and the follow camera's subtitle tip, which the intro's last frame already has).
//      P7-222: short shots (still names ch1_intro_<s1..s8>; P7-362: seven shots, 40 to 45 s before the card) (P7-255: s1 is a 3D shot
//      over the rooftops now, judged like the others; a painted still, if one comes back, must move: pan and rain clock), the four rules are typed on in their live shots (s2 stay unseen, s2b carry the
//      capsule, s4 bring it home, s7 earn the cup), Haru carries the capsule in s2 and s2b.
//      P7-395: three shots, 17 to 21 s before the card (s1 the city, s4 the clan's name and home, s8 Haru's name and the drip):
//      one rule card is left (s4 bring it home), Haru carries the capsule in s1.
//   B  Quit, a fresh save, New Game again: holding confirm 1 s skips to the Chapter 1 card, then M01 (events).
//   C  Quit, Continue on that save: M01 starts and the intro never plays (events).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const cut = () => ui().cutscene;
const sub = () => {
  const b = document.querySelector('.subtitle-box');
  return b && !b.hidden ? b.textContent : null;
};
const uiIdle = S.uiIdle || (async () => {
  await S.frames(10);
});
const evSince = (i, type) => D.events().slice(i).filter((e) => e.type === type);
const camOf = () => {
  const c = D.region('cameraInfo');
  return { pos: c.pos, dir: c.dir };
};
// P7-222: twelve short shots; the rules typed on over live shots of the rat doing them (RULES), the painted still moving.
// P7-362: cut to seven shots (about 41 s before the card): rule 2 now types on in s2b, rule 3 in s4.
// P7-395: cut to three shots (about 19.5 s before the card): the rule card left is s4's.
const SHOTS = ['CH1_intro_s1', 'CH1_intro_s4', 'CH1_intro_s8'];
const RULES = { CH1_intro_s4: 'WHAT YOU CARRY, YOU BRING HOME.' }; // P7-398: was BRING IT HOME. (no "it" before M04)
const CARRY = ['CH1_intro_s1'];
const SCENE_MIN = 17; // P7-395: the shots before the card, on the cutscene clock (P7-362: 40 to 45.5)
const SCENE_MAX = 21;
const holdConfirm = async (sec) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  const t0 = performance.now();
  await S.until('the hold', () => performance.now() - t0 >= sec * 1000 || !cut().playing || ui().chapterCard.visible, 10, { paused: true, wallMs: (sec + 5) * 1000 });
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  return performance.now() - t0;
};
const toTitle = async () => {
  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  await uiIdle();
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'quit') throw new Error(`pause focus ${ui().pause.focus}`);
  await S.key('Enter');
  await S.until('the title', () => ui().screen === 'title', 3, { paused: true, wallMs: 10000 });
  await uiIdle();
};

try {
  // ---- A. New Game plays the intro, then the card, then M01.
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  await uiIdle();
  if (ui().title.focus !== 'new') return fail(`title focus ${ui().title.focus}`);
  let e0 = D.events().length;
  await S.key('Enter');
  await S.until('the intro', () => cut().playing && cut().id === 'CH1_intro', 30, { paused: true, wallMs: 60000 });
  const total = cut().total;
  const tl = cut().timeline;
  note(`intro planned: ${total} s on the cutscene clock (${tl.length} shots incl. the card), shots ${tl.map((s) => `${s.id} ${s.start}-${s.end}`).join(', ')}`);
  const sceneLen = (tl.find((s) => s.card) || { start: total }).start;
  if (sceneLen < SCENE_MIN || sceneLen > SCENE_MAX) return fail(`the intro is ${sceneLen} s before the card (wants ${SCENE_MIN} to ${SCENE_MAX})`);
  const wall0 = performance.now();
  const caps = [];
  for (let i = 0; i < SHOTS.length; i++) {
    const id = SHOTS[i];
    const t = tl.find((s) => s.id === id);
    if (!t) return fail(`no shot ${id} in the timeline`);
    await S.until(`shot ${id}`, () => cut().shot === id && !cut().waiting && cut().view.fade < 0.05, 60, { wallMs: 120000 });
    const hasLines = t.lines.length > 0;
    if (hasLines) await S.until(`a line in ${id}`, () => sub() !== null || cut().shot !== id, 10);
    await S.waitSim(Math.min(1.2, Math.max(0.2, (t.end - t.start) * 0.25)));
    const c = cut();
    const info = D.region('cameraInfo');
    const rec = c.shots[c.shots.length - 1];
    note(`${id}: t ${c.t}, still ${rec.still}, fallback ${rec.fallback}, clear ${info.clear} (manual ${info.manual}), bars ${c.view.bars}, line "${(sub() || '').slice(0, 48)}", tilt ${info.cutscene ? info.cutscene.subtitleTilt : '-'}`);
    if (c.view.bars < 0.99 || !c.view.barRects.top) return fail(`${id}: no letterbox`);
    if (hasLines && sub() === null) return fail(`${id}: no subtitle`);
    if (!rec.still) {
      if (!info.clear) return fail(`${id}: the camera is not clear (inside ${info.inside}, line ${info.lineBlocked})`);
      if (!info.cutscene) return fail(`${id}: cameraInfo does not report the cutscene camera`);
      if (rec.fallback !== 'none') return fail(`${id}: the shot fell back to ${rec.fallback}`);
    } else if (!c.view.still) return fail(`${id}: no painted still`);
    if (ui().hud.active) return fail(`${id}: the HUD is up`);
    // P7-222: the rule types on (whole by now or still typing), the painted still moves, the runner carries the capsule.
    if (RULES[id]) {
      await S.until(`the rule in ${id}`, () => (cut().view.captions || []).some((k) => k.kind === 'rule' && k.text.toUpperCase() === RULES[id] && k.alpha > 0.9) || cut().shot !== id, 10);
      const k = (cut().view.captions || []).find((x) => x.kind === 'rule');
      if (!k || k.text.toUpperCase() !== RULES[id]) return fail(`${id}: the rule "${RULES[id]}" is not on screen (${JSON.stringify(cut().view.captions)})`);
      caps.push(k.text);
    }
    if (rec.still) {
      const a = cut().view.still;
      await S.frames(6);
      const b = cut().view.still;
      note(`${id}: still transform ${a.transform} -> ${b.transform}, fx ${JSON.stringify(b.fx)}`);
      if (!b.fx || a.transform === b.transform || !(b.fx.time > (a.fx ? a.fx.time : -1))) return fail(`${id}: the painted still does not move (${JSON.stringify(a)} -> ${JSON.stringify(b)})`);
    }
    if (CARRY.includes(id) && D.state().player.carrying !== 'cut_capsule') return fail(`${id}: Haru does not carry the capsule (${D.state().player.carrying})`);
    await S.shot(`ch1_intro_${id.replace(/^CH1_intro_/, '')}`);
  }
  // The last frame of the last shot (its subtitle tilt eased out: the framing play starts with).
  const s8 = tl.find((s) => s.id === 'CH1_intro_s8');
  await S.until('the end of the last shot', () => cut().t >= s8.end - 0.12 || cut().shot !== 'CH1_intro_s8', 30);
  const lastCam = camOf();
  const lastTilt = D.region('cameraInfo').cutscene ? D.region('cameraInfo').cutscene.subtitleTilt : null;
  // P7-191: the letterbox bars are gone on the last intro frame (M01's first frame has none).
  const lastBars = cut().view?.bars ?? null;
  note(`last intro frame: bars ${lastBars}`);
  if (lastBars !== null && lastBars > 0.05) return fail(`the letterbox is still up on the last intro frame (bars ${lastBars})`);
  await window.__shot('ch1_intro_last');
  await S.until('the chapter card', () => ui().chapterCard.visible && ui().chapterCard.phase === 'hold', 10, { paused: true, wallMs: 15000 });
  const card = ui().chapterCard;
  note(`card: ${card.kicker} / ${card.ja} / ${card.en} (${card.art}); last intro camera ${JSON.stringify(lastCam)} tilt ${lastTilt}`);
  if (card.chapter !== 1 || card.kind !== 'start' || card.ja !== '溝生まれ') return fail(`card ${JSON.stringify(card)}`);
  if (!document.fonts.check('700 64px "Noto Sans JP"', card.ja)) return fail('the card glyphs are not loaded');
  if (ms().status === 'running') return fail('M01 started under the card');
  await window.__shot('ch1_intro_card');
  const introClock = cut().t + 3.6;
  note(`rules seen ${JSON.stringify(caps)}; wall ${((performance.now() - wall0) / 1000).toFixed(1)} s from the first frame to the card`);
  if (caps.length !== Object.keys(RULES).length) return fail(`only ${caps.length} of the ${Object.keys(RULES).length} rules were seen`);
  await S.until('M01 control', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible && !ui().chapterCard.visible, 30, { paused: true, wallMs: 60000 });
  await S.frames(2);
  const firstCam = camOf();
  const p = D.state().player.pos;
  const nest = D.region('anchorPos', { name: 'spawn_nest' });
  await window.__shot('ch1_intro_m01_first');
  const move = Math.hypot(firstCam.pos[0] - lastCam.pos[0], firstCam.pos[1] - lastCam.pos[1], firstCam.pos[2] - lastCam.pos[2]);
  const dot = firstCam.dir[0] * lastCam.dir[0] + firstCam.dir[1] * lastCam.dir[1] + firstCam.dir[2] * lastCam.dir[2];
  const turn = (Math.acos(Math.min(1, dot)) * 180) / Math.PI;
  const endA = evSince(e0, 'cutscene:end');
  note(`intro clock ${introClock.toFixed(1)} s (cutscene ${total} s incl. the card); end ${JSON.stringify(endA.map((e) => e.data))}; M01 at ${p.map((n) => n.toFixed(2))} (nest ${nest.map((n) => n.toFixed(2))}); hand over: camera moved ${move.toFixed(3)} m, turned ${turn.toFixed(2)} deg; first M01 camera ${JSON.stringify(firstCam)}, subtitle "${sub() || ''}"`);
  if (endA.length !== 1 || endA[0].data.skipped) return fail('A: the intro did not play to its end');
  if (Math.hypot(p[0] - nest[0], p[2] - nest[2]) > 0.1) return fail('A: M01 did not start at spawn_nest');
  if (move > 0.08 || turn > 6) return fail(`A: camera pop between the intro and M01 (${move.toFixed(3)} m, ${turn.toFixed(2)} deg)`);
  if (!ui().save.cardsSeen.includes('ch1_start')) return fail('A: the card is not saved as seen');

  // ---- B. A fresh save: New Game again, hold confirm to skip to the card.
  await toTitle();
  D.mission('resetSave');
  await S.frames(2);
  if (ui().title.focus !== 'new') {
    for (let i = 0; i < 6 && ui().title.focus !== 'new'; i++) await S.key('ArrowUp');
  }
  e0 = D.events().length;
  await S.key('Enter');
  await S.until('the intro again', () => cut().playing && cut().id === 'CH1_intro' && cut().shot === 'CH1_intro_s1' && cut().view.fade < 0.05, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(1.0);
  const tSkip = cut().t;
  const held = await holdConfirm(1.3);
  await S.until('the card after the skip', () => ui().chapterCard.visible, 5, { paused: true, wallMs: 8000 });
  note(`B: held ${Math.round(held)} ms at intro t ${tSkip}: card ${ui().chapterCard.kicker}, cutscene ${cut().playing ? cut().shot : 'over'}`);
  if (held < 900) return fail(`B: skipped after ${Math.round(held)} ms of holding`);
  await S.until('M01 after the skip', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible && !ui().chapterCard.visible, 40, { paused: true, wallMs: 60000 });
  const endB = evSince(e0, 'cutscene:end');
  const cardsB = ui().chapterCard.history.slice(-1)[0];
  note(`B: end ${JSON.stringify(endB.map((e) => e.data))}, card ${JSON.stringify(cardsB)}`);
  if (endB.length !== 1 || !endB[0].data.skipped) return fail('B: the hold did not skip the intro');
  if (!cardsB || cardsB.chapter !== 1) return fail('B: no Chapter 1 card after the skip');
  await S.shot('ch1_intro_skip_m01');

  // ---- C. Continue on this save never plays the intro.
  await toTitle();
  if (ui().title.focus !== 'continue') return fail(`C: title focus ${ui().title.focus}`);
  e0 = D.events().length;
  await S.key('Enter');
  await S.until('M01 on Continue', () => ms().status === 'running' && ms().id === 'M01' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const startsC = evSince(e0, 'cutscene:start').map((e) => e.data.id);
  note(`C: cutscenes on Continue ${JSON.stringify(startsC)}`);
  if (startsC.includes('CH1_intro')) return fail('C: Continue played the intro');
  D.mission('abandon');
  return { ok: true, log, summary: { introSec: total, handoverMove: Number(move.toFixed(3)), handoverTurnDeg: Number(turn.toFixed(2)) } };
} catch (e) {
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  return fail(String(e && e.message ? e.message : e));
}
