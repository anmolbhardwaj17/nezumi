// HUD with a real mission, results screen and the title flow (P1-008). Page-side script, TEST mission.
// Tracker and marker from mission facts, the "Talk" prompt (key label from the bindings), the cheese counter on a pickup,
// then results (complete and failed), Retry, Quit to title, Continue.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = async (code) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  await sleep(70);
  window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  await sleep(90);
};
const ui = () => D.ui('state');
const until = async (label, fn, ms = 6000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await sleep(60);
  }
  log.push(`timeout: ${label}`);
  return false;
};
const grounded = () => D.state().player && D.state().player.grounded;
try {
  await D.startMission('TEST');
  if (!(await until('grounded', grounded, 8000))) return fail('rat never grounded');
  await sleep(400);
  let s = ui();
  log.push(`tracker ${JSON.stringify(s.hud.tracker)} marker ${s.hud.marker}`);
  if (s.screen !== 'play') return fail(`screen ${s.screen}`);
  if (!s.hud.tracker || !String(s.hud.tracker.text).includes('lane marker')) return fail('tracker should show the first TEST objective');
  if (!String(s.hud.tracker.kicker).includes('Step 1 of 3')) return fail(`step counter wrong: ${s.hud.tracker.kicker}`);
  if (!s.hud.marker) return fail('objective marker missing');
  await window.__shot('hud_mission_start');

  // The marker can be switched off in the settings.
  D.ui('setting', { path: 'access.objectiveMarker', value: false });
  await sleep(250);
  if (ui().hud.marker) return fail('marker should be hidden when the setting is off');
  D.ui('setting', { path: 'access.objectiveMarker', value: true });
  await sleep(250);

  // Cheese pickup shows the counter.
  D.region('cameraPlace', { feet: [-0.9, 0, 0.9], yaw: 0, pitch: 0.2 });
  if (!(await until('cheese counter', () => ui().hud.cheese, 4000))) return fail('cheese counter did not show on pickup');
  log.push(`cheese ${ui().hud.cheese}`);
  await sleep(500);
  await window.__shot('hud_mission_cheese');

  // Talk objective: walk to the spot, the prompt appears with the interact key.
  await D.mission('complete', { id: 'reach_lane' });
  await sleep(300);
  D.respawn('talk_spot');
  if (!(await until('talk prompt', () => ui().hud.prompt && ui().hud.prompt.includes('Talk'), 4000))) return fail(`no Talk prompt: ${JSON.stringify(ui().hud)}`);
  log.push(`prompt ${ui().hud.prompt}`);
  if (!ui().hud.prompt.startsWith('E')) return fail(`prompt should show the E key: ${ui().hud.prompt}`);
  await sleep(300);
  await window.__shot('hud_mission_prompt');

  // Talking shows the subtitle box with the speaker's portrait.
  D.input('interact', true);
  await sleep(120);
  D.input('interact', false);
  if (!(await until('dialogue', () => !!D.mission('state').dialogue, 4000))) return fail('talking did not start the dialogue');
  await sleep(900);
  await window.__shot('hud_dialogue');
  const box = document.querySelector('.subtitle-box');
  if (!box || box.hidden) return fail('subtitle box is not showing');
  if (!getComputedStyle(box.querySelector('.sub-portrait')).backgroundImage.includes('portrait_')) log.push('note: no portrait image on the first speaker');
  await D.mission('skipDialogue');
  await sleep(300);

  // Results (complete).
  await D.mission('complete', { id: 'talk' });
  await D.mission('complete', { id: 'reach_course' });
  if (!(await until('results', () => ui().screen === 'results', 4000))) return fail(`results screen did not show, screen ${ui().screen}`);
  const r = ui().results;
  log.push(`results rows ${r.items.map((i) => i.id).join(',')}`);
  if (!ui().paused) return fail('the game should pause behind the results');
  await sleep(300);
  await window.__shot('ui_results');
  // Retry (Enter on the first button) starts the mission again and the results go away.
  // The first button is "Next mission" once a later story mission exists (M01 after TEST): move to Retry explicitly.
  for (let i = 0; i < 3 && ui().results.focus !== 'retry'; i++) await key('ArrowDown');
  if (ui().results.focus !== 'retry') return fail(`could not focus Retry: ${ui().results.focus}`);
  await key('Enter');
  if (!(await until('play after retry', () => ui().screen === 'play' && !ui().paused, 8000))) return fail(`retry did not resume play: ${ui().screen}`);
  if (!(await until('grounded again', grounded, 8000))) return fail('no rat after retry');

  // Results (failed).
  D.mission('fail', { reason: 'test' });
  if (!(await until('failed results', () => ui().screen === 'results', 4000))) return fail('failed results did not show');
  await sleep(300);
  await window.__shot('ui_results_failed');
  // Quit to title.
  for (let i = 0; i < 4 && ui().results.focus !== 'quit'; i++) await key('ArrowDown');
  await key('Enter');
  if (!(await until('title', () => ui().screen === 'title', 4000))) return fail(`quit did not reach the title: ${ui().screen}`);
  if (ui().title.focus !== 'continue') return fail(`title should focus Continue when a save exists, got ${ui().title.focus}`);
  await sleep(900);
  await window.__shot('ui_title_continue');
  await key('Enter');
  if (!(await until('continue', () => ui().screen === 'play' && D.state().mission === 'TEST', 10000))) return fail(`Continue did not start the mission: ${ui().screen} ${D.state().mission}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
