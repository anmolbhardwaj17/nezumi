// P4-028 M23 "The Offering Table": the white cat's chase from the chase checkpoint (cp_chase: out of the torii tunnel's mouth
// with the capsule taken). Page-side: the body of an async function (lockstep). One case per scenario (window.__m23Case):
//   caught  the cat on the north fox statue again, the hunt starts; staged (region('shiro', {op: 'hunt', state: 'chase'})) he
//           chases Haru from 1.8 m in front of him: Haru stands still, the tell, the pounce lands on him (ai:shiro land hit),
//           the caught flow (toast Caught, no results page), back at cp_chase (m23_chase) on the escape objective with the
//           capsule kept (m23_capsule done), Times caught 1, the cat on the fox statue again and hunting again. Shots
//           m23_caught_tell (the tell, play camera) and m23_caught_back (after the restart).
//   pellet  the hunt starts; staged, the cat 2.5 m in front of Haru with no lock on him (state lose) and the camera pitch whose
//           aim lands the throw at his feet (the throw_lab aim search, camera follow off); one throw press: the pellet's
//           puff, ai:sneeze for him, his state blind ("Eat pepper!" M23_230 and "Pepper. Someone has been teaching you
//           tricks." M23_240, pellet_hit); while he is blind Haru walks round the tunnel's corner to the west lantern pole and
//           climbs it (input only): the escape objective is done (shiro_escaped) and the eaves objective starts; on up onto
//           the pole's cap. Shots m23_pellet_blind and m23_pellet_pole.
// The rat moves ONLY through window.__nezumi.debug.input (move, sprint, look, throw); the script reads state, events,
// region('shiro') and the mission's state. Staging is marked where used.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__m23Case || 'caught';
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const player = () => D.state().player;
const pos = () => player().pos;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const M = () => D.mission('state');
const sh = () => (D.region('shiro').hunters || []).find((h) => h.id === 'shiro') || null;
const walker = () => (D.region('shiro').walkers || []).find((w) => w.id === 'shiro') || null;
const why = () => {
  const h = sh();
  return `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, cat ${h ? `${h.state} ${h.mode} at ${JSON.stringify(h.pos)}` : 'not hunting'}, mission ${M().status} ${M().objective?.id ?? ''}`;
};
const fail = (reason) => ({ ok: false, reason: `${reason} (${why()}) | ${log.slice(-6).join(' / ')}`, log, summary });
const until = (what, fn, sec = 20) => S.until(what, fn, sec, { ctx: why });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const shEv = (t, kind) => since(t, 'ai:shiro').filter((e) => !kind || e.data.type === kind);
const raised = (t, type) => since(t, 'mission:event').some((e) => e.data.type === type);
const lineShown = (t, id) => since(t, 'dialogue:line').some((e) => e.data.line === id);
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
/** Steers to (x, z) every frame until within `tol` (sim seconds `sec`). */
const goto = async (x, z, o = {}) => {
  const t0 = S.clock().t;
  try {
    for (;;) {
      const p = pos();
      if (Math.hypot(x - p[0], z - p[2]) <= (o.tol ?? 0.08)) break;
      if (S.clock().t - t0 > (o.sec ?? 10)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))}`);
      D.input('sprint', !!o.sprint);
      move(x - p[0], z - p[2]);
      await S.frames(1);
    }
  } finally {
    if (!o.keep) {
      stop();
      D.input('sprint', false);
    }
  }
};
const summary = { case: C };

try {
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: false });
  // P4-065: cp_table is checkpoint 2 now: cp_chase is 3.
  await D.startMission('M23', { checkpoint: 3 });
  await until('M23 running at the chase checkpoint', () => M().status === 'running' && D.state().region === 'inari_shrine' && player() && player().grounded, 30);
  const chase = D.region('anchorPos', { name: 'm23_chase' });
  const perch = D.region('anchorPos', { name: 'm23_perch' });
  if (M().objective?.id !== 'm23_escape') return fail(`not on the escape objective: ${M().objective?.id}`);
  if (!M().done.includes('m23_capsule')) return fail('the capsule is not kept at cp_chase');
  await until('the white cat on the fox statue', () => walker() && flat(walker().pos, perch) < 0.1, 5);
  await until('the hunt', () => sh() && sh().state !== 'idle', 6);
  note(`hunt: ${sh().state} at ${JSON.stringify(sh().pos)}; rat at ${JSON.stringify(pos().map(r2))}`);

  if (C === 'caught') {
    // Staged: he chases Haru from 1.8 m in front of him (his face to Haru); Haru stands still.
    const R = pos();
    const at = [R[0] - 1.8, R[1], R[2] + 0.1];
    const e0 = mark();
    D.region('shiro', { op: 'hunt', at, yaw: Math.PI / 2, state: 'chase' });
    const tell = await until('the tell', () => shEv(e0, 'tell')[0], 4);
    await S.shot('m23_caught_tell');
    const land = await until('the pounce lands', () => shEv(e0, 'land')[0], 3);
    note(`tell at ${tell.t.toFixed(2)} aim ${JSON.stringify(tell.data.data.aim)}; land ${JSON.stringify(land.data.data)}`);
    if (!land.data.data.hit) return fail(`the pounce missed a still rat (${land.data.data.why})`);
    await until('the caught flow', () => raised(e0, 'caught') || since(e0, 'ai:caught').length > 0, 3);
    await until('the restart', () => raised(e0, 'restart') && M().status === 'running' && player() && player().grounded, 30);
    await S.waitSim(1.0);
    const m = M();
    Object.assign(summary, { timesCaught: m.timesCaught, checkpoint: m.checkpoint, objective: m.objective?.id, capsuleKept: m.done.includes('m23_capsule'), at: pos().map(r2) });
    if (m.status !== 'running') return fail(`after the catch the mission is ${m.status}`);
    if (m.timesCaught !== 1) return fail(`times caught ${m.timesCaught}`);
    if (m.checkpoint !== 'cp_chase' || m.objective?.id !== 'm23_escape') return fail(`restarted at ${m.checkpoint} on ${m.objective?.id}`);
    if (!m.done.includes('m23_capsule')) return fail('the capsule was lost in the restart');
    if (flat(pos(), chase) > 0.3) return fail(`restarted at ${JSON.stringify(pos().map(r2))}, not at m23_chase`);
    if (D.ui('state').screen === 'results') return fail('the catch showed the results page');
    await until('the cat on the fox statue again', () => walker() && flat(walker().pos, perch) < 0.1, 5);
    await until('hunting again', () => sh() && sh().state !== 'idle', 6);
    if (!lineShown(e0, 'M23_310') && !raised(e0, 'retry')) return fail('no retry beat after the catch');
    await S.waitSim(0.6);
    await S.shot('m23_caught_back');
    note(`back at cp_chase: ${JSON.stringify(summary)}`);
  }

  if (C === 'pellet') {
    // Staged: the cat 2.5 m in front of Haru on the sando with no lock on him (state lose); the pellet at his feet.
    const R = pos();
    const G = [R[0] - 2.5, R[1], R[2] + 0.35];
    D.region('shiro', { op: 'plan', spots: [] });
    D.region('shiro', { op: 'hunt', at: G, yaw: Math.PI / 2, state: 'lose' });
    D.ui('setting', { path: 'camera.follow', value: 'off' });
    const yaw = Math.atan2(G[0] - R[0], G[2] - R[2]);
    let lo = -0.05;
    let hi = 0.85;
    let best = null;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      D.region('cameraPlace', { feet: R, yaw, pitch: mid });
      const a = D.region('throw', { probe: true });
      const err = flat(a.land, G);
      if (!best || err < best.err) best = { pitch: mid, err };
      if (a.dist > flat(R, G)) lo = mid;
      else hi = mid;
    }
    D.region('cameraPlace', { feet: R, yaw, pitch: best.pitch });
    D.region('shiro', { op: 'hunt', at: G, yaw: Math.PI / 2, state: 'lose' });
    note(`aim ${r2(best.err)} m off his feet`);
    const e0 = mark();
    await S.press('throw');
    const sn = await until('the white cat sneezes', () => since(e0, 'ai:sneeze').find((e) => e.data.id === 'shiro'), 4);
    const blindAt = shEv(e0, 'state').find((e) => e.data.to === 'blind');
    if (!blindAt) return fail('he did not go blind');
    note(`sneeze ${JSON.stringify(sn.data)}`);
    await until('pellet_hit', () => raised(e0, 'pellet_hit'), 2);
    await S.waitSim(0.3);
    await S.shot('m23_pellet_blind');
    D.ui('setting', { path: 'camera.follow', value: 'on' });
    // While he is blind: round the tunnel's north west corner to the west lantern pole, and up it.
    await goto(7.3, 6.05, { sprint: true, keep: true, sec: 6 });
    await goto(8.95, 7.42, { sprint: true, sec: 6 });
    const pole = [9.0, 7.7];
    for (let i = 0; i < 400 && player().mode !== 'climb'; i++) {
      const p = pos();
      move(pole[0] - p[0], pole[1] - p[2]);
      await S.frames(1);
    }
    await until('the climb', () => player().mode === 'climb', 3);
    await until('up the pole out of his reach', () => {
      const p = pos();
      move(pole[0] - p[0], pole[1] - p[2]);
      return M().done.includes('m23_escape');
    }, 10);
    stop();
    note(`escape done at ${JSON.stringify(pos().map(r2))} ${player().mode}; cat ${sh()?.state}`);
    if (!raised(e0, 'shiro_escaped')) return fail('no shiro_escaped');
    if (M().objective?.id !== 'm23_eaves') return fail(`after the escape the objective is ${M().objective?.id}`);
    // On up onto the pole's cap (under the lit festival lanterns) while the hit lines play.
    await until('on the pole cap', () => {
      const p = pos();
      if (player().mode === 'climb' || player().mode === 'mantle') move(pole[0] - p[0], pole[1] - p[2]);
      else stop();
      return player().mode === 'ground' && p[1] > 2.3;
    }, 12);
    stop();
    await until('the hit lines', () => lineShown(e0, 'M23_230') && lineShown(e0, 'M23_240'), 12);
    await S.waitSim(0.5);
    await S.shot('m23_pellet_pole');
    Object.assign(summary, { aimErr: r2(best.err), blindFor: sn.data.seconds, escapedAt: pos().map(r2), lines: since(e0, 'dialogue:line').map((e) => e.data.line) });
  }
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
