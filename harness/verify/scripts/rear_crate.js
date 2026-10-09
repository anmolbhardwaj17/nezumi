// Rear up over a 0.12 m crate (P2-056, GAME.md "Rat anatomy" rear up row). Page side: the body of an async function, run
// in move_course. The rat stands on `s_rear_crate` facing the crate; the follow camera is shot standing (rear_crate_stand)
// and after the `rear` action is held (rear_crate_up). FAILS unless: standing, the painted floor mark 0.5 to 0.8 m behind
// the crate is hidden by the crate (in frame but blocked) and reared it is seen (in frame, nothing in the way); the eyes
// reach 0.15 m within 0.35 s of the press; state().player.reared is true while held; no noise is made; any move input
// drops the rat out of it within 0.2 s. Input only through debug.input; the setup is a respawn.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const problems = [];
const hold = () => D.region('simHold');
const holdAt = async (t) => {
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  const t0 = performance.now();
  while (performance.now() - t0 < 15000) {
    const h = hold();
    if (h.paused && h.t >= t - 1e-6) return;
    await sleep(5);
  }
  throw new Error(`timeout waiting for sim ${t}`);
};
const release = () => D.region('simHold', { cancel: true, release: true });
// The mark's centre (layout.ts REAR_CRATE: x -1.9, mark z 3.02 to 3.32, on the floor).
const MARK = [-1.9, 0.004, 3.17];
try {
  for (let i = 0; i < 100 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
  D.respawn('s_rear_crate');
  await sleep(1500);
  const stand = D.region('cameraSees', { point: MARK });
  const camStand = D.region('cameraInfo');
  log.push(`standing: mark in view ${stand.inView} blocked ${stand.blocked} by ${stand.by}, camera y ${camStand.pos[1].toFixed(3)}, eyes ${D.region('ratPose').eyeY}`);
  if (stand.inView && !stand.blocked) problems.push('standing, the camera already sees the mark behind the crate');
  await window.__shot('rear_crate_stand');

  // Rear up: hold the action, sample the eye height on exact steps.
  const e0 = D.events().length;
  const t0 = hold().t;
  D.input('rear', true);
  let reachedAt = null;
  for (let k = 1; k <= 30; k++) {
    await holdAt(t0 + k * (1 / 60));
    const p = D.region('ratPose');
    if (reachedAt === null && p.eyeY >= 0.15) reachedAt = hold().t - t0;
  }
  log.push(`eyes at 0.15 m after ${reachedAt === null ? 'never' : reachedAt.toFixed(3)} s`);
  if (reachedAt === null || reachedAt > 0.35 + 1e-6) problems.push(`eyes reached 0.15 m after ${reachedAt} s (want 0.35 or less)`);
  release();
  await sleep(1200);
  const st = D.state().player;
  const up = D.region('cameraSees', { point: MARK });
  const camUp = D.region('cameraInfo');
  const pose = D.region('ratPose');
  log.push(`reared ${st.reared}: mark in view ${up.inView} blocked ${up.blocked} by ${up.by}, camera y ${camUp.pos[1].toFixed(3)}, eyes ${pose.eyeY}`);
  if (!st.reared) problems.push('state().player.reared is not true while rear is held');
  if (!up.inView || up.blocked) problems.push(`reared, the camera does not see the mark (in view ${up.inView}, blocked by ${up.by})`);
  await window.__shot('rear_crate_up');
  const noise = D.events().slice(e0).filter((e) => e.type === 'noise:emit' && e.data?.source === 'player');
  if (noise.length) problems.push(`rearing made ${noise.length} noise events`);

  // Any move input drops out within 0.2 s.
  const t1 = hold().t;
  D.input('move', [0, -1]);
  let droppedAt = null;
  for (let k = 1; k <= 15; k++) {
    await holdAt(t1 + k * (1 / 60));
    if (droppedAt === null && !D.state().player.reared) droppedAt = hold().t - t1;
  }
  release();
  D.input('move', [0, 0]);
  D.input('rear', false);
  log.push(`move input dropped it after ${droppedAt === null ? 'never' : droppedAt.toFixed(3)} s`);
  if (droppedAt === null || droppedAt > 0.2 + 1e-6) problems.push(`move input dropped it after ${droppedAt} s (want 0.2 or less)`);
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  release();
  D.input('move', [0, 0]);
  D.input('rear', false);
}
