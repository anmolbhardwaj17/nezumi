// P5-022 review stills of the food lure and the hired market cat, shiro_lab at night. SHOT script: staging with
// region('throw', {op: 'stage'}), region('cameraPlace') (the rat and the aim), region('marketCat') and region('catHold'),
// and debug.setCamera; the throws are real presses of the throw button.
//   cat_lure_hud          play camera, HUD on: the fish scrap ready (the HUD chip with its icon, 2 left, the throw glyph)
//                         and the landing marker on the floor
//   cat_lure_scrap        the thrown scrap lying on the floor (rat height, 0.35 m)
//   cat_lure_scrap_close  tight on it: silver skin, a dark back, the pink cut face, the forked tail
//   market_front, market_side, market_three_quarter   the market cat standing guard (0.25 m camera height, 1 m off)
//   market_rat            three quarter from rat height (0.1 m)
//   market_strap          close on the neck: the indigo apron strap, its knot and tie ends
//   market_eat_side, market_eat_three_quarter, market_eat_rat   live: a scrap thrown 0.6 m from its post turns it, it
//                         walks over and eats (crouched, head down over the scrap, chewing); held for the stills
// Also the budget: at most 40k triangles and 3 draw calls for the market cat (catProbe).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const at = (c, yaw, dist, h) => [c[0] + Math.sin(yaw) * dist, h, c[2] + Math.cos(yaw) * dist];
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mc = () => (D.region('marketCat').cats || []).find((c) => c.id === 'market_cat');
/** Places the rat at `feet` facing `target` and finds the camera pitch whose screen centre lands the throw on `target`. */
const aimAt = async (feet, target) => {
  const yaw = Math.atan2(target[0] - feet[0], target[2] - feet[2]);
  const want = flat(feet, target);
  let lo = -0.05;
  let hi = 0.85;
  let best = null;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    D.region('cameraPlace', { feet, yaw, pitch: mid });
    const a = D.region('throw', { probe: true });
    if (!a) throw new Error(`no aim at pitch ${mid}`);
    const err = flat(a.land, target);
    if (!best || err < best.err) best = { pitch: mid, err, land: a.land, dist: a.dist };
    if (a.dist > want) lo = mid;
    else hi = mid;
  }
  D.region('cameraPlace', { feet, yaw, pitch: best.pitch });
  await S.frames(2);
  note(`aim from ${JSON.stringify(feet)}: lands ${JSON.stringify(best.land.map(r2))} (${r2(best.err)} m off ${JSON.stringify(target)})`);
  return best;
};
const press = async () => {
  D.input('throw', true);
  await S.frames(2);
  D.input('throw', false);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'camera.follow', value: 'off' });
  await S.until('player on the ground', () => D.state().player && D.state().player.grounded, 16);
  D.region('catRemove', { id: 'shiro' });
  D.region('throw', { op: 'stage', item: 'fish_scrap', left: 2 });
  const t0 = D.region('throw');
  if (t0.item !== 'fish_scrap' || t0.left !== 2) return fail(`the fish scrap is not ready: ${JSON.stringify({ item: t0.item, left: t0.left })}`);
  // ---- The HUD and the marker, then the scrap lying (no cat about yet).
  const R1 = [1.0, 0, -3.1];
  const T1 = [-0.8, 0, -3.0];
  const a1 = await aimAt(R1, T1);
  if (a1.err > 0.3) return fail(`no aim lands on ${JSON.stringify(T1)}`);
  await S.waitSim(0.2);
  const hud = D.ui('state').hud;
  note(`HUD throw chip ${JSON.stringify(hud.throwChip)}`);
  if (!hud.throwChip || hud.throwChip.id !== 'fish_scrap') return fail(`the HUD chip is not the fish scrap: ${JSON.stringify(hud.throwChip)}`);
  await S.shot('cat_lure_hud');
  await aimAt(R1, T1);
  const e0 = mark();
  await press();
  await S.until('the scrap lies', () => since(e0, 'throw:event').some((e) => e.data.phase === 'scrap'), 4);
  const sc = since(e0, 'throw:event').find((e) => e.data.phase === 'scrap').data.at;
  note(`the scrap lies at ${JSON.stringify(sc.map(r2))}`);
  D.hud(false);
  // No throw left: the landing marker is down for the scrap's stills.
  D.region('throw', { op: 'stage', item: 'fish_scrap', left: 0 });
  D.setCamera({ pos: [sc[0] + 0.25, 0.12, sc[2] - 0.25], target: [sc[0], 0.01, sc[2]] });
  await S.frames(4);
  await S.shot('cat_lure_scrap');
  D.setCamera({ pos: [sc[0] + 0.09, 0.07, sc[2] - 0.1], target: [sc[0], 0.008, sc[2]] });
  await S.frames(4);
  await S.shot('cat_lure_scrap_close');
  await S.until('the scrap goes stale', () => since(e0, 'throw:event').some((e) => e.data.phase === 'gone'), 8);
  const gone = since(e0, 'throw:event').find((e) => e.data.phase === 'gone');
  note(`no cat came: throw:event gone ${JSON.stringify(gone.data.id)} at sim ${r2(gone.t - since(e0, 'throw:event').find((e) => e.data.phase === 'scrap').t)} s after it landed`);

  // ---- The market cat standing guard on the lit lane, facing the south lamp.
  const P = [0.3, 0, -2.5];
  const YAW = Math.PI - 0.35;
  const sp = D.region('marketCat', { op: 'spawn', post: P, postYaw: YAW });
  if (!sp) return fail('the market cat did not spawn');
  await S.waitSim(1.5);
  D.region('catHold', { id: 'market_cat', on: true });
  const probe = D.region('catProbe', { id: 'market_cat' });
  note(`budget market_cat: ${JSON.stringify(probe.stats)}; head ${JSON.stringify(probe.head)}`);
  if (probe.stats.triangles > 40000) return fail(`the market cat has ${probe.stats.triangles} triangles (limit 40k)`);
  if (probe.stats.drawCalls > 3) return fail(`the market cat draws ${probe.stats.drawCalls} calls (limit 3)`);
  const c = mc().pos;
  const mid = [c[0], 0.2, c[2]];
  for (const [name, off, dist, h] of [
    ['market_front', 0, 1.0, 0.25],
    ['market_side', Math.PI / 2, 1.0, 0.25],
    ['market_three_quarter', -0.75, 1.0, 0.28],
    ['market_rat', 0.6, 0.85, 0.1],
  ]) {
    D.setCamera({ pos: at(c, YAW + off, dist, h), target: mid });
    await S.frames(4);
    await S.shot(name);
  }
  const head = probe.head;
  const neck = [c[0] + (head[0] - c[0]) * 0.72, head[1] - 0.06, c[2] + (head[2] - c[2]) * 0.72];
  D.setCamera({ pos: at(neck, YAW + 0.9, 0.3, neck[1] + 0.04), target: neck });
  await S.frames(4);
  await S.shot('market_strap');
  D.region('catHold', { id: 'market_cat', on: false });

  // ---- Live: a scrap 0.6 m from its post; it walks over and eats.
  D.region('throw', { op: 'stage', item: 'fish_scrap', left: 1 });
  const R2 = [2.6, 0, -3.0];
  const T2 = [0.75, 0, -2.95];
  D.hud(true);
  const a2 = await aimAt(R2, T2);
  if (a2.err > 0.3) return fail(`no aim lands on ${JSON.stringify(T2)}`);
  const e1 = mark();
  await press();
  await S.until('the cat eats', () => since(e1, 'ai:marketcat').some((e) => e.data.type === 'eat'), 6);
  await S.waitSim(1.2);
  const ce = mc();
  note(`eating: ${ce.state} at ${JSON.stringify(ce.pos)} yaw ${ce.yaw}, scrap ${ce.scrap}`);
  D.region('catHold', { id: 'market_cat', on: true });
  D.hud(false);
  const p2 = D.region('catProbe', { id: 'market_cat' });
  const sc2 = since(e1, 'throw:event').find((e) => e.data.phase === 'scrap').data.at;
  const eyeY = p2.head[1];
  note(`eat pose: head at ${JSON.stringify(p2.head)} (${r3(flat(p2.head, sc2))} m from the scrap, ${r3(eyeY)} m up), lowest vertex ${p2.lowest} m, paws ${JSON.stringify(Object.fromEntries(Object.entries(p2.paws).map(([k, v]) => [k, v.low])))}`);
  const cp = ce.pos;
  const ctr = [(cp[0] + sc2[0]) / 2, 0.08, (cp[2] + sc2[2]) / 2];
  D.setCamera({ pos: at(ctr, ce.yaw + Math.PI / 2, 0.7, 0.18), target: ctr });
  await S.frames(4);
  await S.shot('market_eat_side');
  D.setCamera({ pos: at(ctr, ce.yaw + 0.7, 0.75, 0.3), target: ctr });
  await S.frames(4);
  await S.shot('market_eat_three_quarter');
  D.setCamera({ pos: at(ctr, ce.yaw - 2.4, 0.8, 0.08), target: [ctr[0], 0.1, ctr[2]] });
  await S.frames(4);
  await S.shot('market_eat_rat');
  D.region('catHold', { id: 'market_cat', on: false });
  return { ok: true, log, summary: log.slice(-4).join(' | ') };
} catch (e) {
  return fail(`${e && e.message ? e.message : e}`);
} finally {
  D.hud(true);
  D.ui('setting', { path: 'camera.follow', value: 'strong' });
}
