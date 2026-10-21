// M18 "Denki's Toy" (P3-034): the maintenance worker's headlamp on the roof walkway. Page-side: the body of an async
// function. Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state,
// events and the worker's read only snapshot. No staging.
//   The run at cp_roof (the foot of the walkway ladder, the worker up on the walkway between his lamps at x 28 and 32.5).
//   Haru waits until the worker has left his west lamp walking east, climbs the ladder's rail (input only), walks out onto the
//   walkway's middle line and stands still at x 30.0 facing east, in the worker's way. The worker checks his east lamp, then
//   walks back west with his headlamp on the grating ahead of him: the rat must come into the beam (the lamp's cone: within
//   its half angle and range of the lamp, quoted) and be seen: the worker goes suspicious or alert (`ai:state`), the mission's
//   `detected`, or a catch. summary.quote: the worker's state changes, the rat's light while lit by the beam, the beam's
//   angle off the rat and the distance. Shots m18_worker_beam (the rat in the beam), m18_worker_seen.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const M = () => D.mission('state');
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const worker = () => (D.region('aiState', { id: 'roof_worker' }) || [])[0] || null;
const ctx = () => {
  const w = worker();
  return `rat ${JSON.stringify(r2(pos()))} ${player().mode} | ${M().objective?.id} | worker ${w ? `${w.state} ${r2(w.pos)} work ${w.work?.kind ?? '-'}` : 'none'}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const fail = (reason, summary = {}) => ({ ok: false, reason, log, summary });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));

/** Stick toward a world direction (dx, dz), relative to the camera's move yaw. */
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (flat(p, pt) <= tol) break;
    if (S.clock().t - t0 > (o.timeout ?? 20)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)}`);
    D.input('sneak', !!o.sneak);
    stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? 1);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  D.input('sneak', false);
  await S.waitSim(o.settle ?? 0.2);
};
/** The beam: the rat's angle off the worker's lamp axis (rad) and its distance from the lamp (m), or null when it is off. */
const inBeam = (w) => {
  const f = w?.flashlight;
  if (!f || !f.on) return null;
  const p = pos();
  const v = [p[0] - f.pos[0], p[1] + 0.05 - f.pos[1], p[2] - f.pos[2]];
  const d = Math.hypot(...v);
  const cos = (v[0] * f.dir[0] + v[1] * f.dir[1] + v[2] * f.dir[2]) / (d * Math.hypot(...f.dir) || 1);
  return { angle: +Math.acos(Math.max(-1, Math.min(1, cos))).toFixed(3), dist: +d.toFixed(2) };
};

const summary = { quote: [], metrics: {} };
try {
  if (M().id !== 'M18') return fail(`not M18: ${M().id}`);
  await until('the rat at the ladder foot', () => player() && player().grounded && D.state().region === 'shotengai', 20);
  const lad = D.region('anchorPos', { name: 'e_ladder' });
  // At the rail's east side, facing it; up once the worker has left his west lamp walking east (his back to the ladder).
  await goto([lad[0] + 0.15, 0, lad[2]], { tol: 0.04 });
  await until('the worker walking east from his west lamp', () => {
    const w = worker();
    return !!w && !w.work && w.pos[0] > 28.3 && Math.sin(w.bodyYaw) > 0.6;
  }, 120);
  note(`climbing: ${ctx()}`);
  for (let i = 0; i < 1500 && !(player().mode === 'ground' && pos()[1] > 4.85); i++) {
    stick(-1, 0);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  if (pos()[1] < 4.85) return fail(`did not climb onto the landing: ${ctx()}`);
  await goto([29.07, 0, -3.2]);
  await goto([29.07, 0, -2.6]);
  // Out along the middle line to x 30.0 (a sneak: steps carry on the steel), then still, facing east into his way.
  await goto([30.0, 0, -2.6], { sneak: true, tol: 0.08, timeout: 30 });
  note(`waiting in his way: ${ctx()}`);
  const t0 = mark();
  const s0 = S.clock().t;
  let beamAt = null;
  let seenBy = null;
  for (;;) {
    if (S.clock().t - s0 > 90) return fail(`the worker never saw the rat standing in his way: ${ctx()}`, summary);
    const w = worker();
    const b = inBeam(w);
    if (b && b.angle < 0.3 && b.dist < 7 && !beamAt) {
      beamAt = { t: +S.clock().t.toFixed(2), ...b, light: player().light, worker: r2(w.pos), state: w.state };
      summary.quote.push(`in the beam at ${beamAt.t}: angle ${b.angle} rad, ${b.dist} m from the lamp, rat light ${player().light}, worker ${w.state} at ${r2(w.pos)}`);
      await S.shot('m18_worker_beam');
    }
    const st = since(t0, 'ai:state').filter((e) => e.data?.id === 'roof_worker' && ['suspicious', 'investigate', 'alert'].includes(e.data?.to));
    const det = since(t0, 'detected');
    if (st.length || det.length || M().status === 'retrying') {
      seenBy = { states: st.map((e) => `${e.t.toFixed(2)} ${e.data.from}>${e.data.to} (${e.data.reason})`), detected: det.map((e) => e.t.toFixed(2)) };
      break;
    }
    await S.frames(1);
  }
  const w = worker();
  await S.shot('m18_worker_seen');
  summary.quote.push(`seen: ${JSON.stringify(seenBy)}; worker now ${w?.state} at ${w ? r2(w.pos) : '-'} meter ${w?.meter}`);
  summary.metrics = { beam: beamAt, seenBy };
  if (!beamAt) return fail(`the worker noticed the rat before his beam was on it: ${JSON.stringify(seenBy)}`, summary);
  // Seen, not heard or bumped into: a state change for sight, or the mission's detected.
  if (!seenBy.states.some((s) => s.endsWith('(seen)')) && seenBy.detected.length === 0) return fail(`the worker noticed the rat but not by sight: ${JSON.stringify(seenBy)}`, summary);
  note(`seen: ${JSON.stringify(seenBy)}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), summary);
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
