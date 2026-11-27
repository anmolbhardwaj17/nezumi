// P7-437 M22: the crow's swoop reads on screen. Page-side: the body of an async function (lockstep). Rules (VERIFY.md
// autopilot): M22 starts at cp_nest; the rat is moved ONLY through window.__nezumi.debug.input (move, sneak, look); the
// script reads state, events and region('crows'). Staging: the crows are taken out for the walk and crow_b is spawned back
// on its home circle for each dive (op spawn, the region's spec).
// Every frame of each dive, from its first frame to the strike, the diving crow's body (its centre and points 0.25 m
// ahead and behind along its flight) and the rat's drawn body box are inside the frame, and the HUD's crow eye does not
// cover the crow's centre or the rat (FAILS on any frame off).
//   dive 1: the rat stands still on the tank lid (shots m22_swoop_start, m22_swoop_mid, m22_swoop_end)
//   dive 2: the camera turned 0.9 rad first, the rat walks across the lid through the dive (a moving rat; shot
//           m22_swoop_walk)
// Negative control: NEZUMI_QUERY=swoopold=1 flies the old swoop (region('crows', {op: 'oldSwoop'})) and must fail.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-8).join(' / ')}`, log });
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const crows = () => (D.region('crows').crows || []).filter((c) => !c.npc);
const why = () => `rat ${JSON.stringify(pos().map(r2))} ${player().mode}; ${crows().map((c) => `${c.id} ${c.mode} cd ${c.cooldown} u ${c.diveU}`).join(', ')}`;
const until = (what, fn, sec = 20) => S.until(what, fn, sec, { ctx: why });
const goto = async (x, z, tol = 0.04, sec = 12) => {
  const t0 = S.clock().t;
  try {
    for (;;) {
      const p = pos();
      if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
      if (S.clock().t - t0 > sec) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))}`);
      D.input('sneak', Math.hypot(x - p[0], z - p[2]) < 0.3);
      move(x - p[0], z - p[2]);
      await S.frames(1);
    }
  } finally {
    stop();
    D.input('sneak', false);
  }
  await S.waitSim(0.3);
};
/** Margin (CSS px) the crow's points keep inside the frame edges. */
const EDGE = 4;
/** One frame's check: the diving crow's points and the rat's box. Returns a problem string or null. */
const frameCheck = (c, prev) => {
  const v = prev ? [c.pos[0] - prev[0], c.pos[1] - prev[1], c.pos[2] - prev[2]] : [Math.sin(c.yaw), 0, Math.cos(c.yaw)];
  const vl = Math.hypot(v[0], v[1], v[2]) || 1;
  const ahead = [0.25, -0.25].map((k) => [c.pos[0] + (v[0] / vl) * k, c.pos[1] + (v[1] / vl) * k, c.pos[2] + (v[2] / vl) * k]);
  const sc = D.region('screenOf', { points: [c.pos, ...ahead] });
  const off = sc.pts.filter((p) => !p.front || p.x < EDGE || p.x > sc.w - EDGE || p.y < EDGE || p.y > sc.h - EDGE);
  const box = D.region('ratBox');
  const ratOk = box && box.visible && box.x0 >= 0 && box.y0 >= 0 && box.x1 <= box.w && box.y1 <= box.h;
  const problems = [];
  if (off.length) problems.push(`crow off ${JSON.stringify(sc.pts[0])}`);
  // The HUD's crow eye never sits on the bird itself (its 66 x 61 badge over the crow's centre).
  const eye = (D.ui('state').hud.eyes || []).find((e) => e.source === 'crow' && e.shown);
  const cp = sc.pts[0];
  if (eye && cp && Math.abs(eye.x - cp.x) < 33 && Math.abs(eye.y - cp.y) < 30) problems.push(`crow eye on the crow: eye ${eye.x},${eye.y} crow ${cp.x},${cp.y}`);
  if (eye && ratOk && eye.x + 33 > box.x0 && eye.x - 33 < box.x1 && eye.y + 30 > box.y0 && eye.y - 30 < box.y1) problems.push(`crow eye on the rat: eye ${eye.x},${eye.y} rat ${JSON.stringify([box.x0, box.y0, box.x1, box.y1].map(Math.round))}`);
  if (!ratOk) problems.push(`rat off ${JSON.stringify(box)}`);
  return { bad: problems.length ? problems.join(' ') : null, crow: sc.pts[0], rat: box, w: sc.w, h: sc.h };
};
/**
 * Waits for crow_b's dive, then samples every frame until the strike: `onFrame(u)` may steer the rat. Shots at the named
 * dive fractions. Returns { frames, bad, strike, worstCrowY, minRatH }.
 */
const watchDive = async (label, shots, onFrame) => {
  const tStart = S.clock().t;
  await until(`${label}: crow_b locks`, () => crows().some((c) => c.id === 'crow_b' && (c.mode === 'lock' || c.mode === 'dive')), 30);
  await until(`${label}: crow_b dives`, () => crows().some((c) => c.id === 'crow_b' && c.mode === 'dive'), 8);
  let frames = 0;
  const bad = [];
  let topY = Infinity;
  let ratH = Infinity;
  const left = [...shots];
  let prev = null;
  for (;;) {
    const c = crows().find((k) => k.id === 'crow_b');
    const struck = D.events().some((e) => e.t > tStart && e.type === 'ai:crow' && e.data.id === 'crow_b' && (e.data.phase === 'hit' || e.data.phase === 'miss'));
    if (!c || c.mode !== 'dive' || struck) break;
    const r = frameCheck(c, prev);
    prev = [...c.pos];
    frames++;
    if (r.bad) bad.push(`u ${c.diveU} ${r.bad}`);
    if (r.crow) topY = Math.min(topY, r.crow.y / r.h);
    if (r.rat) ratH = Math.min(ratH, (r.rat.y1 - r.rat.y0) / r.h);
    if (onFrame) onFrame(c.diveU);
    if (left.length && c.diveU >= left[0].u) {
      const s = left.shift();
      await S.shot(s.name);
    }
    await S.frames(1);
  }
  const strike = D.events().find((e) => e.t > tStart && e.type === 'ai:crow' && e.data.id === 'crow_b' && (e.data.phase === 'hit' || e.data.phase === 'miss'));
  return { frames, bad, strike: strike ? `${strike.data.phase}${strike.data.why ? ' ' + strike.data.why : ''}` : null, topY: r2(topY), ratH: Math.round(ratH * 1000) / 1000 };
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.startMission('M22', { checkpoint: 2 });
  // Negative control (NEZUMI_QUERY=swoopold=1): the pre P7-437 swoop, which this check must fail.
  const old = new URLSearchParams(window.location.search).get('swoopold') === '1';
  D.region('crows', { op: 'oldSwoop', on: old });
  await until('M22 running at the nest', () => D.mission('state').status === 'running' && D.state().region === 'rooftops' && player() && player().grounded, 30);
  for (const c of crows()) D.region('crows', { op: 'remove', id: c.id });
  await S.waitSim(0.5);
  const cap = D.region('anchorPos', { name: 'tank_cap' });
  await goto(cap[0], 8.4, 0.08);
  await goto(cap[0] - 0.3, 7.0, 0.05);
  const spawn = () => D.region('crows', { op: 'spawn', spec: { kind: 'crow', id: 'crow_b', circle: { at: 'crow_circle_b', radius: 3.0, height: 7.8, dir: -1, phaseDeg: 220 }, roost: 'roost_b' } });

  // Dive 1: a still rat.
  if (!spawn().ok) return fail('crow_b not spawned');
  stop();
  const d1 = await watchDive('dive 1', [{ u: 0.02, name: 'm22_swoop_start' }, { u: 0.5, name: 'm22_swoop_mid' }, { u: 0.9, name: 'm22_swoop_end' }], null);
  note(`dive 1: ${JSON.stringify({ ...d1, bad: d1.bad.slice(0, 4) })}`);
  await S.waitSim(1.0);
  for (const c of crows()) D.region('crows', { op: 'remove', id: c.id });
  await S.waitSim(0.5);

  // Dive 2: the camera turned, the rat walks across the lid through the dive.
  await goto(13.6, 6.95, 0.05);
  for (let i = 0; i < 20; i++) {
    D.input('look', [0.045, 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  if (!spawn().ok) return fail('crow_b not spawned (2)');
  let leg = 1;
  const d2 = await watchDive('dive 2', [{ u: 0.5, name: 'm22_swoop_walk' }], () => {
    const p = pos();
    if (leg === 1 && p[0] > 14.55) leg = -1;
    if (leg === -1 && p[0] < 13.6) leg = 1;
    D.input('sneak', true);
    move(leg, 0);
  });
  stop();
  D.input('sneak', false);
  note(`dive 2: ${JSON.stringify({ ...d2, bad: d2.bad.slice(0, 4) })}`);
  const all = [...d1.bad.map((b) => `1: ${b}`), ...d2.bad.map((b) => `2: ${b}`)];
  if (d1.frames < 20 || d2.frames < 20) return fail(`too few dive frames sampled: ${d1.frames}, ${d2.frames}`);
  if (all.length) return fail(`${all.length} of ${d1.frames + d2.frames} dive frames with an actor off: ${all.slice(0, 5).join(' | ')}`);
  return { ok: true, log, summary: { dive1: { frames: d1.frames, strike: d1.strike, topY: d1.topY, ratH: d1.ratH }, dive2: { frames: d2.frames, strike: d2.strike, topY: d2.topY, ratH: d2.ratH } } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
