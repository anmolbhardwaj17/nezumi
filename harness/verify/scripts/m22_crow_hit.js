// P4-027 M22: a rat standing in the open is dived and loses a pip; the shiny thing it carries drops and can be picked up
// again. Page-side: the body of an async function (lockstep). Rules (VERIFY.md autopilot): M22 starts at its second checkpoint
// (cp_nest: the bottle cap's objective); the rat is moved ONLY through window.__nezumi.debug.input (move, interact); the
// script reads state, events and region('crows'). Staging: the crows are taken out for the walks (region('crows', {op:
// 'remove'})) and crow_b, the tank's crow, is spawned back on its home circle for the strike (op spawn, the region's spec).
// Steps:
//   1 walk from the nest onto the tank lid to the bottle cap, pick it up (Pick up prompt, interact)
//   2 stand still in the open on the lid (no dodge): crow_b locks on, dives (its shadow grows; shot m22_crow_hit_dive) and
//     hits: ai:crow hit and mission:event crow_hit, a pip lost, item:drop of the cap where the rat stood (shot
//     m22_crow_hit_after)
//   3 the cap lies on the lid with its Pick up prompt; interact picks it up again (item:pickup)
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log });
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const CAP = 'item_bottle_cap';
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
const why = () => `rat ${JSON.stringify(pos().map(r2))} ${player().mode} pips ${player().health.pips} carrying ${player().carrying}; ${crows().map((c) => `${c.id} ${c.mode} cd ${c.cooldown}`).join(', ')}`;
const until = (what, fn, sec = 20) => S.until(what, fn, sec, { ctx: why });
const since = (t) => D.events().filter((e) => e.t > t);
/** Steers to (x, z) every frame (sneaking) until within `tol`. */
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
/** Presses interact once the prompt names `id` (creeping toward `at` while it is not up). */
const pickUp = async (id, at) => {
  const t0 = S.clock().t;
  while (player().focus !== id) {
    if (S.clock().t - t0 > 4) throw new Error(`no Pick up prompt for ${id} (focus ${player().focus}) at ${JSON.stringify(pos().map(r2))}`);
    const p = pos();
    D.input('sneak', true);
    move(at[0] - p[0], at[2] - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  await S.press('interact');
  await until(`${id} in the mouth`, () => player().carrying === id, 2);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.startMission('M22', { checkpoint: 2 });
  await until('M22 running at the nest', () => D.mission('state').status === 'running' && D.state().region === 'rooftops' && player() && player().grounded, 30);
  for (const c of crows()) D.region('crows', { op: 'remove', id: c.id });
  await S.waitSim(0.5);
  if (!String(D.state().objective || '').startsWith('m22_cap')) return fail(`not on the cap objective: ${D.state().objective}`);
  const cap = D.region('anchorPos', { name: 'tank_cap' });
  note(`start ${JSON.stringify(pos().map(r2))}, cap at ${JSON.stringify(cap.map(r2))}`);

  // 1: onto the tank lid to the cap.
  await goto(cap[0], 8.4, 0.08);
  await goto(cap[0], cap[2] + 0.15, 0.04);
  await pickUp(CAP, cap);
  const pips0 = player().health.pips;
  note(`cap in the mouth, pips ${pips0}`);

  // 2: stand still in the open: crow_b (back on its circle over roof B) dives and hits.
  const back = D.region('crows', { op: 'spawn', spec: { kind: 'crow', id: 'crow_b', circle: { at: 'crow_circle_b', radius: 3.0, height: 7.8, dir: -1, phaseDeg: 220 }, roost: 'roost_b' } });
  if (!back.ok) return fail(`crow_b not spawned back: ${JSON.stringify(back)}`);
  const t1 = S.clock().t;
  stop();
  await until('a crow diving at the rat', () => crows().some((c) => c.mode === 'dive' && c.diveU !== null && c.diveU > 0.55), 30);
  await S.shot('m22_crow_hit_dive');
  await until('the strike', () => since(t1).some((e) => e.type === 'ai:crow' && (e.data.phase === 'hit' || e.data.phase === 'miss')), 4);
  const strike = since(t1).find((e) => e.type === 'ai:crow' && (e.data.phase === 'hit' || e.data.phase === 'miss'));
  note(`strike: ${strike.data.id} ${strike.data.phase} ${strike.data.why || ''} dist ${strike.data.dist}`);
  if (strike.data.phase !== 'hit') return fail(`the crow's dive at a still rat did not hit: ${strike.data.phase} ${strike.data.why || ''}`);
  if (!since(t1).some((e) => e.type === 'mission:event' && e.data.type === 'crow_hit')) return fail('no crow_hit mission event');
  await S.waitSim(0.6);
  const drop = since(t1).find((e) => e.type === 'item:drop' && e.data.id === CAP);
  if (!drop) return fail('the carried cap was not dropped by the strike');
  if (player().carrying) return fail(`still carrying ${player().carrying} after the strike`);
  const pips1 = player().health.pips;
  note(`after the hit: pips ${pips0} -> ${pips1}, cap dropped at ${JSON.stringify(drop.data.pos.map(r2))}, rat ${JSON.stringify(pos().map(r2))}`);
  if (pips1 !== pips0 - 1) return fail(`the hit did not take one pip: ${pips0} -> ${pips1}`);
  await S.shot('m22_crow_hit_after');

  // 3: the cap lies on the lid: pick it up again (crow_b taken out again: its next lock would come in 4 s).
  for (const c of crows()) D.region('crows', { op: 'remove', id: c.id });
  await S.waitSim(1.0);
  const lying = drop.data.pos;
  if (Math.abs(lying[1] - cap[1]) > 0.2) return fail(`the dropped cap is not on the lid: ${JSON.stringify(lying)}`);
  await goto(lying[0] + 0.12, lying[2] + 0.06, 0.05, 6).catch(() => undefined);
  await pickUp(CAP, lying);
  note('cap picked up again');
  const shiny = since(t1).filter((e) => e.type === 'mission:event' && e.data.type === 'shiny_cap');
  return { ok: true, log, summary: { pips: [pips0, pips1], drop: drop.data.pos.map(r2), strike: strike.data.id, firstPickupEventsAfter: shiny.length } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
