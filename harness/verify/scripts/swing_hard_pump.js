// P7-364: the swing camera at a hard pump on M18's roof spring hook. Page side: the body of an async function. Staging as
// m18_hook_guide (the worker's west lamp go moment, then the rat placed on the throw spot facing the hook); input only from
// there: the gadget at the hook, then the stick pumping hard along the swing for `PUMP` sim s (the arc grows to its cap,
// about 50 deg), then pumping on with the stick steering the plane left, then right (MOVE.thread.steer).
//   Every frame: the rat's drawn body box (`ratDrawn`, legs, ears and nose) plus its tail tip on screen, the lens to body
// distance (`ratNear`), the camera spot and the swing angle. Checks: the whole rat (body box and tail tip) in frame on every
// frame of every phase, the body never nearer the lens than `NEAR_MIN` m and never taller or wider than `BIG` of the frame.
//   summary: per phase the frame count, the out of frame and too big frames, the worst box, the arc reached; `bad` lists the
// first bad frames. Shots: swing_pump_fwd and swing_pump_back (the two peaks of a full arc), swing_pump_steer_l and
// swing_pump_steer_r (a peak while steering), and swing_pump_bad_<n> for the first bad frames (none when it passes).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const M = () => D.mission('state');
const r2 = (p) => (p ? p.map((n) => +n.toFixed(2)) : p);
const worker = () => (D.region('aiState', { id: 'roof_worker' }) || [])[0] || null;
const ctx = () => `rat ${JSON.stringify(r2(player()?.pos))} ${player()?.mode} | ${M().objective?.id}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const fail = (reason, summary = {}) => ({ ok: false, reason, log, summary });
const SPOT = [32.15, 4.9, -2.5];
const PUMP = 7;
const STEER = 3.5;
const NEAR_MIN = 0.22;
const BIG = 0.45;
const summary = { phases: {}, bad: [] };

// One frame's framing of the whole rat.
const frame = () => {
  const dr = D.region('ratDrawn');
  const near = D.region('ratNear');
  const ci = D.region('cameraInfo');
  const sw = D.region('swing')?.swing ?? null;
  const W = dr.w;
  const H = dr.h;
  const [tx, ty] = dr.tail;
  const x0 = Math.min(dr.x0, tx);
  const y0 = Math.min(dr.y0, ty);
  const x1 = Math.max(dr.x1, tx);
  const y1 = Math.max(dr.y1, ty);
  const inFrame = dr.visible && x0 >= 0 && y0 >= 0 && x1 <= W && y1 <= H;
  const hf = (dr.y1 - dr.y0) / H;
  const wf = (dr.x1 - dr.x0) / W;
  const big = hf > BIG || wf > BIG || near.body < NEAR_MIN;
  return { inFrame, big, box: [x0, y0, x1, y1].map((n) => Math.round(n)), hf: +hf.toFixed(3), wf: +wf.toFixed(3), near: near.body, cam: r2(ci?.pos), arm: +(+ci?.length || 0).toFixed(2), want: +(+ci?.desired || 0).toFixed(2), feet: r2(player()?.pos), d: sw?.d ?? null, yaw: sw?.yaw ?? null, theta: sw?.theta ?? null, omega: sw?.omega ?? null, arc: sw?.arc ?? null };
};

// The stick along the swing's plane (with its motion: a hard pump) plus `steer` across it (-1 left, +1 right of the plane).
const stickFor = (steer) => {
  const sw = D.region('swing')?.swing ?? null;
  if (!sw) return [0, 0];
  const k = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
  const cy = D.region('cameraYaw');
  const wx = Math.sin(sw.yaw) * k + Math.cos(sw.yaw) * steer;
  const wz = Math.cos(sw.yaw) * k - Math.sin(sw.yaw) * steer;
  const n = Math.max(1, Math.hypot(wx, wz));
  return [(wx * -Math.cos(cy) + wz * Math.sin(cy)) / n, (wx * Math.sin(cy) + wz * Math.cos(cy)) / n];
};

const runPhase = async (name, secs, steer, peakShots) => {
  const ph = { frames: 0, out: 0, big: 0, maxArc: 0, minNear: 99, maxH: 0, maxW: 0, thetaMin: 0, thetaMax: 0 };
  summary.phases[name] = ph;
  const t0 = S.clock().t;
  let lastOmega = null;
  const shot = { fwd: false, back: false };
  while (S.clock().t - t0 < secs) {
    if (player().mode !== 'swing') return `fell off the line in ${name} (mode ${player().mode})`;
    D.input('move', stickFor(steer));
    await S.frames(1);
    const f = frame();
    ph.frames++;
    if (!f.inFrame) ph.out++;
    if (f.big) ph.big++;
    ph.maxArc = Math.max(ph.maxArc, f.arc ?? 0);
    ph.minNear = Math.min(ph.minNear, f.near);
    ph.maxH = Math.max(ph.maxH, f.hf);
    ph.maxW = Math.max(ph.maxW, f.wf);
    ph.thetaMin = Math.min(ph.thetaMin, f.theta ?? 0);
    ph.thetaMax = Math.max(ph.thetaMax, f.theta ?? 0);
    if ((!f.inFrame || f.big) && summary.bad.length < 12) {
      summary.bad.push({ phase: name, t: +(S.clock().t - t0).toFixed(2), ...f });
      if (summary.bad.length <= 3) await window.__shot(`swing_pump_bad_${summary.bad.length}`);
    }
    // A peak: the swing turns (omega changes sign) with the arc near its cap.
    if (lastOmega !== null && f.omega !== null && Math.sign(f.omega) !== Math.sign(lastOmega) && (f.arc ?? 0) > 40) {
      const fwd = (f.theta ?? 0) > 0;
      for (const [key, nm] of peakShots) {
        if ((key === 'fwd' && fwd && !shot.fwd) || (key === 'back' && !fwd && !shot.back)) {
          shot[key] = true;
          note(`${name} peak ${key}: ${JSON.stringify(f)}`);
          await window.__shot(nm);
        }
      }
    }
    lastOmega = f.omega;
  }
  note(`${name}: ${JSON.stringify(ph)}`);
  return null;
};

try {
  await until('the parts step', () => M().objective?.id === 'm18_parts', 10);
  // The real go moment (as m18_hook_guide): the worker at his west lamp with his head up at it.
  await until('the worker looking up at his west lamp', () => {
    const w = worker();
    return !!w && w.work?.kind === 'lamp' && Math.abs(w.pos[0] - 28) < 0.4 && w.work.t >= 1.5 && w.work.t < 3.5 && (w.state === 'idle' || w.state === 'patrol');
  }, 120);
  D.region('cameraPlace', { feet: SPOT, yaw: 0, pitch: -0.05 });
  await S.waitSim(1.0);
  if (player().focus !== 'hook:hook_roof_spring') return fail(`no Hook prompt at the spot (focus ${player().focus})`, summary);
  D.input('gadget', true);
  await until('on the line', () => player().mode === 'swing', 3);
  D.input('gadget', false);
  await S.waitSim(0.4);
  let err = await runPhase('pump', PUMP, 0, [['fwd', 'swing_pump_fwd'], ['back', 'swing_pump_back']]);
  if (err) return fail(err, summary);
  err = await runPhase('steer_left', STEER, -1, [['fwd', 'swing_pump_steer_l']]);
  if (err) return fail(err, summary);
  err = await runPhase('steer_right', STEER, 1, [['back', 'swing_pump_steer_r']]);
  if (err) return fail(err, summary);
  D.input('move', [0, 0]);
  const ph = Object.entries(summary.phases);
  const arc = summary.phases.pump.maxArc;
  if (arc < 40) return fail(`the pump never got hard (arc ${arc} deg)`, summary);
  const bad = ph.filter(([, p]) => p.out > 0 || p.big > 0);
  if (bad.length) return fail(`rat out of frame or too big: ${bad.map(([n, p]) => `${n} out ${p.out} big ${p.big} of ${p.frames}`).join(', ')}; first ${JSON.stringify(summary.bad[0])}`, summary);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e?.message ?? e), summary);
} finally {
  D.input('move', [0, 0]);
}
