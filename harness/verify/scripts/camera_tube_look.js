// P2-076 attempt 3: the tube camera while the player moves AND looks inside the den to kitchen pipe (input only).
// Page-side: the body of an async function. Each case loads the connector fresh, walks the rat to the case's spot with
// debug.input (move only), then holds forward plus a look (or walks a path while holding a look) for about a second.
// On every frame: the drawn rat's height share of the frame (`ratDrawn.frac`) under 0.40 and the rat on screen; while the
// feet are in the pipe (west of the cavity wall) also the lens more than 0.25 m from the nearest drawn body vertex and the
// nearest drawn tail vertex (`ratNear`). Out in the cavity (the squeeze cases walk on out of the pipe) the near distances
// are logged, not judged: there the normal follow camera rules apply (rubric 13: 0.3 m from the rat). The look must turn
// the view on the rail (at least 0.1 rad) and that offset must spring back (under 0.02 rad 1.2 s after the release). Shots of each case's
// worst frame (`tube_look_<case>`), Read by the verifier.
// Cases: the straight entry pipe (forward plus look +-0.25 and +-0.5), the bend (the same four), the squeeze under the
// slab (forward plus look +-0.5), the pipe middle (look 0.3 after a stop), and path steered walks to the slab holding
// look 0.6, -0.6 and 1.0 (the verifier's vlook3 and vlook5 repros), and stick back or sideways (with and without a look)
// at the bend and the pipe middle: the rat turns round and walks toward the lens.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const ID = 'conn_den_kitchen';
const player = () => D.state().player;
const pos = () => player().pos;
const now = () => S.clock().t;
const region = () => D.state().region;
const r3 = (v) => v.map((n) => +n.toFixed(3));
const camYaw = () => D.region('cameraYaw');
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
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, {});
const anchor = (name) => D.region('anchorPos', { name });
const MAX_FRAC = 0.4;
const MIN_NEAR = 0.25;
let lay;

