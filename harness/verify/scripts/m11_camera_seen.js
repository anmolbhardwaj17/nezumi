// M11 "Golden Dragon" (P3-030), the corridor camera. Page-side: the body of an async function. The scenario starts M11 at
// its last checkpoint (cp_drop: the capsule is in the bagman's cigarette box, the rat in the desk's lee in the staff room).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// region('aiState') and region('cctv'). No respawn, no teleports, no AI edits.
//   With the bagman's head down the rat goes to the staff room door, then walks back and forth across the corridor in front
//   of it (the stretch the camera sweeps) until the camera goes alert: it raises camera_spotted, calls a staff member
//   (ai:camera call, by <staff id>), the called staff goes to look (ai:state to investigate, reason called), and the run counts
//   a detection (the camera's alert is a raw `detected`). The events are quoted in the summary. Shot m11_cam_seen.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const guard = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const cam = () => {
  const c = D.region('cctv', { id: 'm11_cctv' });
  return Array.isArray(c) ? c[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const ctx = () => {
  const c = cam();
  const b = guard('bagman');
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} light ${player().light}, camera ${c ? `${c.state} meter ${c.meter.toFixed(2)} pan ${c.panDeg.toFixed(0)} sees ${c.sees} blind ${c.blind}` : 'none'}, bagman ${b ? `${b.state} eyesDown ${b.counting?.eyesDown}` : 'none'}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const goto = async (x, z, tol = 0.08, simSec = 20, sneak = false) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    D.input('sneak', sneak);
    if (d <= tol) return true;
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
const evSince = (t0, type) => D.events().filter((e) => e.t > t0 && e.type === type);

try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M11' || m0.checkpoint !== 'cp_drop') return fail(`not M11 at cp_drop: ${m0.id} ${m0.checkpoint}`);
  await until('the camera on the corridor wall', () => !!cam(), 5);
  const c0 = cam();
  if (c0.state === 'off') return fail('the camera starts off');
  const det0 = m0.detections;
  note(`at cp_drop: ${ctx()}, detections ${det0}`);
  // To the door with his head down (as the bot does), sneaking on the carpet tiles.
  await until('the bagman counting, head down', headDown, 40);
  await goto(17.3, 8.36, 0.1, 15, true);
  await goto(16.02, 9.15, 0.08, 15, true);
  const t0 = S.clock().t;
  // Back and forth across the corridor in front of the staff room door (a walk), until the camera goes alert.
  const legs = [[15.3, 9.75], [15.95, 9.7]];
  let k = 0;
  let alert = false;
  for (let lap = 0; lap < 24 && !alert; lap++) {
    const [x, z] = legs[k % 2];
    k++;
    const tl = S.clock().t;
    await until(`a walk to (${x}, ${z})`, () => {
      const c = cam();
      if (c && c.state === 'alert') {
        alert = true;
        return true;
      }
      const p = pos();
      if (Math.hypot(x - p[0], z - p[2]) <= 0.08 || S.clock().t - tl > 4) return true;
      move(x - p[0], z - p[2]);
      return false;
    }, 6);
    D.input('move', [0, 0]);
  }
  if (!alert) return fail(`the camera never went alert: ${ctx()}`);
  D.input('move', [0, 0]);
  await S.waitSim(0.2);
  await S.shot('m11_cam_seen');
  // The call: the camera names the staff member it sent; he goes to look.
  await until('the camera calls a staff member', () => evSince(t0, 'ai:camera').some((e) => e.data.phase === 'call'), 4);
  const camEvents = evSince(t0, 'ai:camera').map((e) => ({ t: +e.t.toFixed(2), phase: e.data.phase, ...(e.data.by ? { by: e.data.by } : {}), ...(e.data.to ? { to: e.data.to } : {}) }));
  const call = camEvents.find((e) => e.phase === 'call');
  if (!call || !call.by || !String(call.by).startsWith('staff')) return fail(`the camera called no staff member: ${JSON.stringify(camEvents)}`);
  await until(`${call.by} goes to look`, () => evSince(t0, 'ai:state').some((e) => e.data.id === call.by && e.data.to === 'investigate'), 4);
  const staffEvents = evSince(t0, 'ai:state').filter((e) => e.data.id === call.by).map((e) => ({ t: +e.t.toFixed(2), id: e.data.id, from: e.data.from, to: e.data.to, reason: e.data.reason }));
  const spotted = D.events().filter((e) => e.t > t0 && (e.type === 'camera_spotted' || e.type === 'detected')).map((e) => ({ t: +e.t.toFixed(2), type: e.type, by: e.data?.by ?? null, source: e.data?.source ?? null }));
  if (!spotted.some((e) => e.type === 'camera_spotted')) return fail(`no camera_spotted: ${JSON.stringify(spotted)}`);
  await S.waitSim(0.3);
  const det1 = M().detections;
  if (!(det1 > det0)) return fail(`the camera's alert did not count as a detection: ${det0} -> ${det1}`);
  note(`camera alert: ${JSON.stringify(camEvents)}; staff: ${JSON.stringify(staffEvents)}; mission: ${JSON.stringify(spotted)}; detections ${det0} -> ${det1}`);
  return { ok: true, log, summary: { camera: camEvents, staff: staffEvents, mission: spotted, detections: [det0, det1] } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.timeScale(1);
}
