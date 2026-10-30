// P5-049: the storm drains' reach draw cull at the junk gate, walked with real input. The reach's drawables are hidden while
// the camera is in the entrance chamber (south of `REACH_CULL.showZ`, a metre on the chamber side of the junk wall) and an
// unlit haze card behind the junk stands in for the tunnel's dark; from the show line on the reach is drawn and the card is
// not. Page side: the body of an async function; the scenario runs in lockstep. Haru starts at entrance_grate; the script
// drives the game ONLY through debug.input and reads state and the `reachCull` probe every frame: round the ring ledge to
// gate_mouth, the squeeze under the junk wall, up the tunnel to the reach's south quay, then back through the gate and round
// the ledge to the landing.
// FAILS when the cull is not on at the landing (reach hidden, card shown), when the reach is not drawn on a frame whose camera
// is within 0.5 m of the junk wall's face or north of it (it must be drawn before the camera can see it through the gate), when
// the card is up on a frame with the rat past it, when the reach switches on with the camera already closer than 0.85 m to the
// junk face, or when the reach is not hidden again back on the landing.
// Shots: sd_cull_switch_hidden and sd_cull_switch_shown (the frame the reach switched on, pinned each way: the same picture),
// sd_cull_gate (rat at gate_mouth), sd_cull_squeeze (mid squeeze), sd_cull_quay (out of the tunnel on the reach's south quay),
// sd_cull_back (back on the landing, the reach hidden again).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const anchor = (name) => D.region('anchorPos', { name });
const cull = () => D.region('reachCull');
/** The junk wall's chamber face and back (layout.ts JUNK), and the haze card's plane just behind it. */
const JUNK_FACE = -2.12;
const CARD_Z = -2.81;
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | at ${r2(pos())} ${mode()}`, log, summary });

const camYaw = () => D.region('cameraYaw');
const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const move = (dx, dz, mag = 1) => D.input('move', stickFor(dx, dz, mag));
const stop = () => D.input('move', [0, 0]);

// ---- Every frame: what the cull shows against where the camera and the rat are.
const watch = { frames: 0, switchOn: null, switchOff: null, minCamZHidden: Infinity, bad: [] };
let last = null;
const sample = () => {
  const c = cull();
  if (!c) return;
  const p = pos();
  watch.frames++;
  if (!c.shown) watch.minCamZHidden = Math.min(watch.minCamZHidden, c.camZ);
  if (!c.shown && c.camZ < JUNK_FACE + 0.5 && watch.bad.length < 6) watch.bad.push(`reach hidden with the camera at z ${c.camZ}`);
  if (c.haze && p[2] < CARD_Z && watch.bad.length < 6) watch.bad.push(`haze card up with the rat past it at z ${p[2].toFixed(2)}`);
  if (last && !last.shown && c.shown && !watch.switchOn) watch.switchOn = { camZ: c.camZ, rat: r2(p), t: +now().toFixed(2) };
  if (last && last.shown && !c.shown && watch.switchOn && !watch.switchOff) watch.switchOff = { camZ: c.camZ, rat: r2(p), t: +now().toFixed(2) };
  last = c;
};

/** Steers once per render frame toward (x, z), sampling the cull each frame. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  for (;;) {
    sample();
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.minY !== undefined && p[1] < o.minY) throw new Error(`fell at ${JSON.stringify(r2(p))} mode ${mode()} (going to ${x}, ${z})`);
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
    move(dx, dz, o.mag ?? (d < 0.15 ? 0.6 : 1));
    // The frame the reach switches on: the same picture pinned hidden and pinned shown (a pop would show between them).
    if (watch.switchOn && !summary.switchShots) {
      summary.switchShots = true;
      stop();
      // The camera held where it is for the pair (the follow camera would move between the two frames), then given back.
      const ci = D.region('cameraInfo');
      D.setCamera({ pos: ci.pos, target: ci.pos.map((v, k) => v + ci.dir[k]) });
      D.region('reachCull', { pin: false });
      await S.frames(1);
      await S.shot('sd_cull_switch_hidden');
      D.region('reachCull', { pin: true });
      await S.frames(1);
      await S.shot('sd_cull_switch_shown');
      D.region('reachCull', { pin: null });
      D.region('cameraPlace', { yaw: ci.yaw, pitch: ci.pitch });
      await S.frames(2);
    }
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    for (let i = 0; i < 10; i++) {
      sample();
      await S.frames(1);
    }
  }
};
const path = async (pts, o = {}) => {
  for (const [i, [x, z]] of pts.entries()) await goto(x, z, { ...o, tol: i === pts.length - 1 ? (o.tol ?? 0.06) : (o.passTol ?? 0.12), keep: i < pts.length - 1 || o.keep });
};
const RING = [];
for (let a = 0.62; a <= 2.76; a += 0.16) RING.push([2.27 * Math.sin(a), 2.27 * Math.cos(a)]);
const squeezeThrough = async (dx, dz, done, shotName) => {
  for (let i = 0; i < 600 && mode() !== 'squeeze'; i++) {
    sample();
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  if (mode() !== 'squeeze') throw new Error(`never squeezed into the junk gate (${JSON.stringify(r2(pos()))} ${mode()})`);
  let shot = !shotName;
  for (let i = 0; i < 1200 && !(mode() === 'ground' && done(pos())); i++) {
    sample();
    move(dx, dz, 0.6);
    if (!shot && pos()[2] < -2.45) {
      shot = true;
      stop();
      await S.frames(2);
      await S.shot(shotName);
    }
    await S.frames(1);
  }
  stop();
  if (!done(pos())) throw new Error(`stuck in the junk gate (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`through the junk gate at ${JSON.stringify(r2(pos()))}`);
};