const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    if (Math.hypot(dx, dz) <= tol) break;
    if (o.done && o.done()) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r3(p))} mode ${player().mode}`);
    move(dx, dz);
    await S.frames(1);
    if (o.w) await sample(o.w, o.tag);
  }
  if (!o.keep) {
    stop();
    await S.waitSim(o.settle ?? 0.15);
  }
};
const fresh = async () => {
  for (const a of ['move', 'look']) D.input(a, [0, 0]);
  await D.loadRegion(ID, { time: 'night', weather: 'rain' });
  await until('the connector', () => region() === ID && player() && player().grounded, 10);
  await S.waitSim(0.4);
  lay = D.region('connectorLayout');
};
const worst = () => ({ frac: 0, body: 9, tail: 9, off: 0, n: 0, bad: 0, shotAt: 0, rows: [] });
// One frame: the share of the frame, the near distances, and a shot of the worst frame so far (one per case).
const sample = async (w, tag) => {
  const d = D.region('ratDrawn');
  const near = D.region('ratNear');
  w.n++;
  if (!d || !d.visible) {
    w.off++;
    return;
  }
  const score = Math.max(d.frac / MAX_FRAC, MIN_NEAR / Math.max(1e-3, near.body), MIN_NEAR / Math.max(1e-3, near.tail));
  const inPipe = pos()[0] < lay.footing.x0 - 0.75 + 0.02;
  if (!inPipe) {
    w.outBody = Math.min(w.outBody ?? 9, near.body);
    w.outTail = Math.min(w.outTail ?? 9, near.tail);
    if (near.body <= 0.3 * 0.8) w.bad++;
  }
  if (d.frac >= MAX_FRAC || (inPipe && (near.body <= MIN_NEAR || near.tail <= MIN_NEAR))) {
    w.bad++;
    const c = D.region('cameraInfo');
    if (w.rows.length < 4) w.rows.push(`at ${r3(pos())} mode ${player().mode} facing ${player().yaw.toFixed(2)} cam ${r3(c.pos)} arm ${c.length.toFixed(3)} frac ${d.frac.toFixed(3)} body ${near.body.toFixed(3)} tail ${near.tail.toFixed(3)}`);
  }
  w.frac = Math.max(w.frac, d.frac);
  if (inPipe) {
    w.body = Math.min(w.body, near.body);
    w.tail = Math.min(w.tail, near.tail);
  }
  if (tag && score > w.shotAt + 0.02) {
    w.shotAt = score;
    await S.shot(`tube_look_${tag}`);
  }
};
const fmt = (tag, w) =>
  `${tag}: frames ${w.n}, worst frac ${w.frac.toFixed(3)}, in the pipe nearest body ${w.body.toFixed(3)} m, tail ${w.tail.toFixed(3)} m` +
  (w.outBody !== undefined ? ` (in the cavity body ${w.outBody.toFixed(3)} m, tail ${w.outTail.toFixed(3)} m)` : '') +
  `, bad frames ${w.bad}, off screen ${w.off}`;

// Setups (move input only).
const straight = async () => {
  await S.waitSim(2);
  D.input('move', [0, 1]);
  await S.waitSim(0.4);
};
const bend = async () => {
  await goto(0, 1.55, { keep: true, tol: 0.08 });
  await goto(0.06, 1.95, { tol: 0.06, settle: 0.4 });
};
const squeeze = async () => {
  const sW = anchor('a_slab_west');
  const sE = anchor('a_slab_east');
  await goto(0, 1.55, { keep: true, tol: 0.08 });
  await goto(0.06, 1.95, { keep: true, tol: 0.06 });
  await goto(0.2, 2.3, { keep: true, tol: 0.06 });
  await goto(sW[0] - 0.2, sW[2], { keep: true, tol: 0.05 });
  await goto(sE[0], sE[2], { tol: 0.05, timeout: 8, done: () => player().mode === 'squeeze' && pos()[0] > lay.slab.x0 + 0.06 });
  stop();
  await S.waitSim(0.4);
};
const middle = async () => {
  await goto(0, 1.0, { tol: 0.06, settle: 0.6 });
};
// Held forward plus look for 60 frames, then released: `after` frames more (the spring back; the squeeze cases walk on out
// of the pipe into the cavity, the hand over).
const fwdLook = (setup, look, after = 30, stick = [0, 1]) => async (w, tag) => {
  await setup();
  D.input('look', [look, 0]);
  D.input('move', stick);
  for (let i = 0; i < 60; i++) {
    await S.frames(1);
    await sample(w, tag);
    const t = D.region('cameraInfo').tube;
    if (t && t.rail) w.view = Math.max(w.view ?? 0, Math.abs(t.look));
  }
  D.input('look', [0, 0]);
  for (let i = 0; i < after; i++) {
    await S.frames(1);
    await sample(w, tag);
  }
  stop();
};
// A path steered walk (the bot's camera relative steering) from the start to the slab while holding a look.
const pathLook = (look) => async (w, tag) => {
  const sW = anchor('a_slab_west');
  D.input('look', [look, 0]);
  await goto(0, 1.55, { keep: true, tol: 0.08, w, tag });
  await goto(0.06, 1.95, { keep: true, tol: 0.06, w, tag });
  await goto(0.2, 2.3, { keep: true, tol: 0.06, w, tag });
  await goto(sW[0] - 0.2, sW[2], { tol: 0.06, w, tag, timeout: 12 });
  D.input('look', [0, 0]);
};

try {
  const cases = [
    ['straight_p025', fwdLook(straight, 0.25)],
    ['straight_m025', fwdLook(straight, -0.25)],
    ['straight_p05', fwdLook(straight, 0.5)],
    ['straight_m05', fwdLook(straight, -0.5)],
    ['bend_p025', fwdLook(bend, 0.25)],
    ['bend_m025', fwdLook(bend, -0.25)],
    ['bend_p05', fwdLook(bend, 0.5)],
    ['bend_m05', fwdLook(bend, -0.5)],
    ['squeeze_p05', fwdLook(squeeze, 0.5, 80)],
    ['squeeze_m05', fwdLook(squeeze, -0.5, 80)],
    ['middle_p03', fwdLook(middle, 0.3)],
    // The rat turns round in the pipe and walks back toward the lens, or strafes into the wall (vlook3 D and E).
    ['back_bend', fwdLook(bend, 0, 30, [0, -1])],
    ['back_bend_p05', fwdLook(bend, 0.5, 30, [0, -1])],
    ['back_middle_m05', fwdLook(middle, -0.5, 30, [0, -1])],
    ['strafe_bend_r', fwdLook(bend, 0, 30, [1, 0])],
    ['strafe_middle_l05', fwdLook(middle, 0.5, 30, [-1, 0])],
    ['path_p06', pathLook(0.6)],
    ['path_m06', pathLook(-0.6)],
    ['path_p10', pathLook(1.0)],
  ];
  const fails = [];
  for (const [tag, run] of cases) {
    S.progress(tag); // P5-110: load proof budget
    await fresh();
    const w = worst();
    await run(w, tag);
    // The look offset springs back: after the release and a short settle the camera looks along the rail again.
    for (const a of ['move', 'look']) D.input(a, [0, 0]);
    await S.waitSim(1.2);
    const c = D.region('cameraInfo');
    note(`${fmt(tag, w)} | end ${r3(pos())} mode ${player().mode} cam yaw ${c.yaw.toFixed(3)} | view offset held ${(w.view ?? 0).toFixed(3)}, after ${c.tube.look.toFixed(3)}`);
    // The look turns the view a little in the pipe (straight and bend cases) and that springs back after the release.
    if (/^(straight|bend|middle)/.test(tag) && (w.view ?? 0) < 0.1) fails.push(`${tag}: the look turned the view only ${(w.view ?? 0).toFixed(3)} rad on the rail`);
    if (Math.abs(c.tube.look) > 0.02) fails.push(`${tag}: the view offset did not spring back (${c.tube.look.toFixed(3)} rad 1.2 s after the release)`);
    if (w.rows.length) note(`  ${tag} first bad frames: ${w.rows.join(' | ')}`);
    if (w.bad > 0) fails.push(`${tag}: ${w.bad} frames over the limits (frac ${w.frac.toFixed(3)}, body ${w.body.toFixed(3)} m, tail ${w.tail.toFixed(3)} m)`);
    if (w.off > 0) fails.push(`${tag}: the rat was off screen on ${w.off} frames`);
  }
  if (fails.length) return { ok: false, reason: fails.join('; '), log };
  return { ok: true, log };
} catch (e) {
  for (const a of ['move', 'look']) D.input(a, [0, 0]);
  return { ok: false, reason: String((e && e.message) || e), log };
}
