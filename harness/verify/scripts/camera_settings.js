// Camera settings (P2-078, P2-093). Page-side: the body of an async function.
// Look sensitivity and invert: yaw and pitch change per unit of raw look input the rig applied (cameraInfo.lookIn), so the
// check does not depend on frame rate or how long the input was held. The look input is held for a fixed number of render
// frames in lockstep (the same sim every run), released, and the change per unit is compared with the setting.
// P7-237: with the page query `camdist=far` (scenario camera_far) the Camera distance setting is Far first: it must be
// stored (localStorage) and the settled walk arm in the open must reach about 0.85 m; the look checks then run with Far.
const D = window.__nezumi.debug;
const FAR = /[?&]camdist=far/.test(location.search);
const S = window.__sim;
const r = (cmd, a) => D.region(cmd, a);
const cases = [
  { id: 'k1', sensitivity: 1, invertX: false, invertY: false, yaw: -1, pitch: 1 },
  { id: 'k2', sensitivity: 2, invertX: false, invertY: false, yaw: -2, pitch: 2 },
  { id: 'k3', sensitivity: 1, invertX: true, invertY: true, yaw: 1, pitch: -1 },
];
const out = {};
const notes = [];
try {
  await S.until('the rat on the ground', () => D.state().player?.grounded === true, 10);
  if (FAR) {
    const set = r('cameraSettings', { distance: 'far' });
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem('nezumi.settings') || 'null');
    } catch {
      stored = null;
    }
    if (set.distance !== 'far' || !stored || !stored.camera || stored.camera.distance !== 'far') return { ok: false, reason: `Camera distance Far not stored: reply ${set.distance}, saved ${JSON.stringify(stored && stored.camera)}` };
    // The open middle of the room, the camera behind the rat toward the open side: the arm eases out to the Far arm.
    r('cameraPlace', { feet: [-1.5, 0, 0], yaw: 0, pitch: 0.2 });
    await S.waitSim(2);
    const ci = r('cameraInfo');
    notes.push(`far: distance ${ci.distance}, arm ${ci.length.toFixed(3)} m, clear ${ci.clear}`);
    if (ci.distance !== 'far' || !(ci.length > 0.82 && ci.length < 0.88)) return { ok: false, reason: `Camera distance Far did not apply: ${notes[0]}` };
  }
  for (const c of cases) {
    r('cameraSettings', { sensitivity: c.sensitivity, invertX: c.invertX, invertY: c.invertY });
    const i0 = r('cameraAim', { yaw: 0, pitch: 0.3 });
    const s = { y: i0.yaw, p: i0.pitch, lx: i0.lookIn.x, ly: i0.lookIn.y };
    D.input('look', [0.5, 0.5]);
    // About 0.1 of raw look: well inside the pitch limits at sensitivity 2 (0.3 + 2 x 0.1 < 0.84).
    await S.until('the look input to apply', () => r('cameraInfo').lookIn.x - s.lx > 0.08, 4);
    D.input('look', [0, 0]);
    // One more frame so the release is polled before reading (the rig has applied every look it got).
    await S.frames(2);
    const i = r('cameraInfo');
    const lx = i.lookIn.x - s.lx;
    const ly = i.lookIn.y - s.ly;
    if (!(lx > 0.08 && ly > 0.08)) return { ok: false, reason: `${c.id}: look input not applied: ${JSON.stringify({ lx, ly })}` };
    if (!(i.pitch < 0.84 && i.pitch > -0.04)) return { ok: false, reason: `${c.id}: pitch reached a limit: ${i.pitch}` };
    out[c.id] = { yaw: (i.yaw - s.y) / lx, pitch: (i.pitch - s.p) / ly, lx, ly };
  }
  const near = (a, b) => Math.abs(a - b) < 0.02;
  const bad = cases.filter((c) => !(near(out[c.id].yaw, c.yaw) && near(out[c.id].pitch, c.pitch)));
  if (bad.length) return { ok: false, reason: `camera change per unit of look input is off: ${JSON.stringify(out)}` };
  return { ok: true, log: [...notes, JSON.stringify(out)] };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e) };
} finally {
  D.input('look', [0, 0]);
  r('cameraSettings', { sensitivity: 1, invertX: false, invertY: false });
}
