// P5-018: the koban's exit_vent and the back alley's koban_vent, linked both ways through the connector conn_koban_alley
// (src/world/connectors/defs.ts): M35's way out. Page side (async function body), lockstep.
//   1. The koban at night in the rain: its links list exit_vent > back_alley. `travel` through it (the real connector path,
//      placed in the duct, hand over once the alley is ready): the connector region is current on the way, the trip result
//      names conn_koban_alley, Haru arrives on koban_vent (the alley's wall vent near the street end).
//   2. Back: `travel` koban_vent > the koban, through the connector, arriving on exit_vent (the nook).
//   3. One walked trip with real input (style walk): from the koban into the duct, down it to the alley's end (shots in the
//      duct and at the alley's vent: koban_link_duct, koban_link_alley).
//   4. Three more round trips, then the memory (geometries, textures, programs, colliders, physics worlds) equals the first
//      round trip's: nothing leaks through the connector. No console errors (the harness fails on any).
// FAILS on a missing link, a trip that does not go through the connector, a wrong arrival, a stuck walk or memory growth.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const summary = {};
const near = (p, q, tol = 0.3) => !!p && !!q && Math.hypot(p[0] - q[0], p[2] - q[2]) < tol;
const fail = (reason) => ({ ok: false, reason, log, summary });
const anchor = (name) => D.region('anchorPos', { name });
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes'];
const mem = async () => {
  await S.frames(6);
  return D.region('memory');
};
try {
  await D.loadRegion('koban', { time: 'night', weather: 'rain' });
  await S.until('the koban loaded', () => D.state().region === 'koban' && D.state().player, 30);
  await S.waitSim(1.0);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`koban links ${links.join(',')}`);
  if (!links.includes('exit_vent>back_alley')) return fail(`the koban has no exit_vent link: ${links}`);
  await S.freshStart('exit_vent', 0.4);

  // 1. The koban to the alley.
  const seen = new Set();
  const watch = setInterval(() => seen.add(D.state().region), 5);
  const down = await D.region('travel', { via: 'exit_vent' });
  clearInterval(watch);
  log.push(`koban to alley ${JSON.stringify({ to: down?.to, spawn: down?.spawn, connector: down?.connector ? { id: down.connector.id, mode: down.connector.mode, result: down.connector.result } : null })}`);
  if (!down || down.to !== 'back_alley' || down.spawn !== 'koban_vent') return fail(`bad travel out ${JSON.stringify(down)}`);
  if (!down.connector || down.connector.id !== 'conn_koban_alley' || down.connector.result !== 'arrived') return fail(`the trip out did not go through the connector: ${JSON.stringify(down.connector)}`);
  if (!seen.has('conn_koban_alley')) return fail(`the connector region was never current on the way out: ${[...seen]}`);
  await S.waitSim(0.6);
  const out = anchor('koban_vent');
  if (D.state().region !== 'back_alley' || !near(D.state().player.pos, out)) return fail(`alley arrival wrong: ${D.state().region} ${JSON.stringify(D.state().player?.pos)} vs ${JSON.stringify(out)}`);
  summary.down = { connector: down.connector.id, mode: down.connector.mode, at: D.state().player.pos.map((n) => +n.toFixed(2)) };
  const dl = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`alley links ${dl.join(',')}`);
  if (!dl.includes('koban_vent>koban')) return fail(`the alley has no koban_vent link: ${dl}`);
  await S.shot('koban_link_alley');

  // 2. Back to the koban.
  const seen2 = new Set();
  const watch2 = setInterval(() => seen2.add(D.state().region), 5);
  const up = await D.region('travel', { via: 'koban_vent' });
  clearInterval(watch2);
  log.push(`alley to koban ${JSON.stringify({ to: up?.to, spawn: up?.spawn, connector: up?.connector ? { id: up.connector.id, mode: up.connector.mode, result: up.connector.result } : null })}`);
  if (!up || up.to !== 'koban' || up.spawn !== 'exit_vent' || !up.connector || up.connector.id !== 'conn_koban_alley') return fail(`bad travel back ${JSON.stringify(up)}`);
  if (!seen2.has('conn_koban_alley')) return fail(`the connector region was never current on the way back: ${[...seen2]}`);
  await S.waitSim(0.6);
  const dc = anchor('exit_vent');
  if (D.state().region !== 'koban' || !near(D.state().player.pos, dc)) return fail(`koban arrival wrong: ${D.state().region} ${JSON.stringify(D.state().player?.pos)} vs ${JSON.stringify(dc)}`);
  summary.up = { connector: up.connector.id, mode: up.connector.mode, at: D.state().player.pos.map((n) => +n.toFixed(2)) };

  // 3. A walked trip (real input along the duct).
  const walk = D.region('travel', { via: 'exit_vent', style: 'walk', mode: 'full' });
  await S.until('in the connector', () => D.state().region === 'conn_koban_alley' && D.state().player && D.state().player.grounded, 30);
  await S.waitSim(0.5);
  const t0 = S.clock().t;
  let pipeShot = false;
  const ends = D.region('anchorPos', { name: 'to_alley' });
  for (let i = 0; i < 4000 && D.state().region === 'conn_koban_alley'; i++) {
    const p = D.state().player.pos;
    const yaw = D.region('cameraYaw');
    const dx = ends[0] - p[0];
    const dz = ends[2] - p[2];
    const l = Math.hypot(dx, dz) || 1;
    const f = [Math.sin(yaw), Math.cos(yaw)];
    const r = [-Math.cos(yaw), Math.sin(yaw)];
    D.input('move', [(dx * r[0] + dz * r[1]) / l, (dx * f[0] + dz * f[1]) / l]);
    if (!pipeShot && S.clock().t - t0 > 2.0) {
      pipeShot = true;
      D.input('move', [0, 0]);
      await S.shot('koban_link_duct');
    }
    if (S.clock().t - t0 > 40) break;
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  const wr = await walk;
  summary.walk = { sec: +(S.clock().t - t0).toFixed(2), result: wr?.connector?.result ?? null, region: D.state().region };
  log.push(`walked ${JSON.stringify(summary.walk)}`);
  if (D.state().region !== 'back_alley') return fail(`the walk along the duct did not reach the alley (${D.state().region})`);

  // 4. Round trips, memory exact.
  await D.region('travel', { via: 'koban_vent' });
  const base = await mem();
  for (let i = 0; i < 3; i++) {
    await D.region('travel', { via: 'exit_vent' });
    await D.region('travel', { via: 'koban_vent' });
  }
  const after = await mem();
  const grew = KEYS.filter((k) => typeof base?.[k] === 'number' && after?.[k] !== base[k]).map((k) => `${k} ${base[k]} > ${after[k]}`);
  summary.memory = Object.fromEntries(KEYS.map((k) => [k, [base?.[k] ?? null, after?.[k] ?? null]]));
  log.push(`memory ${JSON.stringify(summary.memory)}`);
  if (grew.length) return fail(`memory grew over 3 round trips: ${grew.join(', ')}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  D.input('move', [0, 0]);
  return fail(String(e && e.message ? e.message : e));
}
