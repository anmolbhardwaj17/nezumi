// Screenshots of each verb from readable angles (P1-004). Uses respawn and camera aim, so it is NOT the autopilot proof
// (that is test_course.js). Page-side script: the body of an async function.
// Timing (P2-122): the scenario runs in lockstep and every wait is sim time or a game condition (window.__sim,
// harness/verify/scripts/lib/sim.js); shots hold the sim on one step, so a loaded page takes the same shots.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const player = () => D.state().player;
// Sim exact holds (P2-057): the jump height depends on how long jump is held, so a jump is held for an exact number of steps.
const simPress = S.simPress;
const until = (what, fn, simSec = 6) => S.until(what, fn, simSec, { ctx: () => `mode ${player().mode}` });
const wait = (sec) => S.waitSim(sec);
const shot = (name) => S.shot(name);
const aim = (yaw, pitch) => D.region('cameraAim', { yaw, pitch });
try {
  await until('ready', () => player() && player().grounded);

  // Climb, seen from the side.
  D.respawn('a_climb'); await wait(0.3);
  D.input('move', [0, 1]);
  await until('climb', () => player().mode === 'climb');
  await until('half way up', () => player().pos[1] > 0.25);
  aim(Math.PI / 2, 0.12); await wait(0.4);
  await shot('verb_climb_side');
  aim(0, 0.12); await wait(0.3);
  D.input('move', [0, 0]);

  // Hang on the ledge, from the side.
  D.respawn('a_ledge'); await wait(0.3);
  aim(0, 0.12); await wait(0.2);
  D.input('move', [0, 1]); await wait(0.6);
  await simPress('jump', 0.06);
  await until('hang', () => player().mode === 'hang', 2);
  aim(Math.PI / 2, 0.1); await wait(0.3);
  await shot('verb_hang_side');
  D.input('move', [0, 0]);

  // Carry the capsule: from the side and from the front.
  D.respawn('a_carry'); await wait(0.3);
  aim(0, 0.12); await wait(0.2);
  await until('capsule in reach', () => player().focus === 'capsule');
  await S.press('interact');
  await until('carrying', () => player().carrying === 'capsule');
  aim(Math.PI / 2, 0.1); await wait(0.4);
  D.input('move', [1, 0]); // with the camera on the rat's side, right is +z: walk on with the capsule
  await wait(0.5);
  await shot('verb_carry_side');
  D.input('move', [0, 0]); await wait(0.3);
  aim(Math.PI * 0.8, 0.12); await wait(0.6);
  await shot('verb_carry_front');
  await S.press('interact'); // drop it: a full mouth cannot gnaw
  await until('dropped', () => player().carrying === null);

  // Gnaw from the front.
  D.respawn('a_gnaw'); await wait(0.3);
  aim(Math.PI * 0.85, 0.1); await wait(0.3);
  D.input('gnaw', true);
  await until('gnaw', () => player().mode === 'gnaw');
  await wait(0.5);
  await shot('verb_gnaw_front');
  D.input('gnaw', false);

  // Squeeze, from behind (default camera) and carrying nothing.
  D.respawn('a_squeeze'); await wait(0.3);
  aim(0, 0.12); await wait(0.2);
  D.input('move', [0, 1]);
  await until('squeeze', () => player().mode === 'squeeze');
  await wait(0.7);
  await shot('verb_squeeze_mid');
  D.input('move', [0, 0]);
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  for (const a of ['sprint', 'sneak', 'gnaw', 'jump', 'interact', 'squeak']) D.input(a, false);
  D.input('move', [0, 0]);
  D.timeScale(1);
}
