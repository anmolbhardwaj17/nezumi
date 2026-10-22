// P4-010: the flashback presentation on the FLASHBACK debug mission (play_as young_tetsu, the den in the past era).
// With Haru's loadout on the save (a gadget and two cosmetics): the "Thirty years ago" card (三十年前) shows at the start;
// then the player is young_tetsu (debug state), nothing is on him (no cosmetic, no gadget) and the HUD shows no gadget or
// throw chip; the look is the sepia flashback grade with grain and a vignette; the music is the flashback state on
// mus_flashback (its placeholder stem until a file arrives); a young_tetsu line is captioned "Young Tetsu" with his
// portrait. After the mission (abandon, then a den load) Haru is back with his cosmetics and gadget, the save untouched,
// and the HUD shows his gadget and throw chips again (P4-041: the throw slot is out of the DOM while locked).
// Shots: flashback_card, flashback_den_past (lightcheck mean 0.10 or more), flashback_subtitle, flashback_haru_back.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
// P4-041: a pepper pellet in the pouch too, so the throw chip must leave with the locked loadout and come back with Haru.
const SAVE = { owned: ['sunglasses', 'chain'], equipped: { eyes: 'sunglasses', neck: 'chain' }, gadgets: { owned: ['thread_line', 'pepper_pellet'], equipped: 'thread_line', pouch: 'pepper_pellet' } };
try {
  D.ui('den', { save: SAVE });
  D.ui('setting', { path: 'access.subtitles', value: true });
  // The card's hold is stopped while it is checked and shot (a shot under load can take longer than the hold).
  D.ui('chapterCardHold', { on: true });
  const started = D.startMission('FLASHBACK');
  await S.until('the flashback card', () => ui().chapterCard.visible && ui().chapterCard.card === 'CH3_card_flashback' && ui().chapterCard.phase === 'hold', 30, { paused: true, wallMs: 90000 });
  const c = ui().chapterCard;
  note(`card: "${c.kicker}" / ${c.ja} / ${c.en}, art ${c.image} (${c.art}), mission ${ms().status}`);
  if (c.ja !== '三十年前' || c.en !== 'Thirty years ago' || c.kind !== 'text') return fail(`card text ${JSON.stringify(c)}`);
  if (!document.fonts.check('700 64px "Noto Sans JP"', c.ja)) return fail('the card kanji glyphs are not loaded (tofu risk)');
  if (ms().status === 'running') return fail('the flashback ran under its card');
  // Under the card the young rat already stands in the past.
  const under = D.state().player;
  note(`under the card: player ${under && under.variant}`);
  if (!under || under.variant !== 'young_tetsu') return fail(`player under the card is ${under && under.variant}`);
  await window.__shot('flashback_card');
  D.ui('chapterCardHold', { on: false });
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
  await S.until('the card to leave', () => !ui().chapterCard.visible, 5, { paused: true, wallMs: 10000 });
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
  await started;
  await S.until('the flashback running', () => ms().status === 'running' && !ui().loading.visible, 20, { paused: true, wallMs: 30000 });
  await S.waitSim(1.2);

  // Who the player is and what is on him.
  const st = D.state();
  const lo = D.region('playerLoadout');
  note(`player variant ${st.player && st.player.variant}; loadout ${JSON.stringify(lo)}`);
  if (!st.player || st.player.variant !== 'young_tetsu') return fail(`player variant ${st.player && st.player.variant}, want young_tetsu`);
  if (!lo.locked) return fail('the loadout is not locked on young Tetsu');
  const worn = Object.entries(lo.worn).filter(([, v]) => v !== null);
  if (worn.length) return fail(`young Tetsu wears ${JSON.stringify(worn)}`);
  if (lo.gadget !== null) return fail(`young Tetsu has the gadget ${lo.gadget}`);
  if (!lo.save || lo.save.gadget !== 'thread_line' || lo.save.equipped.eyes !== 'sunglasses' || lo.save.equipped.neck !== 'chain') return fail(`the save loadout changed: ${JSON.stringify(lo.save)}`);
  const hud = ui().hud;
  const chips = { gadget: hud.gadget, throwChip: hud.throwChip, gadgetEl: document.querySelectorAll('.hud-gadget-chip').length, throwEl: document.querySelectorAll('.hud-throw, .hud-throw-chip').length };
  note(`HUD chips ${JSON.stringify(chips)}, locked ${hud.loadoutLocked}`);
  if (chips.gadget || chips.throwChip || chips.gadgetEl || chips.throwEl) return fail(`a gadget or throw chip shows: ${JSON.stringify(chips)}`);

  // The look: the sepia flashback grade, grain and the vignette.
  const look = D.region('flashbackLook');
  note(`look ${JSON.stringify(look)}`);
  if (look.era !== 'past' || !look.flashback || look.grade !== 'flashback' || !(look.grain > 0) || !(look.vignette > 0)) return fail(`not the flashback look: ${JSON.stringify(look)}`);

  // The music: the flashback state on mus_flashback (a placeholder stem until Anmol's file arrives).
  await S.until('the flashback music', () => {
    const m = D.audio('state').music;
    const bed = m.layers.find((l) => l.layer === 'bed');
    return m.scene === 'flashback' && m.track === 'mus_flashback' && bed && bed.id === 'mus_flashback' && (bed.source === 'placeholder' || bed.source === 'file') && bed.playing;
  }, 20, { paused: true, wallMs: 40000 });
  const m = D.audio('state').music;
  const bed = m.layers.find((l) => l.layer === 'bed');
  note(`music scene ${m.scene}, track ${m.track}, bed ${bed.id} from ${bed.source}, playing ${bed.playing}`);

  // The den in the past at rat height (the follow camera): the readable sepia shot.
  await S.frames(3);
  await window.__shot('flashback_den_past');
  // A young Tetsu line: named Young Tetsu, his portrait in the box.
  D.ui('say', { id: 'M24_cook_turns' });
  await S.until('the young Tetsu line', () => {
    const name = document.querySelector('.subtitle-box:not([hidden]) .sub-name');
    const box = document.querySelector('.subtitle-box');
    return name && name.textContent === 'Young Tetsu' && box && box.dataset.portrait === 'ready';
  }, 10, { paused: true, wallMs: 20000 });
  const pic = document.querySelector('.subtitle-box .sub-portrait');
  const src = pic ? pic.style.backgroundImage : '';
  note(`subtitle: ${document.querySelector('.subtitle-box .sub-name').textContent}, portrait ${src}`);
  if (!/portrait_young_tetsu/.test(src)) return fail(`the portrait is not young Tetsu's: ${src}`);
  await S.frames(3);
  await window.__shot('flashback_subtitle');

  // Over: Haru is back at the next load with his cosmetics and gadget.
  D.mission('abandon');
  await D.loadRegion('den', { time: 'night', weather: 'clear', era: 'present' });
  await S.until('the den with Haru', () => D.state().region === 'den' && D.state().player && D.state().player.grounded, 10, { paused: true, wallMs: 30000 });
  await S.waitSim(0.6);
  const back = D.region('playerLoadout');
  note(`after: player ${D.state().player.variant}, loadout ${JSON.stringify(back)}, HUD gadget ${ui().hud.gadget}`);
  if (D.state().player.variant !== 'haru') return fail(`player after the flashback is ${D.state().player.variant}`);
  if (back.locked || back.worn.eyes !== 'sunglasses' || back.worn.neck !== 'chain' || back.gadget !== 'thread_line') return fail(`Haru's loadout did not come back: ${JSON.stringify(back)}`);
  if (D.region('flashbackLook').flashback) return fail('the present den still has the flashback look');
  await S.frames(3);
  const hudBack = ui().hud;
  const throwBack = { throwChip: hudBack.throwChip, throwEl: document.querySelectorAll('.hud-throw-chip').length };
  note(`after: HUD gadget ${hudBack.gadget}, throw ${JSON.stringify(throwBack)}`);
  if (!hudBack.gadget) return fail('the HUD gadget chip did not come back with Haru');
  if (!throwBack.throwChip || throwBack.throwChip.id !== 'pepper_pellet' || throwBack.throwEl !== 1) return fail(`the HUD throw chip did not come back with Haru: ${JSON.stringify(throwBack)}`);
  await window.__shot('flashback_haru_back');
  return { ok: true, log, summary: { card: c, look, music: { scene: m.scene, track: m.track, source: bed.source }, loadout: lo, chips, back, throwBack } };
} catch (e) {
  return fail(String((e && e.stack) || e));
} finally {
  D.ui('chapterCardHold', { on: false });
}
