// P5-054 catch cam, a CCTV camera (M11 from cp_drop). Page-side: the body of an async function. The rat is driven ONLY
// through debug.input (as m11_camera_seen does): with the bagman's head down, sneaking to the staff room door, then into the
// corridor the camera sweeps. Staging for the flow check only (never the autopilot): the catch is staged there with
// debug.mission('fail', {reason: 'caught', by: 'm11_cctv'}). The flow is held at the end of its hold for the still (shot
// catch_cam_camera: the lens up on the wall and the rat), then runs on: both stay in frame on every aimed frame, the toast
// reads "The camera saw you".
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const pos = () => D.state().player.pos;
const wall = { paused: true, wallMs: 10000 };
const guard = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const goto = async (x, z, tol = 0.08, simSec = 15, sneak = false) => {
  await S.until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    D.input('sneak', sneak);
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    move(x - p[0], z - p[2]);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
const headDown = () => {
  const b = guard('bagman');
  const c = b?.counting;
  return !!b && !!c && c.eyesDown && !c.up && c.start - b.age > 2.4 && b.meter < 0.05;
};
try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M11' || m0.checkpoint !== 'cp_drop') return fail(`not M11 at cp_drop: ${m0.id} ${m0.checkpoint}`);
  await S.until('the bagman counting, head down', headDown, 40);
  await goto(17.3, 8.36, 0.1, 15, true);
  await goto(16.02, 9.15, 0.08, 15, true);
  await goto(15.6, 9.72, 0.08, 8, false);
  D.timeScale(1);
  await S.waitSim(0.3);
  const cctv = (D.region('cctv') || [])[0];
  note(`in the corridor at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, camera ${JSON.stringify(cctv && { id: cctv.id, state: cctv.state, sees: cctv.sees })}`);
  D.ui('retryHold', { phase: 'hold' });
  const w0 = performance.now();
  D.mission('fail', { reason: 'caught', by: 'm11_cctv' });
  await S.until('the catch cam held', () => ui().retry.phase === 'hold' && ui().retry.holdAt === 'hold', 4, wall);
  const cc = D.region('catchCam');
  note(`catch cam: ${JSON.stringify(cc)}`);
  if (!cc || cc.ok !== true || cc.active !== true || cc.kind !== 'camera') return fail(`no catch cam on the camera: ${JSON.stringify(cc)}`);
  await S.uiIdle('the catch cam to settle');
  await S.shot('catch_cam_camera');
  D.ui('retryHold', { phase: null });
  await S.until('the flow to end', () => ui().retry.phase === 'idle' && M().status === 'running', 10, wall);
  const end = D.region('catchCam');
  note(`after: ${JSON.stringify(end)}`);
  if (end.active !== false || end.lost !== 0 || !(end.aims >= 3)) return fail(`the catch cam did not hold its aim and let go: ${JSON.stringify(end)}`);
  if (!(end.worstNdc.rat <= 0.85 && end.worstNdc.captor <= 0.85)) return fail(`the lens or the rat left the frame: ${JSON.stringify(end.worstNdc)}`);
  const toast = await S.until('the toast', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= w0), 5, wall);
  note(`toast ${JSON.stringify(toast.data.text)}`);
  if (toast.data.text !== 'The camera saw you') return fail(`the toast reads ${JSON.stringify(toast.data.text)}`);
  return { ok: true, log, catchCam: end };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.ui('retryHold', { phase: null });
  D.timeScale(1);
}