try {
  // Past the load's warm up frames: on the landing the reach is hidden and the card up.
  await S.frames(40);
  const c0 = cull();
  if (!c0) return fail('no reachCull probe (storm_drains not loaded?)');
  summary.start = c0;
  if (c0.shown || !c0.haze) return fail(`the cull is not on at the landing (${JSON.stringify(c0)})`);
  // Out: round the ring ledge to the gate, through it, up the tunnel.
  await goto(0.9, 1.55, { tol: 0.12, keep: true });
  await goto(1.12, 1.98, { tol: 0.1, keep: true });
  await path(RING, { passTol: 0.1, tol: 0.08, keep: true, minY: 0.1 });
  const m = anchor('gate_mouth');
  await goto(m[0], m[2], { tol: 0.04, minY: 0.1, mag: 0.6 });
  await S.shot('sd_cull_gate');
  const gb = anchor('junk_gate');
  await squeezeThrough(gb[0] - m[0], -1, (p) => p[2] < -2.86, 'sd_cull_squeeze');
  await path([[0.55, -3.3], [0.45, -4.3], [0.42, -5.25]], { passTol: 0.15 });
  await S.shot('sd_cull_quay');
  await goto(0.45, -4.3, { tol: 0.1 });
  // Back: through the gate the other way, round the ledge to the landing.
  await goto(m[0] - 0.12, -3.0, { tol: 0.06 });
  await squeezeThrough(m[0] - 0.6, 1, (p) => p[2] > -2.12);
  await path([...RING].reverse(), { passTol: 0.1, tol: 0.1, keep: true, minY: 0.1 });
  await goto(1.12, 1.98, { tol: 0.1, keep: true });
  await goto(0.2, 1.4, { tol: 0.1 });
  for (let i = 0; i < 20; i++) {
    sample();
    await S.frames(1);
  }
  const c1 = cull();
  summary.end = c1;
  await S.shot('sd_cull_back');
  Object.assign(summary, { frames: watch.frames, switchOn: watch.switchOn, switchOff: watch.switchOff, minCamZHidden: +watch.minCamZHidden.toFixed(3) });
  if (watch.bad.length) return fail(watch.bad.join('; '));
  if (!watch.switchOn) return fail('the reach never switched on');
  if (watch.switchOn.camZ < JUNK_FACE + 0.85) return fail(`the reach switched on with the camera ${(watch.switchOn.camZ - JUNK_FACE).toFixed(2)} m from the junk face`);
  if (!watch.switchOff) return fail('the reach never switched off on the way back');
  if (c1.shown || !c1.haze) return fail(`the reach is not hidden again on the landing (${JSON.stringify(c1)})`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  stop();
}
