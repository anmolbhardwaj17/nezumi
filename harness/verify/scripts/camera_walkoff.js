// P2-092: the follow camera on a ledge walk off. Page-side: the body of an async function.
// On move_course the rat walks (and sprints) off the 1.0 m drop tower pillar and walks off the 0.9 m counter, at the
// game's own follow camera. Every fixed step is read with the read only moveMetrics probe: the camera must hold behind and
// above (orbit elevation under 1.07 rad, view never steeper than -1.15 rad: the old rig looked straight down, -1.5, for
// 0.3 s), the rat's box must stay on screen (0.1 to 0.9 of the height, never projected behind the camera) and the camera
// never ends inside geometry. Frames: walkoff_<case>_<n>.png every 60 ms of sim from the first step off the edge.
// P2-132: also walks off the 3 m tower, keeps walking 2.6 s past the edge, and from the touch down on allows no view pitch
// change over 3 degrees and no camera height change over 0.03 m in any 50 ms (the drop framing's release is a crane, not a pop).
// Moves only through debug.input; respawn and cameraPlace are setup; simHold pauses on exact steps.
// Timing (P2-093): every wait is a sim hold polled per render frame (window.__sim); a held step renders exactly that step
// (the loop's exact pause), so the live camera read by cameraInfo is the camera of that step on every run.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const note = (s) => log.push(s);
const hold = S.hold;
const holdAt = S.holdAt;
const release = S.release;
const clear = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const LIMIT = { elev: 1.07, pitch: -1.15, top: 0.1, bottom: 0.9 };
// P2-132: after the touch down, per 50 ms: view pitch change (deg) and camera height change (m); recording length after the edge (s).
const CALM = { pitch: 3, height: 0.03, after: 2.6 };
const f3 = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n));

async function walkOff(c) {
  S.progress(c.anchor); // P5-110: load proof budget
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
      await S.frames(1);
      await window.__shot(`${window.__walkoffPrefix || 'walkoff'}_${c.name}_${i + 1}`);
    }
  }
  // P2-132: keep walking until well after the drop framing has let go (the release is checked step by step below).
  await holdAt(tOff + CALM.after);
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
  const iLand = r.samples.findIndex((s, i) => i > 0 && !r.samples[i - 1].grounded && s.grounded && s.feet[1] < c.below);
  const landed = iLand > 0;
  // P2-132: from the touch down on (the drop framing lets go after it), no view pitch change over 3 degrees and no camera
  // height change over 0.03 m in any 50 ms (3 steps): the release cranes the camera down, it never pops.
  let calmPitch = 0;
  let calmH = 0;
  let calmAt = null;
  for (let i = Math.max(3, iLand + 3); landed && i < r.samples.length; i++) {
    const a = r.samples[i - 3];
    const b = r.samples[i];
    const dp = Math.abs(b.camPitch - a.camPitch) * (180 / Math.PI);
    const dh = Math.abs(b.cam[1] - a.cam[1]);
    if (dp > calmPitch || dh > calmH) calmAt = b.t - t0;
    calmPitch = Math.max(calmPitch, dp);
    calmH = Math.max(calmH, dh);
  }
  return { name: c.name, worstElev, worstPitch, off, landed, steps: r.samples.length, calmPitch, calmH, calmAt };
}

const cases = [
  { name: 'pillar_walk', anchor: 's_drop_100', sprint: false, frames: 12, below: 0.05 },
  { name: 'pillar_sprint', anchor: 's_drop_100', sprint: true, frames: 8, below: 0.05 },
  { name: 'counter_walk', anchor: 's_counter_edge', sprint: false, frames: 12, below: 0.05 },
  { name: 'tower_walk', anchor: 's_drop_300', sprint: false, frames: 12, below: 0.05 },
];
const results = [];
try {
  for (const c of cases) {
    const r = await walkOff(c);
    results.push(r);
    note(`${r.name}: elevation max ${f3(r.worstElev)} rad, view pitch min ${f3(r.worstPitch)} rad, rat off screen ${r.off.length} of ${r.steps} steps${r.off.length ? ' (' + r.off.slice(0, 6).join(' ') + ')' : ''}, landed ${r.landed}, after the touch down per 50 ms pitch max ${r.calmPitch.toFixed(2)} deg height max ${f3(r.calmH)} m`);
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
  if (r.calmPitch > CALM.pitch) bad.push(`${r.name}: view pitch moved ${r.calmPitch.toFixed(2)} deg in 50 ms after the touch down (pop, limit ${CALM.pitch})`);
  if (r.calmH > CALM.height) bad.push(`${r.name}: camera height moved ${f3(r.calmH)} m in 50 ms after the touch down (pop, limit ${CALM.height})`);
}
const notClear = log.filter((l) => l.includes('not clear'));
if (notClear.length) bad.push(...notClear);
return bad.length ? { ok: false, reason: bad.join('; '), log } : { ok: true, log };
