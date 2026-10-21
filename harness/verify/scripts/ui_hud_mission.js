// HUD with a real mission, results screen and the title flow (P1-008). Page-side script, TEST mission.
// Tracker and marker from mission facts, the "Talk" prompt (key label from the bindings), the cheese counter on a pickup,
// then results (complete and failed), Retry, Quit to title, Continue (the den hub, P2-026).
// Timing (P2-122): game waits are sim time or a game condition (window.__sim); the title and results screens pause the sim,
// so their waits count wall time only and a UI shot waits for the CSS animations to finish (S.uiIdle), never a fixed sleep.
const D = window.__nezumi.debug;
const S = window.__sim;
// P2B-116: a still after a staged catch must never land in the caught flow's wall clock fade to black (P2B-115): every
// such still goes through clearShot, which waits for #fade-overlay to be clear (wall capped, so a held sim is fine).
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name, take = S.shot) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return take(name);
};
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = S.key;
const ui = () => D.ui('state');
/** A game condition polled once per frame: `simSec` of sim, or wall time only with `o.paused` (menus). False on timeout. */
const until = async (label, fn, simSec = 6, o = {}) => {
  try {
    await S.until(label, fn, simSec, o);
    return true;
  } catch (e) {
    log.push(String(e && e.message ? e.message : e));
    return false;
  }
};
const menu = { paused: true, wallMs: 10000 };
const wait = (sec) => S.waitSim(sec);
const grounded = () => D.state().player && D.state().player.grounded;
try {
  await D.startMission('TEST');
  if (!(await until('grounded', grounded, 8))) return fail('rat never grounded');
  await wait(0.4);
  let s = ui();
  log.push(`tracker ${JSON.stringify(s.hud.tracker)} marker ${s.hud.marker}`);
  if (s.screen !== 'play') return fail(`screen ${s.screen}`);
  if (!s.hud.tracker || !String(s.hud.tracker.text).includes('lane marker')) return fail('tracker should show the first TEST objective');
  if (!String(s.hud.tracker.kicker).includes('Step 1 of 3')) return fail(`step counter wrong: ${s.hud.tracker.kicker}`);
  if (!s.hud.marker) return fail('objective marker missing');
  await S.shot('hud_mission_start');

  // P3-049: the HUD (the objective panel with it) is off while the loading screen is up and while it fades out, and comes
  // back once it is gone. A region switch mid mission showed the panel through the card's crossfade.
  D.ui('loadingDemo', { chapter: 1, title: 'Kitchen After Close' });
  if (!(await until('the HUD off under the loading screen', () => !ui().hud.active, 1, menu))) return fail('the HUD stays on under the loading screen');
  D.ui('loadingDemo', { hide: true, fadeMs: 320 });
  await S.frames(2);
  const fading = ui();
  log.push(`loading fade out: phase ${fading.loading?.phase}, hud active ${fading.hud.active}`);
  if (fading.loading?.phase === 'out' && fading.hud.active) return fail('the HUD came back during the loading screen fade out');
  if (!(await until('the HUD back after the loading screen', () => ui().hud.active && !ui().loading?.visible && !!ui().hud.tracker, 2, menu))) return fail(`the HUD did not come back: ${JSON.stringify({ hud: ui().hud.active, loading: ui().loading?.phase, tracker: ui().hud.tracker })}`);

  // The marker can be switched off in the settings.
  D.ui('setting', { path: 'access.objectiveMarker', value: false });
  // The HUD reads its facts every few frames: wait for it rather than a fixed time.
  if (!(await until('marker hidden', () => !ui().hud.marker, 1))) return fail('marker should be hidden when the setting is off');
  D.ui('setting', { path: 'access.objectiveMarker', value: true });
  if (!(await until('marker back', () => ui().hud.marker, 1))) return fail('marker did not come back when the setting is on');

  // Cheese pickup shows the counter.
  D.region('cameraPlace', { feet: [-0.9, 0, 0.9], yaw: 0, pitch: 0.2 });
  if (!(await until('cheese counter', () => ui().hud.cheese, 4))) return fail('cheese counter did not show on pickup');
  log.push(`cheese ${ui().hud.cheese}`);
  await wait(0.5);
  await S.shot('hud_mission_cheese');

  // Talk objective: walk to the spot, the prompt appears with the interact key.
  await D.mission('complete', { id: 'reach_lane' });
  await wait(0.3);
  D.respawn('talk_spot');
  if (!(await until('talk prompt', () => ui().hud.prompt && ui().hud.prompt.includes('Talk'), 4))) return fail(`no Talk prompt: ${JSON.stringify(ui().hud)}`);
  log.push(`prompt ${ui().hud.prompt}`);
  if (!ui().hud.prompt.startsWith('E')) return fail(`prompt should show the E key: ${ui().hud.prompt}`);
  await wait(0.3);
  await S.shot('hud_mission_prompt');

  // Talking shows the subtitle box with the speaker's portrait.
  await S.press('interact');
  if (!(await until('dialogue', () => !!D.mission('state').dialogue, 4))) return fail('talking did not start the dialogue');
  await wait(0.9);
  await S.shot('hud_dialogue');
  const box = document.querySelector('.subtitle-box');
  if (!box || box.hidden) return fail('subtitle box is not showing');
  if (!getComputedStyle(box.querySelector('.sub-portrait')).backgroundImage.includes('portrait_')) log.push('note: no portrait image on the first speaker');
  await D.mission('skipDialogue');
  await wait(0.3);

  // Results (complete).
  await D.mission('complete', { id: 'talk' });
  await D.mission('complete', { id: 'reach_course' });
  if (!(await until('results', () => ui().screen === 'results', 4, menu))) return fail(`results screen did not show, screen ${ui().screen}`);
  const r = ui().results;
  log.push(`results rows ${r.items.map((i) => i.id).join(',')}`);
  if (!ui().paused) return fail('the game should pause behind the results');
  await S.uiIdle('the results screen to draw in');
  await window.__shot('ui_results');
  // Retry (Enter on the first button) starts the mission again and the results go away.
  // The first button is "Next mission" once a later story mission exists (M01 after TEST): move to Retry explicitly.
  for (let i = 0; i < 3 && ui().results.focus !== 'retry'; i++) await key('ArrowDown');
  if (ui().results.focus !== 'retry') return fail(`could not focus Retry: ${ui().results.focus}`);
  await key('Enter');
  if (!(await until('play after retry', () => ui().screen === 'play' && !ui().paused, 8, menu))) return fail(`retry did not resume play: ${ui().screen}`);
  if (!(await until('grounded again', grounded, 8))) return fail('no rat after retry');

  // A fail (P2-113): never a results screen; the caught flow fades, restarts at the checkpoint and names the reason.
  const failW = performance.now() - 1;
  D.mission('fail', { reason: 'test' });
  let sawResults = false;
  if (!(await until('the caught flow to end', () => {
    if (ui().screen === 'results') sawResults = true;
    return ui().retry.phase === 'idle' && D.mission('state').status === 'running';
  }, 6, menu))) return fail('the caught flow did not end');
  if (sawResults) return fail('a fail opened the results screen');
  // P2B-107: the toast is wall clock (1.5 s) and can be gone before a read at a fixed time on a loaded page: wait for the
  // HUD's own `hud:toast` event after the fail (by wall time, so a shifted event log is fine).
  const failToast = () => D.events().find((e) => e.type === 'hud:toast' && e.w >= failW);
  if (!(await until('the fail toast (hud:toast)', failToast, 5))) return fail('no hud:toast after the fail');
  if (failToast().data.text !== 'Mission failed') return fail(`fail toast reads ${JSON.stringify(failToast().data.text)}`);
  log.push(`fail: toast ${failToast().data.text} (on screen now ${JSON.stringify(ui().hud.toast)}), flow ${JSON.stringify(ui().retry.last)}`);
  await clearShot('ui_fail_toast');
  // Quit to title from the pause menu (Restart checkpoint and Quit stay there).
  await key('Escape');
  if (!(await until('pause', () => ui().screen === 'pause', 4, menu))) return fail(`pause did not open: ${ui().screen}`);
  const prow = ui().pause.items.map((i) => i.id);
  if (!prow.includes('restart') || !prow.includes('quit')) return fail(`pause rows ${prow}`);
  for (let i = 0; i < 8 && ui().pause.focus !== 'quit'; i++) await key('ArrowDown');
  if (ui().pause.focus !== 'quit') return fail(`could not focus Quit: ${ui().pause.focus}`);
  await key('Enter');
  if (!(await until('title', () => ui().screen === 'title', 4, menu))) return fail(`quit did not reach the title: ${ui().screen}`);
  if (ui().title.focus !== 'continue') return fail(`title should focus Continue when a save exists, got ${ui().title.focus}`);
  await S.uiIdle('the title to draw in');
  await clearShot('ui_title_continue', window.__shot);
  await key('Enter');
  // P2-026: TEST was completed, so the save is between missions: Continue opens the den hub (an unfinished mission resumes).
  if (!(await until('continue', () => ui().screen === 'play' && D.ui('den').active, 30, { paused: true, wallMs: 60000 }))) return fail(`Continue did not open the den hub: ${ui().screen} ${D.state().mission} ${D.state().region}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
