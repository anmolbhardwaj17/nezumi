// P2-091: a bulky carry is physically unable to enter a squeeze gap. Page-side: the body of an async function.
// On test_course: respawn by the matchbox (setup), pick it up, push straight into the 9 cm door gap at a walk, then back
// off and push again at a sprint. The feet never pass the mouth (door face at z 7.0, mouth point 6.96) and the rat stays
// in ground mode. Then the matchbox is dropped and the same push crawls through (squeeze mode, out past z 7.25).
// Moves only through debug.input; the feet are read every fixed step with the read only moveMetrics probe.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(s);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const FACE = 7.0;

// Move input is relative to the move reference yaw (auto follow swings the camera), so it is read on every call.
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const FWD = [Math.sin(yaw), Math.cos(yaw)];
  const RIGHT = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * RIGHT[0] + wz * RIGHT[1], wx * FWD[0] + wz * FWD[1]]);
};
const stop = () => D.input('move', [0, 0]);
const press = async (action, ms = 80) => {
  D.input(action, true);
  await sleep(ms);
  D.input(action, false);
  await sleep(40);
};
const until = async (what, fn, timeoutMs = 8000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    if (fn()) return;
    await sleep(15);
  }
  throw new Error(`timeout waiting for ${what} (pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode})`);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.03;
  const t0 = performance.now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (performance.now() - t0 > 15000) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p)}`);
    D.input('sneak', d < 0.2);
    move(dx, dz);
    await sleep(15);
  }
  stop();
  D.input('sneak', false);
  await sleep(150);
};
const simT = () => D.region('simHold').t;
/** Waits `sec` of sim; `steer` (optional) runs on every poll (keeps a held direction in world space). */
const waitSim = async (sec, steer) => {
  const t = simT() + sec;
  await until(`sim +${sec}`, () => {
    if (steer) steer();
    return simT() >= t;
  }, 20000);
};
/** Pushes straight north (+z) into the gap for `sec` of sim; returns the farthest feet z and the modes seen. */
const pushIn = async (sec, sprint) => {
  D.region('moveMetrics', { start: true });
  D.input('sprint', !!sprint);
  move(0, 1);
  await waitSim(sec, () => move(0, 1));
  stop();
  D.input('sprint', false);
  const r = D.region('moveMetrics', { stop: true });
  const zs = r.samples.map((s) => s.feet[2]);
  const top = r.samples.reduce((m, s) => Math.max(m, s.speed), 0);
  return { maxZ: Math.max(...zs), modes: [...new Set(r.samples.map((s) => s.mode))], topSpeed: top, steps: r.samples.length };
};

try {
  D.timeScale(1);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground');
  if (D.state().region !== 'test_course') return fail('region is not test_course');
  if (!D.respawn('a_matchbox')) return fail('no anchor a_matchbox');
  await sleep(400);
  // Walk up to the matchbox from the south as the course run does (the prompt needs it in front of the face).
  await goto(0.3, 6.4, { tol: 0.03 });
  await goto(0.3, 6.53, { tol: 0.02 });
  await until('matchbox in reach', () => player().focus === 'matchbox', 3000);
  await press('interact');
  await until('carrying the matchbox', () => player().carrying === 'matchbox' && player().carryingBulky === true, 3000);

  const runs = [];
  for (const [name, sprint, from] of [['walk', false, 6.75], ['sprint', true, 6.45]]) {
    await goto(0, from, { tol: 0.02 });
    const e0 = D.events().length;
    const r = await pushIn(1.6, sprint);
    const refused = D.events().slice(e0).some((e) => e.type === 'player:blocked' && e.data.verb === 'squeeze' && e.data.reason === 'bulky');
    note(`${name}: max feet z ${r.maxZ.toFixed(4)} (face ${FACE}), top speed ${r.topSpeed.toFixed(2)} m/s, modes ${r.modes.join(',')}, prompt ${refused}`);
    runs.push({ name, ...r, refused });
    if (window.__shot) await window.__shot(`bulky_squeeze_${name}`);
    // Back straight out before the next push.
    move(0, -1);
    await waitSim(0.5, () => move(0, -1));
    stop();
  }
  for (const r of runs) {
    if (r.maxZ >= FACE - 0.02) return fail(`bulky carry got past the mouth at a ${r.name}: feet z ${r.maxZ.toFixed(4)}`);
    if (r.modes.includes('squeeze')) return fail(`bulky carry started a squeeze at a ${r.name}`);
    if (!r.refused) return fail(`no bulky refusal prompt at a ${r.name}`);
  }
  if (!(runs[1].topSpeed > runs[0].topSpeed + 0.4)) return fail(`the sprint push was not faster than the walk (${runs[1].topSpeed} vs ${runs[0].topSpeed})`);

  // Drop the matchbox away from the gap, then the same push squeezes through.
  await goto(0.3, 6.65, { tol: 0.04 });
  await press('interact');
  await until('matchbox dropped', () => player().carrying === null, 3000);
  await goto(0, 6.85, { tol: 0.02 });
  move(0, 1);
  await until('squeeze', () => player().mode === 'squeeze', 4000);
  await until('through the gap', () => player().mode === 'ground' && pos()[2] > 7.25, 8000);
  stop();
  note(`without the matchbox: squeezed through to z ${pos()[2].toFixed(3)}`);
  return { ok: true, log, runs };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  stop();
  D.input('sprint', false);
  D.input('sneak', false);
}
