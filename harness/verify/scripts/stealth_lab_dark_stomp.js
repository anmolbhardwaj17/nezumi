// Stealth lab, stomp in the dark (P2-012). Page-side: the body of an async function. SHOT SCRIPT: it stages the alert with the
// debug command region('aiAlert') (the cook spots the rat as if it had been seen), so it is a look at the stomp warning on a
// black night floor, not a proof of play (stealth_lab_alert and stealth_lab_escape are the input only proofs).
// The rat stands still in the dark strip at the west wall (light under 0.25). Shot stealth_lab_stomp_dark at the wind-up.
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
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 8000);
  if (D.state().mission !== 'LAB') return fail(`mission is ${D.state().mission}, not LAB`);
  const e0 = mark();
  await goto(-2.5, 0.0, { sneak: true, tol: 0.08, timeout: 20000 });
  await until('the cook calm and patrolling', () => guard().state === 'patrol' && guard().meter < 0.02, 30000);
  note(`rat at ${pos().map((n) => +n.toFixed(2))}, light ${player().light.toFixed(2)}; cook ${guard().state} at ${JSON.stringify(guard().pos)}`);
  if (player().light >= 0.25) return fail(`the wall strip is not dark (light ${player().light})`);
  // Wait until the cook is within 4.6 m, then stage the alert (he runs the rest).
  await until('the cook near', () => dist2(guard().pos, pos()) < 4.6, 40000);
  D.region('aiAlert', { id: 'cook' });
  D.timeScale(0.25);
  let shotDone = false;
  let failed = null;
  const t0 = performance.now();
  while (performance.now() - t0 < 60000 && !failed) {
    const g = guard();
    if (g.attack === 'windup' && !shotDone) {
      shotDone = true;
      note(`wind-up in the dark: cook ${JSON.stringify(g.pos)}, spot ${JSON.stringify(g.stompSpot)}, rat ${pos().map((n) => +n.toFixed(2))}, light ${player().light.toFixed(2)}`);
      // Hold the sim 0.4 s into the wind-up (foot raised) for the shot, so a slow frame cannot step past it (P2-070).
      if (g.attackT <= 0.4) {
        D.region('simHold', { at: D.region('simHold').t + (0.4 - g.attackT) });
        const th = performance.now();
        while (!D.region('simHold').paused && performance.now() - th < 8000) await sleep(15);
        await window.__shot('stealth_lab_stomp_dark');
        D.region('simHold', { cancel: true, release: true });
      } else note(`wind-up shot missed (polled at ${g.attackT})`);
    }
    failed = since(e0).find((e) => e.type === 'fail');
    await sleep(25);
  }
  D.timeScale(SCALE);
  // The wind-up is asserted from the recorded ai:attack events, not the sampled frame (P2-070).
  const windups = since(e0).filter((e) => e.type === 'ai:attack' && e.data.id === 'cook' && e.data.phase === 'windup');
  if (windups.length === 0) return fail(`no stomp wind-up event in the dark (cook ${guard().state}, attack ${guard().attack}, polled ${shotDone})`);
  note(`wind-up events ${windups.length}, polled ${shotDone}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.region('simHold', { cancel: true, release: true });
  D.timeScale(1);
}
