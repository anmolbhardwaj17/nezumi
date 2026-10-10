// Human navmesh in test_room (P2-009). Page-side script, debug API only (read only region commands).
// Asserts: polygons > 0 and a build under 200 ms, a path around the table with no corner or segment inside its footprint,
// closestPoint never inside the fridge, the debug draw adds and frees its geometry exactly. Shoots nav_test_room.
// Timing (P2-122): waits are render frames, sim time or game conditions (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const inside = (p, r) => p[0] > r[0] && p[0] < r[2] && p[2] > r[1] && p[2] < r[3];
const TABLE = [-1.9, -1.3, -1.1, -0.7]; // x0 z0 x1 z1
const FRIDGE = [1.5, -1.55, 1.95, -0.95];
try {
  await D.loadRegion('test_room', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const info = D.region('navInfo');
  log.push(`navInfo ${JSON.stringify(info)}`);
  if (!info.present) return fail('test_room has no navmesh');
  if (!(info.polygons > 0)) return fail('navmesh has no polygons');
  if (!(info.buildMs < 200)) return fail(`navmesh build took ${info.buildMs} ms`);

  const from = [-1.5, 0, -0.1];
  const to = [-0.8, 0, -1.2];
  const r = D.region('navPath', { from, to });
  log.push(`path ${JSON.stringify(r)}`);
  if (!r.ok || r.path.length < 3) return fail('no bent path around the table');
  for (let i = 0; i + 1 < r.path.length; i++) {
    for (let k = 0; k <= 100; k++) {
      const t = k / 100;
      const p = [r.path[i][0] + (r.path[i + 1][0] - r.path[i][0]) * t, 0, r.path[i][2] + (r.path[i + 1][2] - r.path[i][2]) * t];
      if (inside(p, TABLE)) return fail(`path segment ${i} crosses the table at ${p}`);
    }
  }

  for (const q of [[1.7, 0, -1.25], [1.7, 1.0, -1.25], [1.55, 0, -1.5], [1.9, 0.5, -1.0]]) {
    const c = D.region('navClosest', { pos: q });
    if (!c) return fail(`closestPoint of ${q} returned nothing`);
    if (inside(c, FRIDGE)) return fail(`closestPoint of ${q} is inside the fridge: ${c}`);
  }

  // The debug draw adds geometry and frees it exactly.
  const before = D.region('memory');
  D.region('navDebug', { on: true });
  await S.frames(3);
  const during = D.region('memory');
  if (!D.region('navInfo').debugDraw) return fail('debug draw did not show');
  D.region('navDebug', { on: false });
  await S.frames(3);
  const after = D.region('memory');
  log.push(`liveGeometries ${before.liveGeometries} -> ${during.liveGeometries} -> ${after.liveGeometries}, navMeshes ${after.navMeshes}`);
  if (during.liveGeometries <= before.liveGeometries) return fail('debug draw added no geometry (is it drawn?)');
  if (after.liveGeometries !== before.liveGeometries) return fail(`debug draw leaked geometry ${before.liveGeometries} -> ${after.liveGeometries}`);
  if (after.navMeshes !== 1) return fail(`expected 1 live navmesh, got ${after.navMeshes}`);

  // The shot: overview from above with the debug draw on.
  D.hud(false);
  D.region('navDebug', { on: true });
  D.setCamera({ pos: [0.2, 4.6, 1.8], target: [0, 0, -0.1] });
  await S.waitSim(0.8);
  await S.shot('nav_test_room');
  D.region('navDebug', { on: false });
  D.hud(true);
  return { ok: true, log };
} catch (e) {
  D.region('navDebug', { on: false });
  D.hud(true);
  return fail(String(e && e.message ? e.message : e));
}
