// Shrine priest on the gravel (P4-014). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven
// ONLY through window.__nezumi.debug.input (move, sneak); the script reads state, events, region('aiState'), region('anchorPos') and
// region('cameraYaw'). The camera is placed only for the stills (setCamera, then cameraPlace hands it back to the follow camera).
// Region stealth_lab_shrine: a strip of shrine gravel (x1.8) along the north wall; the priest sweeps at his post south of the table
// facing east (route work `sweep`, both hands on his bamboo broom).
//   A  he sweeps: ai:work sweep start, his body in the sweep pose (GuardInfo.work.pose), calm.
//   B  control: the rat walks the tile 3 m west of him: tile carries 1.4 m (x1.25 his ears 1.75 m): he hears nothing, stays calm.
//   C  the rat walks east along the gravel 3 m north of him: the gravel steps carry 2.52 m (x1.25: 3.15 m); he hears one about
//      3 m off and turns to it (suspicious or investigate, reason heard; his body turned toward the noise). Events quoted.
// Stills: priest_sweep_work (sweeping), priest_sweep_turned (turned toward the gravel).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (n) => Math.round(n * 100) / 100;
const priest = () => {
  const g = D.region('aiState', { id: 'priest' });
  return Array.isArray(g) ? g[0] : undefined;
};
const anchor = (name) => D.region('anchorPos', { name });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const now = () => S.clock().t;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
const why = () => {
  const g = priest();
  return `rat ${JSON.stringify(pos().map(r2))}, priest ${g ? `${g.state} meter ${g.meter} body yaw ${g.bodyYaw} work ${JSON.stringify(g.work)}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
/** Steers once per render frame toward (x, z); `o.watch()` runs every frame. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch) {
      const r = o.watch();
      if (r === 'stop') break;
    }
    D.input('sneak', !!o.sneak);
    const pullX = o.laneX === undefined ? 0 : Math.max(-0.4, Math.min(0.4, (o.laneX - p[0]) * 6));
    const pullZ = o.laneZ === undefined ? 0 : Math.max(-0.4, Math.min(0.4, (o.laneZ - p[2]) * 6));
    move(x - p[0] + pullX * d, z - p[2] + pullZ * d);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    D.input('sneak', false);
    await S.waitSim(o.settle ?? 0.2);
  }
};
const still = async (name, cam) => {
  const yaw0 = camYaw();
  D.setCamera(cam);
  await S.frames(2);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};

try {
  D.timeScale(SCALE);
  D.region('aiCones', { on: false });
  D.ui('setting', { path: 'access.subtitles', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_shrine') return fail(`region is ${D.state().region}, not stealth_lab_shrine`);
  const g0 = priest();
  if (!g0) return fail('no priest in the lab');
  const post = g0.pos;

  // ---- A: he sweeps at his post.
  await until('the sweep starts', () => since(0, 'ai:work').some((e) => e.data.kind === 'sweep' && e.data.phase === 'start'), 10);
  await until('in the sweep pose', () => priest().work && priest().work.pose === 'sweep' && priest().work.t > 1.2, 8);
  const sw = since(0, 'ai:work').find((e) => e.data.kind === 'sweep');
  note(`@${sw.t.toFixed(2)}s ai:work sweep ${sw.data.phase} at ${JSON.stringify(sw.data.pos.map(r2))}; priest ${priest().state}, work ${JSON.stringify(priest().work)}, body yaw ${priest().bodyYaw}`);
  if (priest().state !== 'patrol' && priest().state !== 'idle') return fail(`he is not calm while sweeping: ${priest().state}`);
  await still('priest_sweep_work', { pos: [post[0] + 1.75, 1.4, post[2] - 1.5], target: [post[0] + 0.15, 0.8, post[2]] });
  const yaw0 = priest().bodyYaw;

  // ---- B: walk the tile 3 m west of him (the control).
  const tn = anchor('tile_n');
  const ts = anchor('tile_s');
  await goto(-2.4, -2.4, { tol: 0.15, timeout: 30, sneak: true });
  await goto(ts[0], ts[2], { tol: 0.12, timeout: 30, sneak: true });
  const eB = mark();
  let closeB = 9;
  await goto(tn[0], tn[2], { tol: 0.12, timeout: 30, laneX: tn[0], watch: () => { closeB = Math.min(closeB, flat(pos(), post)); } });
  await goto(ts[0], ts[2], { tol: 0.12, timeout: 30, laneX: tn[0], watch: () => { closeB = Math.min(closeB, flat(pos(), post)); } });
  const stepsB = since(eB, 'noise:emit').filter((e) => e.data.source === 'player' && e.data.kind === 'step');
  const aiB = since(eB, 'ai:state').filter((e) => e.data.id === 'priest');
  note(`B tile lane: closest ${closeB.toFixed(2)} m, surfaces ${JSON.stringify([...new Set(stepsB.map((e) => e.data.surface))])}, ${stepsB.length} steps of radius ${stepsB.length ? stepsB[0].data.radius.toFixed(2) : '-'} m (his ears x1.25: ${stepsB.length ? (stepsB[0].data.radius * 1.25).toFixed(2) : '-'} m), priest ${priest().state} meter ${priest().meter}, ai:state ${JSON.stringify(aiB.map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`))}`);
  if (closeB < 2.9 || closeB > 3.2) return fail(`B: the tile lane passed ${closeB.toFixed(2)} m from him, not about 3 m`);
  if (stepsB.length < 4) return fail(`B: only ${stepsB.length} steps on the tile`);
  if (aiB.length > 0 || priest().meter > 0.05) return fail(`B: he reacted to tile steps 3 m away (${JSON.stringify(aiB.map((e) => e.data))}, meter ${priest().meter})`);

  // ---- C: onto the gravel (sneaking, far from him), then walk east along it 3 m north of him.
  const gw = anchor('gravel_w');
  const ge = anchor('gravel_e');
  await goto(-2.45, 0.9, { tol: 0.15, timeout: 30, sneak: true });
  await goto(gw[0], gw[2], { tol: 0.12, timeout: 30, sneak: true });
  await S.waitSim(0.3);
  const eC = mark();
  let heard = null;
  let ratAtHeard = null;
  let closeC = 9;
  await goto(ge[0], ge[2], {
    tol: 0.12,
    timeout: 30,
    laneZ: gw[2],
    keep: true,
    watch: () => {
      closeC = Math.min(closeC, flat(pos(), post));
      if (!heard) {
        const t = since(eC, 'ai:state').find((e) => e.data.id === 'priest');
        if (t) {
          heard = t;
          ratAtHeard = pos().slice();
          return 'stop';
        }
      }
      return undefined;
    },
  });
  stop();
  if (!heard) {
    await S.waitSim(0.6);
    heard = since(eC, 'ai:state').find((e) => e.data.id === 'priest');
  }
  const stepsC = since(eC, 'noise:emit').filter((e) => e.data.source === 'player' && e.data.kind === 'step');
  note(`C gravel lane: closest ${closeC.toFixed(2)} m, ${stepsC.length} steps, surfaces ${JSON.stringify([...new Set(stepsC.map((e) => e.data.surface))])}, radius ${stepsC.length ? stepsC[0].data.radius.toFixed(2) : '-'} m (his ears x1.25: ${stepsC.length ? (stepsC[0].data.radius * 1.25).toFixed(2) : '-'} m)`);
  if (!heard) return fail(`C: he never heard the gravel (${why()})`);
  // The step that tipped him: the last player step before the transition.
  const tip = stepsC.filter((e) => e.t <= heard.t).at(-1);
  const tipDist = tip ? flat(tip.data.pos, post) : -1;
  note(`@${heard.t.toFixed(2)}s ai:state priest ${heard.data.from}>${heard.data.to}:${heard.data.reason} (archetype ${heard.data.archetype}); the step before it @${tip ? tip.t.toFixed(2) : '-'}s on ${tip ? tip.data.surface : '-'} radius ${tip ? tip.data.radius.toFixed(2) : '-'} m, ${tipDist.toFixed(2)} m from him; rat at ${JSON.stringify((ratAtHeard ?? pos()).map(r2))}`);
  if (heard.data.reason !== 'heard') return fail(`C: he turned for ${heard.data.reason}, not a heard noise`);
  if (!tip || tip.data.surface !== 'gravel') return fail('C: the step he heard was not on gravel');
  if (tipDist < 2.8 || tipDist > 3.2) return fail(`C: the gravel step he heard was ${tipDist.toFixed(2)} m away, not about 3 m`);
  // He turns to the noise.
  const lk = () => priest().lastKnown;
  await until('he turns to the noise', () => {
    const g = priest();
    const at = g.lastKnown;
    if (!at) return false;
    const want = Math.atan2(at[0] - g.pos[0], at[2] - g.pos[2]);
    return Math.abs(wrap(want - g.bodyYaw)) < 0.45;
  }, 6);
  const g1 = priest();
  const want = Math.atan2(lk()[0] - g1.pos[0], lk()[2] - g1.pos[2]);
  note(`turned: body yaw ${yaw0.toFixed(2)} -> ${g1.bodyYaw.toFixed(2)} (the noise bears ${want.toFixed(2)}, off ${Math.abs(wrap(want - g1.bodyYaw)).toFixed(2)} rad), ${g1.state}, meter ${g1.meter}, last known ${JSON.stringify(lk().map(r2))}, work ${JSON.stringify(g1.work)}`);
  await still('priest_sweep_turned', { pos: [post[0] - 1.6, 1.4, post[2] - 1.45], target: [post[0], 0.85, post[2] + 0.3] });
  return { ok: true, reason: null, log };
} catch (e) {
  return fail(`exception: ${e && e.message ? e.message : e}`);
}
