// P6-002 less text on screen, on real missions. Page-side script (lockstep). Sim clock only; the hint's fade is wall clock
// (`wall` caps).
//   A  M16 from cp_nests (a fresh save, Chapter 2, Smart): the gather step's hint shows when the step first starts (why first),
//      goes after its hold (faded time), comes back after 20 s with no progress (why return), and fades as {squeak} is used
//      (faded used). While it is down the step number, the goal and the marker stay.
//   B  A staged catch at the step: back at the checkpoint the hint is up again (why catch). A second catch: Ginko says the
//      step's tip from the mission data on the subtitle line, once.
//   C  Hints Off: two more catches, no hint and no tip, the marker and step number stay. Hints Full: the full text and hint
//      stay up past the hold.
//   D  M27 (Chapter 3, Smart): the card shows the goal alone. M07 (Chapter 1): the full text and hint stay up past the hold.
// Staging: mission starts, `mission('fail')` catches, the setting by `ui('setting')`. Negative control:
// NEZUMI_QUERY=noStepHints=1 turns the rule off for the card (every hint stays up): must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const rule = () => D.ui('stepHints');
const tracker = () => ui().hud.tracker;
const wall = { paused: true, wallMs: 6000 };
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const subtitle = () => (document.querySelector('.subtitle-box')?.textContent ?? '').trim();
const grounded = () => D.state().player && D.state().player.grounded;
const until = async (label, fn, simSec = 8, o = {}) => {
  try {
    await S.until(label, fn, simSec, o);
    return true;
  } catch (e) {
    log.push(String(e && e.message ? e.message : e));
    return false;
  }
};
const start = async (id, checkpoint, region) => {
  D.ui('setting', { path: 'access.hints', value: 'smart' });
  await D.startMission(id, { checkpoint });
  if (!(await until(`${id} in ${region}, grounded`, () => D.state().region === region && grounded(), 20))) throw new Error(`${id}: not in ${region}`);
};
const clearCard = async (what) => {
  await S.until(`the black clear for ${what}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
};
const clearShot = async (name) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return S.shot(name);
};
/** A catch at the step, back in play at the checkpoint. */
const stageCatch = async (label) => {
  const before = D.mission('state').retries;
  D.mission('fail', { reason: 'caught', by: 'night_cook' });
  if (!(await until(`${label}: back in play`, () => D.mission('state').retries > before && D.mission('state').status === 'running' && grounded(), 20, { paused: true, wallMs: 20000 }))) throw new Error(`${label}: never back in play`);
  await clearCard(label);
};
const markerUp = () => {
  const h = ui().hud;
  return h.tracker && h.tracker.step > 0 && (h.goal || h.marker) ? true : false;
};

try {
  // ---- A
  await start('M16', 1, 'back_alley');
  const step = D.mission('state').objective;
  note(`step ${step.id}: "${step.text}" / "${step.hint}" tip "${step.tip}"`);
  if (step.id !== 'm16_gather' || !step.tip) return fail(`expected the gather step with a tip, got ${JSON.stringify(step)}`);
  if (!(await until('the first show', () => tracker() && tracker().hint && rule().why === 'first', 6))) return fail(`no first show: ${JSON.stringify(rule())}`);
  const firstAt = S.clock().t;
  note(`first show: tracker ${JSON.stringify(tracker())}`);
  await clearShot('step_hints_first');
  if (!(await until('the hold ends', () => rule().up === false, 20))) return fail('the hint never went down');
  const gone = S.clock().t;
  if (rule().history.at(-1).faded !== 'time') return fail(`first fade: ${JSON.stringify(rule().history.at(-1))}`);
  note(`faded after ${(gone - firstAt).toFixed(1)} s`);
  if (!(await until('the card with no hint', () => tracker() && tracker().hint === null, 1, wall))) return fail(`the hint line stayed: ${JSON.stringify(tracker())}`);
  if (!markerUp()) return fail(`step number or marker gone with the hint: ${JSON.stringify(ui().hud.tracker)} goal ${JSON.stringify(ui().hud.goal)}`);
  await clearShot('step_hints_goal_only');
  await S.waitSim(15);
  if (rule().up || tracker().hint !== null) return fail(`the hint came back ${(S.clock().t - gone).toFixed(1)} s after it went`);
  if (!(await until('the 20 s return', () => rule().up === true && rule().why === 'return', 8))) return fail(`no return: ${JSON.stringify(rule())}`);
  const back = S.clock().t - gone;
  note(`came back ${back.toFixed(1)} s after it went, no progress`);
  if (back < 19.5 || back > 21.5) return fail(`the return took ${back.toFixed(1)} s`);
  if (!(await until('the returned hint on the card', () => tracker().hint, 1, wall))) return fail('the returned hint is not on the card');
  await clearShot('step_hints_return');
  await S.waitSim(2.2);
  D.input('squeak', true);
  await S.waitSim(0.3);
  D.input('squeak', false);
  if (!(await until('the fade on use', () => rule().up === false, 2))) return fail(`squeak did not take it down: ${JSON.stringify(rule())}`);
  const faded = rule().history.at(-1).faded;
  if (faded !== 'used' && faded !== 'count') return fail(`fade on use: ${JSON.stringify(rule().history.at(-1))}`);
  if (!(await until('the used hint off the card', () => tracker().hint === null, 1, wall))) return fail('the used hint stayed on the card');
  note(`faded on use (${faded})`);

  // ---- B
  await stageCatch('catch 1');
  if (!(await until('the hint after a catch', () => rule().up === true && rule().why === 'catch' && tracker().hint, 6))) return fail(`no return after the catch: ${JSON.stringify(rule())}`);
  note(`after catch 1: ${JSON.stringify(tracker())}, ${rule().catches} catch(es), tips ${rule().tips.length}`);
  await clearShot('step_hints_catch');
  if (rule().tips.length) return fail('a tip after one catch');
  await stageCatch('catch 2');
  // A tip never cuts a story line, so it waits out what the restart's beat plays (quoted). The wait is long enough for those.
  const tipFrom = S.clock().t;
  let lineAt8 = null;
  if (!(await until('the tip', () => {
    if (lineAt8 === null && S.clock().t - tipFrom >= 8) lineAt8 = subtitle() || '(none)';
    return rule().tips.length === 1;
  }, 25))) return fail(`no tip after two catches: line up "${subtitle()}", ${JSON.stringify(rule())}`);
  note(`the tip came ${(S.clock().t - tipFrom).toFixed(1)} s after the restart${lineAt8 ? `; at 8 s the line up was "${lineAt8}"` : ''}`);
  if (rule().tips[0].text !== step.tip) return fail(`wrong tip: ${JSON.stringify(rule().tips)}`);
  if (!(await until('the tip on the subtitle line', () => subtitle().includes(step.tip.slice(0, 20)), 3))) return fail(`the tip is not on the subtitle line: "${subtitle()}"`);
  note(`tip on the subtitles: "${subtitle()}"`);
  await clearShot('step_hints_tip');
  await S.waitSim(8);
  if (rule().tips.length !== 1) return fail(`the tip was said again: ${JSON.stringify(rule().tips)}`);

  // ---- C
  D.ui('setting', { path: 'access.hints', value: 'off' });
  await stageCatch('off catch 3');
  await stageCatch('off catch 4');
  await S.waitSim(4);
  if (tracker().hint !== null || rule().tips.length !== 1) return fail(`Off: hint ${tracker().hint}, tips ${rule().tips.length}`);
  if (!markerUp()) return fail('Off: the step number or the marker went');
  note(`Off: ${JSON.stringify(tracker())}`);
  await clearShot('step_hints_off');
  D.ui('setting', { path: 'access.hints', value: 'full' });
  await S.waitSim(18);
  if (!tracker().hint) return fail('Full: the hint is down past the hold');
  note(`Full: ${JSON.stringify(tracker())}`);

  // ---- D
  await D.startMission('M27');
  D.ui('setting', { path: 'access.hints', value: 'smart' });
  if (!(await until('M27 on the card', () => D.state().region !== 'back_alley_x' && grounded() && tracker() && tracker().step > 0, 20))) return fail('M27: no card');
  await S.waitSim(1);
  const m27 = D.mission('state').objective;
  note(`M27: "${m27.text}" reads "${tracker().text}"`);
  if (tracker().text !== 'Follow Mori down the alley to the street') return fail(`M27 card: "${tracker().text}"`);
  await clearShot('step_hints_m27_goal');
  await start('M07', 1, 'ramen_kitchen');
  await S.waitSim(12);
  const m07 = D.mission('state').objective;
  note(`M07: ${JSON.stringify(tracker())}`);
  if (tracker().text !== m07.text || !tracker().hint || rule().fuller !== true) return fail(`Chapter 1 lost its text or hint: ${JSON.stringify(tracker())}`);
  await clearShot('step_hints_m07_chapter1');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
