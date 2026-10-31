// P5-013: the sento's drain_channel and the storm drains' sento_outflow, linked both ways through the connector
// conn_sento_drains (src/world/connectors/defs.ts). Page side (async function body), lockstep.
//   1. The sento at night: its built links list drain_channel > storm_drains. `travel` through it (the debug pass style: the
//      real connector path, placed in the pipe, hand over once the drains are ready): the connector region is current on the
//      way, the trip result names conn_sento_drains, Haru arrives on sento_outflow (the reach's east ledge).
//   2. Back: `travel` sento_outflow > the sento, through the connector, arriving on drain_channel (the sump's floor).
//   3. One walked trip with real input (style walk): from the sento into the pipe, down it to the drains' end (shots in the
//      pipe and at the outflow: drain_link_pipe, drain_link_outflow).
//   4. Three more round trips, then the memory (geometries, textures, programs, colliders, physics worlds) equals the first
//      round trip's: nothing leaks through the connector.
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
  await D.loadRegion('sento', { time: 'night', weather: 'clear' });
  await S.until('the sento loaded', () => D.state().region === 'sento' && D.state().player, 30);
  await S.waitSim(1.0);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`sento links ${links.join(',')}`);
  if (!links.includes('drain_channel>storm_drains')) return fail(`the sento has no drain_channel link: ${links}`);
  await S.freshStart('drain_channel', 0.4);

  // 1. Sento to the drains.
  const seen = new Set();
  const watch = setInterval(() => seen.add(D.state().region), 5);
  const down = await D.region('travel', { via: 'drain_channel' });
  clearInterval(watch);
  log.push(`sento to drains ${JSON.stringify({ to: down?.to, spawn: down?.spawn, connector: down?.connector ? { id: down.connector.id, mode: down.connector.mode, result: down.connector.result } : null })}`);
  if (!down || down.to !== 'storm_drains' || down.spawn !== 'sento_outflow') return fail(`bad travel down ${JSON.stringify(down)}`);
  if (!down.connector || down.connector.id !== 'conn_sento_drains' || down.connector.result !== 'arrived') return fail(`the trip down did not go through the connector: ${JSON.stringify(down.connector)}`);
  if (!seen.has('conn_sento_drains')) return fail(`the connector region was never current on the way down: ${[...seen]}`);
  await S.waitSim(0.6);
  const out = anchor('sento_outflow');
  if (D.state().region !== 'storm_drains' || !near(D.state().player.pos, out)) return fail(`drains arrival wrong: ${D.state().region} ${JSON.stringify(D.state().player?.pos)} vs ${JSON.stringify(out)}`);
  summary.down = { connector: down.connector.id, mode: down.connector.mode, at: D.state().player.pos.map((n) => +n.toFixed(2)) };
  const dl = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`drains links ${dl.join(',')}`);
  if (!dl.includes('sento_outflow>sento')) return fail(`the drains have no sento_outflow link: ${dl}`);
  await S.shot('drain_link_outflow');

  // 2. Back up to the sento.
  const seen2 = new Set();
  const watch2 = setInterval(() => seen2.add(D.state().region), 5);
  const up = await D.region('travel', { via: 'sento_outflow' });
  clearInterval(watch2);
  log.push(`drains to sento ${JSON.stringify({ to: up?.to, spawn: up?.spawn, connector: up?.connector ? { id: up.connector.id, mode: up.connector.mode, result: up.connector.result } : null })}`);
  if (!up || up.to !== 'sento' || up.spawn !== 'drain_channel' || !up.connector || up.connector.id !== 'conn_sento_drains') return fail(`bad travel up ${JSON.stringify(up)}`);
  if (!seen2.has('conn_sento_drains')) return fail(`the connector region was never current on the way up: ${[...seen2]}`);
  await S.waitSim(0.6);
  const dc = anchor('drain_channel');
  if (D.state().region !== 'sento' || !near(D.state().player.pos, dc)) return fail(`sento arrival wrong: ${D.state().region} ${JSON.stringify(D.state().player?.pos)} vs ${JSON.stringify(dc)}`);
  summary.up = { connector: up.connector.id, mode: up.connector.mode, at: D.state().player.pos.map((n) => +n.toFixed(2)) };

  // 3. A walked trip (real input down the pipe).
  const walk = D.region('travel', { via: 'drain_channel', style: 'walk', mode: 'full' });
  await S.until('in the connector', () => D.state().region === 'conn_sento_drains' && D.state().player && D.state().player.grounded, 30);
  await S.waitSim(0.5);
  const t0 = S.clock().t;
  let pipeShot = false;
  const ends = D.region('anchorPos', { name: 'to_drains' });
  for (let i = 0; i < 4000 && D.state().region === 'conn_sento_drains'; i++) {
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
      await S.shot('drain_link_pipe');
    }
    if (S.clock().t - t0 > 40) break;
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  const wr = await walk;
  summary.walk = { sec: +(S.clock().t - t0).toFixed(2), result: wr?.connector?.result ?? null, region: D.state().region };
  log.push(`walked ${JSON.stringify(summary.walk)}`);
  if (D.state().region !== 'storm_drains') return fail(`the walk down the pipe did not reach the drains (${D.state().region})`);

  // 4. Round trips, memory exact.
  await D.region('travel', { via: 'sento_outflow' });
  const base = await mem();
  for (let i = 0; i < 3; i++) {
    await D.region('travel', { via: 'drain_channel' });
    await D.region('travel', { via: 'sento_outflow' });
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
