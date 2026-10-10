// P2-016 cooking bot: the autopilot's cook({grade}) (src/debug/autopilot/cook.ts, action layer input only) gets A or S
// when it aims for A and C when it aims for C, on Cheese Rind Ramen, Menma Crunch and Sake Rice Ball (demo runs, no
// mission; speed 3 is the cooking's own time scale, like the autopilot's). Then a fake standard gamepad (navigator.
// getGamepads stub, the real GamepadDevice path) completes the chop step of Menma Crunch with the A button, timed from
// debug.ui('cooking'). Page-side: the body of an async function. Waits are render frames (the cooking pauses the sim).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ck = () => D.ui('cooking');
const untilFrames = async (what, fn, max = 60 * 60) => {
  for (let i = 0; i < max; i++) {
    const v = fn();
    if (v) return v;
    await S.frames(1);
  }
  throw new Error(`timeout waiting for ${what} after ${max} frames (${JSON.stringify({ phase: ck().phase, index: ck().index })})`);
};
try {
  await D.loadRegion('den', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const runs = [];
  let seed = 11;
  for (const dish of ['cheese_rind_ramen', 'menma_crunch', 'sake_rice_ball']) {
    for (const grade of ['A', 'C']) {
      const opened = D.ui('cookingDemo', { dish, seed: seed++, speed: 3 });
      if (!opened || !opened.open) return fail(`cookingDemo ${dish} did not open`);
      if (D.ui('state').screen !== 'cooking') return fail(`screen ${D.ui('state').screen} while cooking`);
      const r = await D.cook({ grade });
      runs.push({ dish, aim: grade, got: r.grade, score: r.score && Math.round(r.score * 1000) / 1000, steps: r.steps.map((s) => `${s.kind} ${s.grade} ${s.score.toFixed(2)}`).join(', '), frames: r.frames });
      note(`${dish} aim ${grade}: ${r.ok ? `${r.grade} ${r.score.toFixed(3)} (${r.steps.map((s) => `${s.kind} ${s.score.toFixed(2)}`).join(', ')}) in ${r.frames} frames` : `failed: ${r.reason}`}`);
      if (!r.ok) return fail(`${dish} aim ${grade}: ${r.reason}`);
      const want = grade === 'A' ? ['A', 'S'] : ['C'];
      if (!want.includes(r.grade)) return fail(`${dish} aimed ${grade} but got ${r.grade} (${r.score})`);
      await untilFrames('the cooking to close', () => !ck().open, 30);
      if (D.clock().paused) return fail('the game stayed paused after the cooking closed');
    }
  }

  // A fake Xbox pad: A (button 0) is confirm, a press in the cooking.
  const pad = { connected: true, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  const realPads = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : null;
  navigator.getGamepads = () => [pad];
  try {
    D.ui('cookingDemo', { dish: 'menma_crunch', seed: 5 });
    await untilFrames('the chop step to start', () => ck().phase === 'play');
    let down = false;
    let presses = 0;
    await untilFrames('the chop step to end', () => {
      const s = ck();
      if (s.phase !== 'play' || s.index !== 0) return true;
      if (down) {
        pad.buttons[0] = { pressed: false, value: 0 };
        down = false;
        return false;
      }
      const m = s.step.markers.find((x) => x.result === null);
      if (m && m.t - s.step.t <= s.dt / 2 + 1e-6) {
        pad.buttons[0] = { pressed: true, value: 1 };
        down = true;
        presses++;
      }
      return false;
    });
    pad.buttons[0] = { pressed: false, value: 0 };
    const s = ck();
    const chop = s.results[0];
    note(`pad chop: ${chop && chop.grade} ${chop && chop.score.toFixed(2)} from ${presses} presses, device ${D.ui('state').device}`);
    if (!chop || chop.kind !== 'chop') return fail('the chop step did not finish');
    if (chop.score < 0.9) return fail(`the pad chop scored ${chop.score} (counts ${JSON.stringify(chop.counts)})`);
    if (D.ui('state').device !== 'gamepad') return fail(`the last device was ${D.ui('state').device}, not the gamepad`);
    if (D.ui('state').promptDevice !== 'xbox') return fail(`the prompts draw ${D.ui('state').promptDevice}, not Xbox glyphs`);
    D.ui('cookingDemo', { close: true });
    if (ck().open) return fail('the demo did not close');
  } finally {
    if (realPads) navigator.getGamepads = realPads;
  }
  return { ok: true, log, runs };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
