// Stealth lab, review shots (P2-012). Page-side: the body of an async function. SHOT SCRIPT: it places the camera with
// debug.setCamera (the follow camera sits at rat height and shows the cook only as legs), so it is not a proof of play
// (stealth_lab_sight and stealth_lab_lure are the input only proofs, without these two shots).
//   stealth_lab_unaware       the cook on patrol, unaware, fully in frame (camera 3 m from him at 0.8 m)
//   stealth_lab_lure_heading  the cook walking toward a squeak (the rat squeaked in its dark corner), fully in frame
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(`${(performance.now() / 1000).toFixed(1)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
// The event log keeps only the last 600 entries, so index slices go stale: mark a moment with `mark()` and read with `since(t)`.
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);

const camYaw = () => D.region('cameraYaw');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await sleep(150);
    D.input('look', [0, 0]);
    await sleep(100);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 200; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await sleep(30);
  }
  D.input('look', [0, 0]);
  await sleep(150);
};
const stop = () => D.input('move', [0, 0]);
const until = async (what, fn, timeoutMs = 20000, every = 25) => {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(every);
  }
  const g = guard();
  throw new Error(`timeout waiting for ${what} (rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)}` : 'none'})`);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = performance.now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (performance.now() - t0 > (o.timeout ?? 25000)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    move(x - p[0], z - p[2]);
    await sleep(20);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await sleep(o.settle ?? 100);
};
const shot = async (name) => {
  if (typeof window.__shot !== 'function') return;
  D.timeScale(0.25);
  await sleep(150);
  await window.__shot(name);
  D.timeScale(SCALE);
};
// Turn the camera toward the cook (the follow camera then shows him in the frame).
const lookAtCook = async () => {
  stop();
  const g = guard();
  const p = pos();
  await turnTo(Math.atan2(g.pos[0] - p[0], g.pos[2] - p[2]));
};


const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const press = async (action, ms = 80) => {
  D.input(action, false);
  await sleep(40);
  D.input(action, true);
  await sleep(ms);
  D.input(action, false);
  await sleep(40);
};
const anchor = (name) => D.region('anchorPos', { name });

try {
  D.timeScale(1);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 8000);
  if (!guard()) return fail('the lab has no guard named cook');
  // The cook starts at his north post, unaware.
  await until('the cook patrolling, calm', () => guard().state === 'patrol' && guard().meter < 0.02, 8000);
  const g0 = guard();
  D.setCamera({ pos: [g0.pos[0] - 3.0, 0.8, g0.pos[2] + 0.2], target: [g0.pos[0], 0.85, g0.pos[2]] });
  await sleep(500);
  const g1 = guard();
  note(`unaware shot: cook ${g1.state} at ${JSON.stringify(g1.pos)}, meter ${g1.meter}`);
  await window.__shot('stealth_lab_unaware');

  // The rat squeaks in the start corner (the dark strip): the cook walks toward the squeak.
  const spot = pos();
  await until('the cook at his south post', () => guard().state === 'patrol' && guard().pos[2] < -0.9 && guard().meter < 0.02, 40000);
  await press('squeak');
  await until('the cook investigating', () => guard().state === 'investigate', 5000);
  await until('the cook walking mid way', () => guard().legs === 'walk' && dist2(guard().pos, spot) < 4.2 && dist2(guard().pos, spot) > 2.6, 8000, 20);
  const g2 = guard();
  D.setCamera({ pos: [spot[0] + 0.35, 0.95, spot[2] + 0.35], target: [g2.pos[0], 0.9, g2.pos[2]] });
  await sleep(120);
  note(`heading shot: cook ${g2.state}/${g2.legs} at ${JSON.stringify(g2.pos)}, ${dist2(g2.pos, spot).toFixed(2)} m from the squeak`);
  await window.__shot('stealth_lab_lure_heading');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.timeScale(1);
}
