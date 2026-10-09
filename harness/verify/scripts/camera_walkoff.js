// P2-092: the follow camera on a ledge walk off. Page-side: the body of an async function.
// On move_course the rat walks (and sprints) off the 1.0 m drop tower pillar and walks off the 0.9 m counter, at the
// game's own follow camera. Every fixed step is read with the read only moveMetrics probe: the camera must hold behind and
// above (orbit elevation under 1.07 rad, view never steeper than -1.15 rad: the old rig looked straight down, -1.5, for
// 0.3 s), the rat's box must stay on screen (0.1 to 0.9 of the height, never projected behind the camera) and the camera
// never ends inside geometry. Frames: walkoff_<case>_<n>.png every 60 ms of sim from the first step off the edge.
// Moves only through debug.input; respawn and cameraPlace are setup; simHold pauses on exact steps.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(s);
const hold = () => D.region('simHold');
const holdAt = async (t) => {
  const h = hold();
  if (h.paused && t <= h.t + 1e-6) return;
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  const t0 = performance.now();
  while (performance.now() - t0 < 20000) {
    const x = hold();
    if (x.paused && x.t >= t - 1e-6) return;
    await sleep(4);
  }
  throw new Error(`timeout waiting for sim ${t.toFixed(3)}`);
};
const release = () => D.region('simHold', { cancel: true, release: true });
const clear = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const LIMIT = { elev: 1.07, pitch: -1.15, top: 0.1, bottom: 0.9 };
const f3 = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n));

async function walkOff(c) {
  release();
  clear();
  D.timeScale(1);
  if (!D.respawn(c.anchor)) throw new Error(`no anchor ${c.anchor}`);
  await holdAt(hold().t + 0.05);
  // Again on a held step, so the start is exact (see move_feel run()).
  D.respawn(c.anchor);
  await holdAt(hold().t + 0.5);
  D.timeScale(0.5);
  const t0 = hold().t;
  D.region('moveMetrics', { start: true });
  D.input('sprint', !!c.sprint);
  D.input('move', [0, 1]);
  // Step until the rat leaves the edge, then shoot frames from there.
  let tOff = null;
  for (let k = 1; k < 120 && tOff === null; k++) {
    await holdAt(t0 + k / 60);
    const p = D.state().player;
    if (p && !p.grounded) tOff = hold().t;
  }
  if (tOff === null) throw new Error(`${c.name}: the rat never left the edge`);
  for (let i = 0; i < c.frames; i++) {
    await holdAt(tOff + i * 0.06);
    const cam = D.region('cameraInfo');
    if (cam && cam.clear === false) note(`${c.name}: camera not clear at frame ${i}`);
    if (window.__shot) {
      await sleep(60);
      await window.__shot(`walkoff_${c.name}_${i + 1}`);
    }
  }
  const r = D.region('moveMetrics', { stop: true });
  clear();
  release();
  let worstElev = -9;
  let worstPitch = 9;
  const off = [];
  for (const s of r.samples) {
    const dx = s.cam[0] - s.pivot[0];
    const dy = s.cam[1] - s.pivot[1];
    const dz = s.cam[2] - s.pivot[2];
    worstElev = Math.max(worstElev, Math.atan2(dy, Math.hypot(dx, dz)));
    worstPitch = Math.min(worstPitch, s.camPitch);
    if (s.screenY === null || s.screenY < LIMIT.top || s.screenY > LIMIT.bottom) off.push(`${f3(s.t - t0)}:${f3(s.screenY)}`);
  }
  const landed = r.samples.some((s, i) => i > 0 && !r.samples[i - 1].grounded && s.grounded && s.feet[1] < c.below);
  return { name: c.name, worstElev, worstPitch, off, landed, steps: r.samples.length };
}

const cases = [
  { name: 'pillar_walk', anchor: 's_drop_100', sprint: false, frames: 12, below: 0.05 },
  { name: 'pillar_sprint', anchor: 's_drop_100', sprint: true, frames: 8, below: 0.05 },
  { name: 'counter_walk', anchor: 's_counter_edge', sprint: false, frames: 12, below: 0.05 },
];
const results = [];
try {
  for (const c of cases) {
    const r = await walkOff(c);
    results.push(r);
    note(`${r.name}: elevation max ${f3(r.worstElev)} rad, view pitch min ${f3(r.worstPitch)} rad, rat off screen ${r.off.length} of ${r.steps} steps${r.off.length ? ' (' + r.off.slice(0, 6).join(' ') + ')' : ''}, landed ${r.landed}`);
  }
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  clear();
  release();
  D.timeScale(1);
}
const bad = [];
for (const r of results) {
  if (!r.landed) bad.push(`${r.name}: the rat did not land on the floor`);
  if (r.worstElev > LIMIT.elev) bad.push(`${r.name}: camera elevation ${f3(r.worstElev)} rad (top down)`);
  if (r.worstPitch < LIMIT.pitch) bad.push(`${r.name}: view pitch ${f3(r.worstPitch)} rad (looks straight down)`);
  if (r.off.length > 0) bad.push(`${r.name}: rat off screen or behind the camera on ${r.off.length} steps`);
}
const notClear = log.filter((l) => l.includes('not clear'));
if (notClear.length) bad.push(...notClear);
return bad.length ? { ok: false, reason: bad.join('; '), log } : { ok: true, log };
