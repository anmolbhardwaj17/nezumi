// Noise windows (P3-008). Page-side: the body of an async function. Region stealth_lab_noise: a train runs over the room (one
// scheduled masking zone, `train_overhead`: every 45 +- 5 s, 2 s warning, 6 s at 0.2). The cook stands still at his post facing the
// east wall; the lane runs north along x 0.1, 1.5 m west of him at its middle.
//   A  region('masking') lists the zone, its factor now (1, quiet) and its next window
//   B  inside a window (the region clock moved there with region('masking', {seek})): a sprint up the lane is unheard (meter stays 0,
//      no ai:state); the noise ring draws the masked radius in its own tint (shot noise_window_masked)
//   C  outside the window: the same sprint is heard (meter over 0.1 and a heard reaction); the plain cyan ring (shot noise_window_unmasked)
//   D  the warning comes 2 s ahead of the window; the light band runs; the shake drops the two cans by the pillar (noise:window falls)
// The rat is driven only through debug.input; the script moves the region clock (a debug of the noise windows, not the AI) and reads
// state. Lockstep (P2-122): every wait is sim time with a timeout.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const now = () => S.clock().t;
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
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const stop = () => D.input('move', [0, 0]);
const ui = () => D.ui('state');
const why = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)}` : 'none'}, paused ${ui().paused}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 50)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await S.waitSim(o.settle ?? 0.2);
};
const anchor = (name) => D.region('anchorPos', { name });
const masking = (args) => D.region('masking', args ?? {});
const zone = (m) => (m.zones || []).find((z) => z.id === 'train_overhead');
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const ring = () => ui().hud.noiseRingWorld;
const rumble = () => {
  const a = D.audio('state').ambience;
  const s = (a.active || []).find((x) => x.id === 'sfx_amb_train_rumble');
  return s ? s.level ?? s.gain ?? null : 0;
};
const band = () => (D.region('lightMotion').sweeps || []).find((s) => s.id === 'train_band');

/**
 * One sprint up the lane from lane_s to lane_n, the rat starting still and the cook calm. Returns the highest meter while it
 * runs and for 1.5 s after (a heard step raises it at once), the reactions, the closest approach and the ring it drew. `shotName`:
 * a shot as the rat passes the cook.
 */
const sprintPass = async (label, shotName) => {
  const s = anchor('lane_s');
  const n = anchor('lane_n');
  await goto(s[0], s[2], { sneak: true, tol: 0.06, settle: 0.4 });
  // Look north east: the rat runs up the left of the frame and the cook stands ahead on the right.
  await turnTo(1.1);
  await until(`${label}: the cook calm`, () => guard().meter < 0.005 && (guard().state === 'patrol' || guard().state === 'idle'), 40);
  const e0 = mark();
  let maxMeter = 0;
  let closest = Infinity;
  let rings = [];
  let shotTaken = false;
  const t0 = now();
  for (;;) {
    const p = pos();
    const g = guard();
    maxMeter = Math.max(maxMeter, g.meter);
    closest = Math.min(closest, dist2(p, g.pos));
    const r = ring();
    if (r && r.visible) rings.push(r);
    if (!shotTaken && shotName && p[2] > g.pos[2] - 0.05) {
      shotTaken = true;
      await S.shot(shotName);
    }
    if (n[2] - p[2] <= 0.08) break;
    if (now() - t0 > 6) throw new Error(`${label}: the sprint up the lane timed out (${why()})`);
    D.input('sprint', true);
    move(n[0] - p[0], n[2] - p[2]);
    await S.frames(1);
  }
  D.input('sprint', false);
  stop();
  const t1 = now();
  while (now() - t1 < 1.5) {
    maxMeter = Math.max(maxMeter, guard().meter);
    await S.frames(1);
  }
  const steps = since(e0).filter((e) => e.type === 'noise:emit' && e.data.source === 'player');
  const lastRing = rings.at(-1) ?? null;
  const masked = rings.filter((r) => r.tint === 'masked').length;
  const res = { maxMeter: +maxMeter.toFixed(3), closest: +closest.toFixed(2), reactions: aiEvents(e0), steps: steps.length, stepRadius: steps.length ? +Math.max(...steps.map((e) => e.data.radius)).toFixed(2) : 0, ringFrames: rings.length, maskedFrames: masked, ring: lastRing, sec: +(t1 - t0).toFixed(2) };
  note(`${label}: ${JSON.stringify(res)}`);
  return res;
};

try {
  D.timeScale(2);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_noise') return fail(`region is ${D.state().region}, not stealth_lab_noise`);
  if (!guard()) return fail('the noise lab has no guard named cook');

  // ---- A. The probe.
  const m0 = masking();
  const z0 = zone(m0);
  note(`masking: ${JSON.stringify(m0)}`);
  if (!z0) return fail('region(masking) does not list train_overhead');
  if (!z0.scheduled || z0.factor !== 0.2 || !z0.next) return fail(`train_overhead is not a scheduled 0.2 zone with a next window: ${JSON.stringify(z0)}`);
  if (z0.phase === 'window' && z0.factorNow !== 0.2) return fail('factorNow is not 0.2 in a window');
  if (z0.phase !== 'window' && z0.factorNow !== 1) return fail(`factorNow is ${z0.factorNow} outside a window`);
  if (Math.abs(z0.next.start - z0.next.warning - 2) > 1e-3 || Math.abs(z0.next.end - z0.next.start - 6) > 1e-3) return fail(`the next window is not a 2 s warning and a 6 s window: ${JSON.stringify(z0.next)}`);

  // Walk (sneak) to the lane's south end round the table.
  await goto(-1.2, 0.55, { sneak: true, tol: 0.12 });

  // ---- D (part 1). The warning: seek it, the zone is in warning, does not mask yet, the band starts and the rumble builds.
  const eW = mark();
  const mw = masking({ seek: 'warning', offset: 0.05 });
  const zw = zone(mw);
  note(`seek warning: ${JSON.stringify(zw)}`);
  if (zw.phase !== 'warning' || zw.factorNow !== 1) return fail(`at the warning the zone is ${zw.phase} with factor ${zw.factorNow}`);
  await S.waitSim(1.2);
  const zw2 = zone(masking());
  const bw = band();
  const rw = rumble();
  note(`1.2 s into the warning: phase ${zw2.phase}, band ${JSON.stringify(bw && { active: bw.active, level: bw.level, u: bw.u })}, rumble ${rw}`);
  if (zw2.phase !== 'warning') return fail(`1.2 s into the 2 s warning the zone is ${zw2.phase}`);
  if (!bw || !bw.active) return fail('the light band is not running in the warning');
  // The band on the north wall in the window (held clock shot, the camera turned to the wall).
  await until('the window to open for the band shot', () => zone(masking()).phase === 'window', 3);
  await turnTo(0);
  await S.waitSim(0.6);
  note(`band in the window: ${JSON.stringify(band() && { active: band().active, level: band().level, u: band().u })}`);
  await S.shot('noise_window_band');
  await until('the window to open', () => zone(masking()).phase === 'window', 3);
  const winEv = since(eW).filter((e) => e.type === 'noise:window').map((e) => e.data);
  note(`noise:window events: ${JSON.stringify(winEv)}`);
  const toWarn = winEv.find((e) => e.to === 'warning');
  const toWin = winEv.find((e) => e.to === 'window');
  if (!toWarn || !toWin) return fail('no warning and window noise:window events');
  if (Math.abs(toWin.start - toWarn.start) > 1e-3 || Math.abs(toWin.clock - toWarn.clock - 2) > 0.1) return fail(`the warning did not come 2 s ahead: ${JSON.stringify(winEv)}`);
  const falls = toWin.falls || [];
  if (!falls.includes('shake_can_a') || !falls.includes('shake_can_b')) return fail(`the shake did not drop both cans by the pillar: ${JSON.stringify(falls)}`);
  await S.waitSim(1.5);
  const cans = masking().shakeable;
  note(`cans after the shake: ${JSON.stringify(cans)}, rumble in the window ${rumble()}`);
  if (!cans.every((c) => c.pos[1] < 0.1)) return fail(`a shaken can is still up on the crate: ${JSON.stringify(cans)}`);
  const knocks = since(eW).filter((e) => e.type === 'noise:emit' && e.data.kind === 'knock' && String(e.data.source).startsWith('shake_can'));
  note(`can knocks in the window: ${knocks.length} (radius ${knocks.map((e) => e.data.radius.toFixed(2)).join(', ')}), cook ${guard().state} meter ${guard().meter}`);

  // ---- B. Inside a window: the sprint is unheard. Seek the next window (0.4 s in) once the rat waits at the lane.
  const s = anchor('lane_s');
  await goto(s[0], s[2], { sneak: true, tol: 0.06, settle: 0.4 });
  await until('the cook calm before the masked sprint', () => guard().meter < 0.005, 40);
  masking({ seek: 'window', offset: 0.4 });
  const zin = zone(masking());
  if (zin.phase !== 'window' || zin.factorNow !== 0.2) return fail(`seek window gave ${JSON.stringify(zin)}`);
  const inWin = await sprintPass('in the window', 'noise_window_masked');
  const zAfter = zone(masking());
  if (zAfter.phase !== 'window') return fail(`the masked sprint ran past the window's end (${JSON.stringify(zAfter)})`);
  if (inWin.closest > 1.6 || inWin.closest < 1.35) return fail(`the masked sprint passed ${inWin.closest} m from the cook (want about 1.5)`);
  if (inWin.maxMeter > 0.02 || inWin.reactions.length) return fail(`the masked sprint was heard: meter ${inWin.maxMeter}, ${inWin.reactions}`);
  if (!inWin.maskedFrames) return fail('the noise ring never drew in the masked tint during the masked sprint');

  // ---- C. Outside the window: the same sprint is heard.
  masking({ seek: 'quiet', offset: 1.0 });
  const zq = zone(masking());
  if (zq.phase !== 'quiet' || zq.factorNow !== 1) return fail(`seek quiet gave ${JSON.stringify(zq)}`);
  // Long enough before the next warning for the walk back and the sprint.
  if (zq.next.warning - masking().clock < 20) return fail(`the next warning is too close: ${JSON.stringify(zq)}`);
  const outWin = await sprintPass('outside the window', 'noise_window_unmasked');
  if (zone(masking()).phase !== 'quiet') return fail('the unmasked sprint ran into the next warning');
  if (outWin.closest > 1.6 || outWin.closest < 1.35) return fail(`the unmasked sprint passed ${outWin.closest} m from the cook (want about 1.5)`);
  if (outWin.maxMeter < 0.1 || !outWin.reactions.some((r) => r.includes(':heard'))) return fail(`the unmasked sprint was not heard: meter ${outWin.maxMeter}, ${outWin.reactions}`);
  if (outWin.maskedFrames) return fail('the noise ring drew the masked tint outside the window');
  note(`meters: in the window ${inWin.maxMeter}, outside ${outWin.maxMeter}`);
  return { ok: true, log, inWindow: inWin, outside: outWin, falls, warning: toWarn, window: toWin };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
}
