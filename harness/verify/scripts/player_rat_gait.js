// The player rat's gait states in test_room (walk, run, sneak, gnaw), one shot each. Page side: the body of an async
// function, run after the region loads.
// Timing (P2-126): every wait is sim time or a game condition (window.__sim), the scenario runs in lockstep and shots hold
// the sim. Root cause of the old flake: the scenario was wall clock ({wait} and {waitFor} in ms) with the move stick held
// the whole time, so on a loaded page the sim kept running through the slow run screenshot and the sprinting rat reached
// the east wall (3.4 m from the start); pressed against the wall its speed is 0, `pickLocomotion` says 'idle' for any
// speed under 0.06 m/s, and the wait for 'sneak' could never come true. Each gait now starts from the start anchor, so the
// rat is always in open floor when its state is read and shot.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const state = () => D.state().player;
const at = () => state().pos.map((v) => +v.toFixed(2)).join(', ');
try {
  await S.until('the rat on the ground', () => state() && state().grounded, 10);
  await S.until('the rat idle', () => state().ratState === 'idle', 3);

  /** Respawn at the start, hold the inputs, wait for `want`, let 0.15 s of sim pass, shoot. */
  async function gait(name, want, inputs) {
    D.input('move', [0, 0]);
    D.input('sprint', false);
    D.input('sneak', false);
    D.respawn('start');
    await S.until(`the rat idle at the start before ${name}`, () => state().grounded && state().ratState === 'idle', 3);
    for (const [action, value] of inputs) D.input(action, value);
    await S.until(`ratState === '${want}'`, () => state().ratState === want, 3, { ctx: () => `ratState ${state().ratState}, rat at ${at()}` });
    await S.waitSim(0.15);
    if (state().ratState !== want) problems.push(`${name}: ratState ${state().ratState} 0.15 s after it read ${want}`);
    log.push(`${name}: ${state().ratState} at ${at()}`);
    await S.shot(name);
  }

  await gait('player_rat_walk', 'walk', [['move', [0, 1]]]);
  await gait('player_rat_run', 'run', [['move', [0, 1]], ['sprint', true]]);
  await gait('player_rat_sneak', 'sneak', [['sneak', true], ['move', [0, 1]]]);

  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.region('playerState', { state: 'gnaw' });
  await S.until("ratState === 'gnaw'", () => state().ratState === 'gnaw', 3);
  await S.waitSim(0.4);
  log.push(`gnaw: ${state().ratState} at ${at()}`);
  await S.shot('player_rat_gnaw');
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
}
