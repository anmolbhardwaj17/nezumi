// Screenshots of each verb from readable angles (P1-004). Uses respawn and camera aim, so it is NOT the autopilot proof
// (that is test_course.js). Page-side script: the body of an async function.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const player = () => D.state().player;
// Sim exact holds (P2-057): the jump height depends on how long jump is held, so a wall clock press is a different jump
// on a loaded page. `region('simHold')` pauses the loop on an exact step (a timing aid like move_feel's, not a move);
// inputs set while paused are read by the next step.
const simHold = () => D.region('simHold');
const holdAt = async (t) => {
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  const t0 = performance.now();
  while (performance.now() - t0 < 8000) {
    const h = simHold();
    if (h.paused && h.t >= t - 1e-6) return h.t;
    await sleep(4);
  }
  throw new Error(`timeout waiting for sim ${t.toFixed(3)}`);
};
const simRelease = () => D.region('simHold', { cancel: true, release: true });
/** Holds `action` for exactly `sec` of sim (from the next step), after `lead` s of sim with the current inputs. */
const simPress = async (action, sec, lead = 0) => {
  try {
    const t = await holdAt(simHold().t + lead);
    D.input(action, true);
    await holdAt(t + sec);
  } finally {
    D.input(action, false);
    simRelease();
  }
};
const until = async (what, fn, ms = 6000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) { if (fn()) return; await sleep(25); }
  throw new Error(`timeout waiting for ${what} (mode ${player().mode})`);
};
const shot = async (name) => { D.timeScale(0.25); await sleep(150); await window.__shot(name); D.timeScale(1); };
const aim = (yaw, pitch) => D.region('cameraAim', { yaw, pitch });
try {
  await until('ready', () => player() && player().grounded);

  // Climb, seen from the side.
  D.respawn('a_climb'); await sleep(300);
  D.input('move', [0, 1]);
  await until('climb', () => player().mode === 'climb');
  await until('half way up', () => player().pos[1] > 0.25);
  aim(Math.PI / 2, 0.12); await sleep(400);
  await shot('verb_climb_side');
  aim(0, 0.12); await sleep(300);
  D.input('move', [0, 0]);

  // Hang on the ledge, from the side.
  D.respawn('a_ledge'); await sleep(300);
  aim(0, 0.12); await sleep(200);
  D.input('move', [0, 1]); await sleep(600);
  await simPress('jump', 0.06);
  await until('hang', () => player().mode === 'hang', 2000);
  aim(Math.PI / 2, 0.1); await sleep(300);
  await shot('verb_hang_side');
  D.input('move', [0, 0]);

  // Carry the capsule: from the side and from the front.
  D.respawn('a_carry'); await sleep(300);
  aim(0, 0.12); await sleep(200);
  await until('capsule in reach', () => player().focus === 'capsule');
  D.input('interact', true); await sleep(60); D.input('interact', false);
  await until('carrying', () => player().carrying === 'capsule');
  aim(Math.PI / 2, 0.1); await sleep(400);
  D.input('move', [1, 0]); // with the camera on the rat's side, right is +z: walk on with the capsule
  await sleep(500);
  await shot('verb_carry_side');
  D.input('move', [0, 0]); await sleep(300);
  aim(Math.PI * 0.8, 0.12); await sleep(600);
  await shot('verb_carry_front');
  D.input('interact', true); await sleep(60); D.input('interact', false); // drop it: a full mouth cannot gnaw
  await until('dropped', () => player().carrying === null);

  // Gnaw from the front.
  D.respawn('a_gnaw'); await sleep(300);
  aim(Math.PI * 0.85, 0.1); await sleep(300);
  D.input('gnaw', true);
  await until('gnaw', () => player().mode === 'gnaw');
  await sleep(500);
  await shot('verb_gnaw_front');
  D.input('gnaw', false);

  // Squeeze, from behind (default camera) and carrying nothing.
  D.respawn('a_squeeze'); await sleep(300);
  aim(0, 0.12); await sleep(200);
  D.input('move', [0, 1]);
  await until('squeeze', () => player().mode === 'squeeze');
  await sleep(700);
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
