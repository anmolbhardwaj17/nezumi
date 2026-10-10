// ledge_pull_up (P2-109 attempt 2, P2-151). Page side: the body of an async function; scenario `lockstep: true`.
// For each case: walk at a move_course ledge, a full jump, the paws catch the edge. Then either forward stays held (the
// hang pulls up on its own) or the stick is let go, the rat hangs 2 s and a jump pulls it up. After the pull up the stick
// stays released for 2 s.
// Fails when, on any rendered frame of the hang, the pull up or the 2 s after it, the drawn rat (region('ratDrawn'): posed
// fur and eyes, the tail left out) has its middle outside the central 70% of the screen height (0.15 to 0.85) or any part
// cut by the bottom or top edge (P2-151: the play camera framed the hanging rat at the bottom edge, rear cut off). Fails
// when 1 s after mantle_done the hind feet, the hips or the paws are not on the top (P2-109: the rat stayed draped over the
// edge, hips and hind legs down the face), or the surface follow (the climb look) still bends the body.
// Every move goes through debug.input; the rest are read only probes.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const P = () => D.state().player;
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const b of ['jump', 'sprint', 'sneak']) D.input(b, false);
};
const FACE_Z = 4.0; // move_course LEDGES.z0: the face of every ledge block (the rat faces +z)
const LEDGE_TOP = { s_ledge_010: 0.6, s_ledge_014: 0.64 };
const H = () => window.innerHeight || 720;
const fails = [];
const worst = {};

/** One frame's framing check (box in screen heights, 0 top, 1 bottom). */
function frameCheck(tag, phase) {
  const dr = D.region('ratDrawn');
  if (!dr || !dr.visible) {
    fails.push(`${tag} ${phase}: the rat is not drawn on screen`);
    return;
  }
  const y0 = dr.y0 / H();
  const y1 = dr.y1 / H();
  const mid = (y0 + y1) / 2;
  const w = (worst[`${tag} ${phase}`] ||= { mid: [1, 0], y0: 1, y1: 0, frames: 0 });
  w.mid = [Math.min(w.mid[0], mid), Math.max(w.mid[1], mid)];
  w.y0 = Math.min(w.y0, y0);
  w.y1 = Math.max(w.y1, y1);
  w.frames++;
  if (mid < 0.15 || mid > 0.85) fails.push(`${tag} ${phase}: the rat's middle at ${r3(mid)} of the screen height (outside 0.15 to 0.85)`);
  if (y0 < 0 || y1 > 1) fails.push(`${tag} ${phase}: the rat is cut by the frame edge (box ${r3(y0)} to ${r3(y1)})`);
}

/** Frames for `sec` of sim, checking every one. */
async function watch(sec, tag, phase) {
  const t = D.clock().t + sec - 1e-9;
  while (D.clock().t < t) {
    await S.frames(1);
    frameCheck(tag, phase);
  }
}

async function runCase({ preset, anchor, mode }) {
  const tag = `${preset} ${anchor} ${mode}`;
  S.release();
  clearInput();
  D.region('movePreset', { name: preset });
  D.timeScale(1);
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  await S.waitSim(0.8);
  D.input('move', [0, 1]);
  await S.waitSim(0.22);
  D.input('jump', true);
  await S.waitSim(0.28);
  D.input('jump', false);
  await S.until(`${tag}: the grab`, () => P().mode === 'hang', 2);
  if (mode === 'hold') {
    // Forward held: the hang pulls up on its own (MOVE.ledge.autoPull) and the stick is let go in the pull up.
    const tg = D.clock().t;
    while (P().mode === 'hang') {
      if (D.clock().t - tg > 2) throw new Error(`${tag}: no pull up with forward held`);
      await S.frames(1);
      frameCheck(tag, 'hang');
    }
    D.input('move', [0, 0]);
  } else {
    D.input('move', [0, 0]);
    await watch(2.0, tag, 'hang');
    if (P().mode !== 'hang') throw new Error(`${tag}: let go of the ledge while hanging (${P().mode})`);
    D.input('jump', true);
    await S.frames(2);
    D.input('jump', false);
  }
  const t0 = D.clock().t;
  while (P().mode !== 'ground') {
    if (D.clock().t - t0 > 1.0) throw new Error(`${tag}: the pull up never ended (${P().mode})`);
    await S.frames(1);
    frameCheck(tag, 'pull up');
  }
  const tDone = D.clock().t;
  await watch(1.0, tag, 'after');
  // The end state 1 s after mantle_done, stick released (P2-109).
  const pose = D.region('ratPose', { detail: true });
  const top = LEDGE_TOP[anchor];
  const onTop = (p) => p[1] > top - 0.006 && p[1] < top + 0.03 && p[2] > FACE_Z + 0.01;
  const toes = pose.toes || [];
  const end = { pos: P().pos.map(r3), mode: P().mode, hips: pose.hipsW.map(r3), toes: toes.map((t) => t.map(r3)), paws: pose.paws.map((t) => t.map(r3)), surface: pose.surface, t: r3(D.clock().t - tDone) };
  if (P().mode !== 'ground' || !P().grounded) fails.push(`${tag}: not standing on the top 1 s after the pull up (${P().mode})`);
  if (toes.length !== 2 || !toes.every(onTop)) fails.push(`${tag}: hind feet not on the top 1 s after the pull up (${JSON.stringify(end.toes)}, top ${top}, face z ${FACE_Z})`);
  if (!pose.paws.every(onTop)) fails.push(`${tag}: front paws not on the top (${JSON.stringify(end.paws)})`);
  if (!(pose.hipsW[2] > FACE_Z + 0.02 && pose.hipsW[1] > top + 0.02)) fails.push(`${tag}: hips not over the top (${JSON.stringify(end.hips)})`);
  if (pose.surface && pose.surface.weight > 0.05) fails.push(`${tag}: the climb look still holds the body (surface ${JSON.stringify(pose.surface)})`);
  await watch(1.0, tag, 'after');
  log.push(`${tag}: ${JSON.stringify(end)}`);
}

const cases = [
  { preset: 'weighty', anchor: 's_ledge_010', mode: 'hold' },
  { preset: 'weighty', anchor: 's_ledge_010', mode: 'jump' },
  { preset: 'weighty', anchor: 's_ledge_014', mode: 'hold' },
  { preset: 'weighty', anchor: 's_ledge_014', mode: 'jump' },
  { preset: 'balanced', anchor: 's_ledge_010', mode: 'jump' },
  { preset: 'snappy', anchor: 's_ledge_010', mode: 'hold' },
];
const preset0 = D.region('movePreset').default;
D.hud(false);
try {
  for (const c of cases) await runCase(c);
} finally {
  clearInput();
  D.region('movePreset', { name: preset0 });
  D.timeScale(1);
  D.hud(true);
}
for (const [k, w] of Object.entries(worst)) log.push(`framing ${k}: middle ${r3(w.mid[0])} to ${r3(w.mid[1])}, box ${r3(w.y0)} to ${r3(w.y1)} over ${w.frames} frames`);
if (fails.length > 0) return { ok: false, reason: `${fails.length} problems: ${[...new Set(fails)].slice(0, 6).join('; ')}`, log };
return { ok: true, log };
