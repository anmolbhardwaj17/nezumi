// Cutscene sequencer (P2-032). Page-side script (async function body).
//   A  TEST_cut in the den plays to its end: one shot per camera shot with the letterbox bars and a subtitle up, the HUD
//      hidden, gameplay input muted, the camera checked clear (cameraInfo) at each; at the end the follow camera, the HUD
//      and the input come back and Haru stands where the last shot put him.
//   B  TEST_cut again, skipped by holding confirm (debug.input ui_confirm, as a player): the prompt ring fills, it skips
//      after about a second, the end state is applied (Haru on Tetsu's mat).
//   C  TEST_still: a painted still (keyart_chapter1) with a slow pan (two shots, the transform moves), then the chapter card.
//   D  The CUT debug mission: its cutscene objective completes when the cutscene ends, and (after a restart) when it is
//      skipped from the pause menu's Skip cutscene row.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const cut = () => D.ui('state').cutscene;
const sub = () => {
  const b = document.querySelector('.subtitle-box');
  return b && !b.hidden ? b.textContent : null;
};
const evIndex = () => D.events().length;
const evSince = (i, type) => D.events().slice(i).filter((e) => e.type === type);

try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the den rat', () => D.state().player && D.state().player.grounded, 20);
  await S.waitSim(0.5);

  // ---- A. Play TEST_cut to its end.
  let e0 = evIndex();
  if (D.ui('cutscene', { id: 'TEST_cut' }) !== true) return fail('ui(cutscene) refused TEST_cut');
  await S.until('the cutscene to start', () => cut().playing, 5);
  const shots = ['TEST_cut_s1', 'TEST_cut_s2', 'TEST_cut_s3'];
  for (let i = 0; i < shots.length; i++) {
    const id = shots[i];
    await S.until(`shot ${id}`, () => cut().shot === id, 30);
    // A line of this shot on screen and the bars fully in.
    await S.until(`a line in ${id}`, () => sub() !== null && cut().view.bars >= 0.99, 8);
    await S.waitSim(0.9);
    const c = cut();
    const info = D.region('cameraInfo');
    const ui = D.ui('state');
    const tlShot = c.timeline ? c.timeline.find((x) => x.id === id) : null;
    const rs = D.region('ratScreen');
    const boxR = document.querySelector('.subtitle-box').getBoundingClientRect();
    // P2-174: a shot with lines keeps the rat above the subtitle box (the cutscene camera tips down: cameraInfo.cutscene.subtitleTilt).
    note(`${id}: cut t ${c.t} (shot ${tlShot ? tlShot.start + '..' + tlShot.end : '?'}, line ${tlShot && tlShot.lines[0] ? tlShot.lines[0].start : '?'}), rat on screen ${rs && rs.visible ? [rs.x0, rs.y0, rs.x1, rs.y1].map(Math.round).join(',') : 'off'}, subtitle top ${Math.round(boxR.top)}, subtitle tilt ${D.region('cameraInfo').cutscene ? D.region('cameraInfo').cutscene.subtitleTilt : '?'}`);
    if (rs && rs.visible && rs.y1 > boxR.top - 2 && rs.y0 < boxR.bottom && rs.x1 > boxR.left && rs.x0 < boxR.right) return fail(`${id}: the subtitle box covers the rat (rat bottom ${Math.round(rs.y1)}, box top ${Math.round(boxR.top)})`);
    note(`${id}: line "${(sub() || '').slice(0, 50)}", bars ${c.view.bars}, fade ${c.view.fade}, hud ${ui.hud.active}, muted ${c.inputMuted}, camera clear ${info.clear} (inside ${info.inside}, line ${info.lineBlocked}, manual ${info.manual}), fallback ${c.shots[i] ? c.shots[i].fallback : '?'}`);
    if (!info.clear) return fail(`${id}: the cutscene camera is not clear (inside ${info.inside}, line ${info.lineBlocked})`);
    if (!info.cutscene) return fail(`${id}: cameraInfo does not report the cutscene camera`);
    if (ui.hud.active) return fail(`${id}: the HUD is up during the cutscene`);
    if (!c.inputMuted) return fail(`${id}: gameplay input is not muted`);
    if (!c.view.barRects.top || c.view.barRects.top[3] < window.innerHeight * 0.09) return fail(`${id}: no letterbox bar (${JSON.stringify(c.view.barRects)})`);
    if (c.view.fade > 0.05) return fail(`${id}: still faded (${c.view.fade})`);
    await S.shot(`cutscene_test_s${i + 1}`);
  }
  await S.until('the cutscene to end', () => !cut().playing, 30);
  await S.frames(3);
  const endA = evSince(e0, 'cutscene:end');
  const shotEvents = evSince(e0, 'cutscene:shot').map((e) => e.data && e.data.shot);
  note(`A end: ${JSON.stringify(endA.map((e) => e.data))}, shot events ${JSON.stringify(shotEvents)}`);
  if (endA.length !== 1 || endA[0].data.skipped !== false) return fail('A: no cutscene:end (played out)');
  if (shotEvents.join(',') !== shots.join(',')) return fail(`A: shots played ${shotEvents.join(',')}`);
  const after = D.ui('state');
  const infoA = D.region('cameraInfo');
  if (!after.hud.active || after.cutscene.inputMuted || infoA.manual || infoA.cutscene) return fail(`A: not back to play (hud ${after.hud.active}, muted ${after.cutscene.inputMuted}, manual ${infoA.manual})`);
  const mat = D.region('anchorPos', { name: 'tetsu_mat' });
  const p = D.state().player.pos;
  note(`A: Haru at ${p.map((n) => n.toFixed(2))}, mat ${mat.map((n) => n.toFixed(2))}`);
  if (Math.hypot(p[0] - mat[0], p[2] - mat[2]) > 0.08) return fail('A: Haru is not on the mat after the cutscene');
  await S.shot('cutscene_test_after');

  // ---- B. Skip by holding confirm.
  D.respawn('spawn_nest');
  await S.waitSim(0.3);
  e0 = evIndex();
  D.ui('cutscene', { id: 'TEST_cut' });
  await S.until('shot 1 again', () => cut().shot === 'TEST_cut_s1' && cut().view.bars >= 0.99, 10);
  D.input('ui_confirm', false);
  await S.frames(2);
  D.input('ui_confirm', true);
  const tHold = performance.now();
  await S.until('the hold ring to fill half', () => cut().skipProgress >= 0.4 || !cut().playing, 5);
  if (cut().playing) await S.shot('cutscene_test_skip_hold');
  await S.until('the skip', () => !cut().playing, 10);
  const heldMs = performance.now() - tHold;
  D.input('ui_confirm', false);
  await S.frames(3);
  const endB = evSince(e0, 'cutscene:end');
  const pb = D.state().player.pos;
  note(`B: skipped after holding ${Math.round(heldMs)} ms: ${JSON.stringify(endB.map((e) => e.data))}, Haru at ${pb.map((n) => n.toFixed(2))}, jumps since ${evSince(e0, 'player:mode').filter((e) => e.data && e.data.to === 'air').length}`);
  if (endB.length !== 1 || endB[0].data.skipped !== true) return fail('B: holding confirm did not skip');
  if (heldMs < 900) return fail(`B: skipped after only ${Math.round(heldMs)} ms of holding`);
  if (Math.hypot(pb[0] - mat[0], pb[2] - mat[2]) > 0.08) return fail('B: the skip did not apply the end state (Haru on the mat)');
  if (D.ui('state').cutscene.inputMuted) return fail('B: input still muted after the skip');

  // ---- C. A painted still with a pan, then the chapter card.
  e0 = evIndex();
  D.ui('cutscene', { id: 'TEST_still' });
  await S.until('the still', () => cut().shot === 'TEST_still_s1' && cut().view.still && cut().view.bars >= 0.99, 10);
  await S.waitSim(1.0);
  const panA = cut().view.still.transform;
  await S.shot('cutscene_still_a');
  await S.waitSim(3.5);
  const panB = cut().view.still.transform;
  note(`C: still ${JSON.stringify(cut().view.still)}, line "${sub()}"`);
  await S.shot('cutscene_still_b');
  note(`C: pan ${panA} -> ${panB}`);
  if (!panA || panA === panB) return fail('C: the painted still does not pan');
  if (cut().view.still.art !== 'image') return fail('C: the key art image is not shown');
  await S.until('the chapter card', () => D.ui('state').chapterCard.visible || !cut().playing, 15);
  note(`C: card ${JSON.stringify({ visible: D.ui('state').chapterCard.visible, kicker: D.ui('state').chapterCard.kicker })}`);
  if (!D.ui('state').chapterCard.visible) return fail('C: the chapter card did not show');
  await S.until('the still cutscene to end', () => !cut().playing, 20, { paused: true });
  if (evSince(e0, 'cutscene:end').length !== 1) return fail('C: no end');

  // ---- D. The cutscene objective of the CUT mission: completes on end, and on a skip from the pause menu.
  e0 = evIndex();
  await D.startMission('CUT');
  await S.until('the CUT cutscene', () => cut().playing && D.mission('state').objective && D.mission('state').objective.id === 'cut_intro', 15);
  D.timeScale(3);
  await S.until('the cutscene objective done', () => D.mission('state').objective && D.mission('state').objective.id === 'cut_walk', 40);
  D.timeScale(1);
  const endD = D.events().slice(e0).filter((e) => e.type === 'cutscene_end');
  note(`D: objective ${D.mission('state').objective.id} after ${JSON.stringify(endD.map((e) => e.data))}`);
  if (endD.length !== 1 || endD[0].data.skipped !== false) return fail('D: the mission did not see the cutscene end');

  e0 = evIndex();
  await D.startMission('CUT');
  await S.until('the CUT cutscene again', () => cut().playing && cut().shot === 'TEST_cut_s1', 15);
  // P3-042: what stood in front of the game when Escape went in (a loading screen fading out over the started mission
  // under load swallowed it: the pause was refused while the screen was anything but hidden).
  const atEsc = () => {
    const u = D.ui('state');
    const ll = u.loadingLast;
    return `screen ${u.screen}, loading ${u.loading.phase}, last load ${ll ? JSON.stringify({ shown: ll.shown, late: ll.late, upfront: ll.upfront, loadMs: Math.round(ll.loadMs) }) : 'none'}, card ${u.chapterCard.visible}, retry ${JSON.stringify(u.retry.phase ?? u.retry)}`;
  };
  // Stage that case on every run, on any machine: the screen fading out over the playing cutscene as Escape goes in.
  D.ui('loadingDemo', { title: 'Cutscene Test' });
  D.ui('loadingDemo', { hide: true, fadeMs: 1500 });
  if (D.ui('state').loading.phase !== 'out') return fail(`D: could not stage the loading screen's fade out (${atEsc()})`);
  note(`D: before Escape: ${atEsc()}`);
  await S.key('Escape');
  await S.until('the pause menu', () => D.ui('state').screen === 'pause', 3, { paused: true, ctx: () => `${atEsc()}; at Escape it was: ${log[log.length - 1]}` });
  const items = D.ui('state').pause.items.map((i) => i.id);
  note(`D: pause rows ${items.join(',')}`);
  if (!items.includes('skip_cutscene')) return fail('D: no Skip cutscene row in the pause menu');
  for (let i = 0; i < 6 && D.ui('state').pause.focus !== 'skip_cutscene'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await S.until('the objective after the skip', () => D.mission('state').objective && D.mission('state').objective.id === 'cut_walk', 10);
  const endE = D.events().slice(e0).filter((e) => e.type === 'cutscene_end');
  note(`D: after the pause menu skip: ${JSON.stringify(endE.map((e) => e.data))}, screen ${D.ui('state').screen}`);
  if (endE.length !== 1 || endE[0].data.skipped !== true) return fail('D: the skip did not complete the objective');
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  D.input('ui_confirm', false);
  D.timeScale(1);
  return fail(String(e && e.message ? e.message : e));
}
