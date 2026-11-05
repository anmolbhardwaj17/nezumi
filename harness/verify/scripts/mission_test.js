// Mission runtime on the TEST mission (P1-009). Page-side async function body, window.__nezumi only.
// reach (rat placed on the anchor, the real trigger fires) -> talk (real interact input, subtitles, missing voice files)
// -> walk onto the door link (region streaming) -> reach, then results, save, checkpoint restart, wardrobe cosmetics.
const D = window.__nezumi.debug;
const log = [];
const frames = (n) =>
  new Promise((resolve) => {
    let i = 0;
    const f = () => (++i >= n ? resolve() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
// Timing (P2-122): waits are game conditions with sim second timeouts, render frames (window.__sim) or, for the fade
// overlay, the CSS animation itself (S.uiIdle). No wall clock waits.
const S = window.__sim;
const until = async (what, test, simSec = 6) => {
  try {
    await S.until(what, test, simSec);
    return true;
  } catch (e) {
    log.push(`${e && e.message ? e.message : e}: ${JSON.stringify(M())}`);
    return false;
  }
};

D.mission('resetSave');
await D.startMission('TEST');
await frames(10);
let st = D.state();
if (st.mission !== 'TEST' || st.region !== 'test_room' || st.missionStatus !== 'running') return fail(`start state wrong: ${JSON.stringify(st)}`);
if (M().objective?.id !== 'reach_lane') return fail(`first objective should be reach_lane: ${JSON.stringify(M().objective)}`);
log.push(`started: ${st.objective}`);
await S.uiIdle('the fade overlay to clear'); // the title overlay fades out
await window.__shot('mission_start');

// Wardrobe: equipping through the save shows on the rat model.
D.mission('equip', { slot: 'eyes', id: 'sunglasses' });
await frames(3);
const worn = D.region('playerInfo').cosmetics;
if (worn.eyes !== 'sunglasses') return fail(`equipped sunglasses should be applied to the rat: ${JSON.stringify(worn)}`);
D.mission('equip', { slot: 'eyes', id: null });
await frames(3);
if (D.region('playerInfo').cosmetics.eyes !== null) return fail('unequip should clear the slot');

// Hidden cheese: touch cheese_1 (placed at -0.9, 0, 0.9) by standing on it.
D.region('cameraPlace', { feet: [-0.9, 0, 0.9], yaw: 0 });
if (!(await until('cheese_1', () => M().cheese.found.includes('cheese_1'), 3))) return fail('hidden cheese was not collected');
await frames(5);

// Reach: put the rat on the anchor; the runtime sees the real position.
D.respawn('lane_step');
if (!(await until('objective talk', () => M().objective?.id === 'talk', 3))) return fail('reach objective did not complete on arrival');
if (M().checkpoint !== 'cp1') return fail(`checkpoint cp1 expected, got ${M().checkpoint}`);
log.push('reach done, cp1');

// Talk: interact at the spot starts the dialogue (subtitles, voice ids with no files).
D.respawn('talk_spot');
if (!(await until('talk prompt', () => D.state().player?.focus === 'talk_talk', 3))) return fail(`talk interactable not in focus: ${D.state().player?.focus}`);
D.timeScale(4);
D.input('interact', true);
await frames(2);
D.input('interact', false);
if (!(await until('dialogue to start', () => M().dialogue === 'TEST_chat', 12))) return fail('dialogue did not start');
// P3-041: wait (sim seconds, polled every frame) for a line on screen, then hold the sim on that step for the check and the
// shot. A single sample a few frames in, after a shot, at 4x time missed the line on a loaded machine (the sim ran on
// through the shot into the gap between lines, or past the last one).
const box = document.querySelector('.subtitle-box');
const lineShown = () => box && !box.hidden && !!document.querySelector('.sub-text')?.textContent;
// The hold lands on the next step: if that step ended the line, wait for the next one (three tries).
let heldSub = false;
for (let k = 0; k < 3; k++) {
  if (!(await until('the subtitle box', lineShown, 12))) return fail('subtitle box should be visible during the dialogue');
  heldSub = await S.holdNow();
  if (lineShown()) break;
  if (heldSub) D.region('simHold', { release: true });
  heldSub = false;
}
try {
  if (!box || box.hidden) return fail('subtitle box should be visible during the dialogue');
  if (!D.events().some((e) => e.type === 'dialogue:line')) return fail('a subtitle is up but no dialogue:line event was sent');
  if (!document.querySelector('.sub-text')?.textContent) return fail('subtitle text is empty');
  log.push(`subtitle: ${document.querySelector('.sub-name')?.textContent}: ${document.querySelector('.sub-text')?.textContent}`);
  await frames(1);
  await window.__shot('mission_dialogue');
} finally {
  if (heldSub) D.region('simHold', { release: true });
}
if (!(await until('dialogue to end', () => M().dialogue === null && M().objective?.id === 'reach_course', 80))) return fail('dialogue did not finish and complete the talk objective');
D.timeScale(1);
if (M().checkpoint !== 'cp2') return fail(`checkpoint cp2 expected, got ${M().checkpoint}`);
const lines = D.events().filter((e) => e.type === 'dialogue:line').length;
if (lines !== 3) return fail(`expected 3 dialogue:line events, got ${lines}`);
log.push('talk done, cp2');

// Region link: the course is preloaded, walking onto the door anchor travels.
const resident = D.region('memory').regions.slice().sort().join();
log.push(`resident before travel: ${resident}`);
if (resident !== 'test_course,test_room') return fail(`test_course should be preloaded: ${resident}`);
D.respawn('door_course');
if (!(await until('travel to test_course', () => D.state().region === 'test_course', 8))) return fail('walking onto the door link did not travel');
await frames(20);
await window.__shot('mission_course');
if (D.state().region !== 'test_course') return fail('bounced back through the arrival link');

// Reach the last objective in the second region.
D.respawn('a_hop');
if (!(await until('complete', () => M().status === 'complete', 3))) return fail('mission did not complete');
const r = M().results;
log.push(`results ${JSON.stringify(r)}`);
if (!r || r.outcome !== 'complete' || r.grade !== 'S' || r.objectives.done !== 3) return fail(`unexpected results ${JSON.stringify(r)}`);
if (r.cheese.found !== 1 || r.cheese.total !== 3) return fail(`cheese counts wrong ${JSON.stringify(r.cheese)}`);
if (r.cheeseGained !== 5 + 10) return fail(`expected 15 cheese gained, got ${r.cheeseGained}`);
const save = D.mission('save');
if (save.cheese !== 15 || !save.missions.TEST?.completed) return fail(`save not updated: ${JSON.stringify(save)}`);
const evTypes = new Set(D.events().map((e) => e.type));
for (const t of ['start', 'objective_complete', 'checkpoint', 'travel', 'complete', 'cheese']) if (!evTypes.has(t)) return fail(`event ${t} missing`);
await window.__shot('mission_complete');

// Restart goes back to the latest checkpoint (cp2) in test_room.
await D.mission('restart');
await frames(20);
if (D.state().region !== 'test_room' || M().objective?.id !== 'reach_course' || M().status !== 'running') return fail(`restart should resume at cp2: ${JSON.stringify(M())}`);

// Starting from a checkpoint works too.
await D.startMission('TEST', { checkpoint: 1 });
await frames(10);
if (M().objective?.id !== 'talk' || D.state().region !== 'test_room') return fail(`checkpoint 1 start wrong: ${JSON.stringify(M())}`);

// Unknown mission rejects cleanly.
let rejected = false;
try {
  await D.startMission('M99');
} catch {
  rejected = true;
}
if (!rejected) return fail('startMission with an unknown id should reject');
log.push('ok');
return { ok: true, log };
