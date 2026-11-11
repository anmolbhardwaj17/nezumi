// M01 pups and the optional objective (P1-012). Page-side script (async function body). Uses debug placement only to set up
// views; the pups react to the real input actions (sprinting up to them).
//  1. close-ups of the sleeping pups, 2. sprint at pup1 until it stirs and wakes (wake meter fed by step noise),
//  3. a woken pup counts as a detection, 4. finishing the mission now gives optional NOT done and grade B.
// Timing (P2-124): the scenario runs in lockstep and every wait is a game condition in sim seconds (window.__sim); shots hold
// the sim. The old script waited wall clock ms (a slow shot under load let the stirred meter drain, 0.14 per s) and sprinted
// open loop along the camera's forward, which ran the rat past pup1 into the wall at z 1.97, where it stops making steps. Now
// the rat is steered at pup1 every frame and paces back and forth beside it until the pup reacts.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const pups = () => D.region('pups');
const player = () => D.state().player;
const pos = () => player().pos;
const ctx = () => `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} mode ${player().mode}, pups ${JSON.stringify(pups().map((p) => [p.id, p.state, p.meter]))}`;
const until = (what, fn, simSec = 10, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
// pup1 lies at (4.1, 0.25) (P2-066: the east room moved 1.8 m east); the rat paces between a point just short of it and a point back toward the start.
const PUP1 = [4.1, 0.25];
const NEAR = [3.88, 0.16];
const FAR = [3.4, 0.0];
/** Sprints between NEAR and FAR (steered each frame) until `cond` holds; fails after `simSec` of sim. */
const pace = async (what, cond, simSec) => {
  let goal = NEAR;
  D.input('sprint', true);
  try {
    await until(what, () => {
      if (cond()) return true;
      const p = pos();
      const dx = goal[0] - p[0];
      const dz = goal[1] - p[2];
      if (Math.hypot(dx, dz) < 0.08) goal = goal === NEAR ? FAR : NEAR;
      move(goal[0] - p[0], goal[1] - p[2]);
      return false;
    }, simSec);
  } finally {
    stop();
  }
};
try {
  await D.startMission('M01');
  await until('player', () => D.state().player && D.state().player.grounded, 8);
  const p0 = pups();
  if (!Array.isArray(p0) || p0.length !== 3) return fail(`expected 3 pups, got ${JSON.stringify(p0)}`);
  if (!p0.every((p) => p.state === 'asleep')) return fail('pups should start asleep');
  note('3 pups asleep');

  // Close-ups from a fixed camera (debug camera, like the den stills).
  D.setCamera({ pos: [3.9, 0.1, -0.35], target: [4.25, 0.03, -0.85] });
  await S.waitSim(0.2);
  await S.shot('m01_pups_asleep_close');
  D.setCamera({ pos: [4.0, 0.35, 0.2], target: [4.3, 0.0, 0.5] });
  await S.waitSim(0.2);
  await S.shot('m01_pups_asleep_top');

  // Walk up to pup1. The camera is the follow camera facing it.
  D.region('cameraPlace', { feet: [3.35, 0, 0.0], yaw: 1.08, pitch: 0.26 });
  await S.waitSim(0.5);
  await S.shot('m01_pups_approach');
  if (pups()[0].state !== 'asleep') return fail(`pup1 is ${pups()[0].state} before the rat moved`);
  D.timeScale(1);
  // Sprint (loud) at pup1: its step noise stirs and then wakes it. Stop for each shot so the rat does not run on.
  await pace('pup1 to stir', () => pups()[0].state !== 'asleep', 20);
  await S.waitSim(0.15);
  await S.shot('m01_pups_stirred');
  note(`pup1 ${pups()[0].state} meter ${pups()[0].meter}, rat ${Math.hypot(pos()[0] - PUP1[0], pos()[2] - PUP1[1]).toFixed(2)} m from it`);
  await pace('pup1 to wake', () => pups()[0].state === 'awake', 20);
  await S.waitSim(0.5);
  await S.shot('m01_pups_awake');
  note('pup1 woke');
  // Walk back out of the close-up's view (the debug camera stands between the start and pup1).
  await until('the rat back at the start', () => {
    const p = pos();
    if (Math.hypot(FAR[0] - p[0], FAR[1] - p[2]) < 0.1) return true;
    move(FAR[0] - p[0], FAR[1] - p[2]);
    return false;
  }, 10);
  stop();
  D.setCamera({ pos: [3.75, 0.1, -0.1], target: [4.1, 0.05, 0.25] });
  await S.waitSim(0.5);
  await S.shot('m01_pups_awake_close');
  const f = D.mission('state');
  const awake = pups().filter((p) => p.state === 'awake').length;
  if (f.detections < 1 || f.detections !== awake) return fail(`every woken pup counts as one detection: ${awake} awake, ${f.detections} detections`);
  note(`${awake} pup(s) woke, detections ${f.detections}`);
  if (!D.events().some((e) => e.type === 'detected')) return fail('no detected event for the woken pup');

  // Finish the mission now: the optional objective must NOT be done and the grade must drop to B.
  D.timeScale(4);
  for (const id of ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups']) D.mission('complete', { id });
  await until('the finale', () => D.mission('state').objective && D.mission('state').objective.id === 'm01_end', 5);
  // Skip the finale lines one by one; the results screen may pause the sim, so only the wall cap counts here.
  await until('the results', () => {
    if (D.mission('state').status === 'complete') return true;
    D.mission('skipDialogue');
    // P7-190: the end talk is the outro cutscene now: skipped the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
    return false;
  }, 30, { paused: true, wallMs: 30000 });
  const res = D.mission('state').results;
  if (!res) return fail('no results after the finale');
  note(`results: grade ${res.grade}, detections ${res.detections}, optional ${JSON.stringify(res.optional)}`);
  if (!res.optional || res.optional.done !== false) return fail('optional "do not wake any pups" must not be done after a pup woke');
  const want = res.detections <= 2 ? 'B' : 'C';
  if (res.grade !== want) return fail(`grade should be ${want} after ${res.detections} detection(s), got ${res.grade}`);
  await S.frames(10);
  await S.shot('m01_results_pup_woke');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  stop();
  D.timeScale(1);
}
