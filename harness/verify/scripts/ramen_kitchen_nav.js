// Ramen kitchen human navmesh (P2-014). Page-side async function body, read only. A human walking from the range to the back
// door cannot go straight (the steel island is in between), so the path must have a corner and keep out of the island.
const D = window.__nezumi.debug;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const info = D.region('navInfo');
log.push(`navInfo ${JSON.stringify(info)}`);
if (!info || !info.present) return fail('the kitchen has no human navmesh');
const stove = D.region('anchorPos', { name: 'stove_top' });
const door = D.region('anchorPos', { name: 'back_door_gap' });
const from = [stove[0], 0, -1.0];
const to = [door[0], 0, 1.6];
const r = D.region('navPath', { from, to });
log.push(`navPath ${JSON.stringify(r)}`);
if (!r.ok || !r.path) return fail('no path from the range to the back door');
if (r.path.length < 3) return fail(`the path has no corner (${r.path.length} points): it goes straight through the island`);
const island = { x0: -0.7, x1: 0.8, z0: 0.1, z1: 0.8 };
const inside = (x, z) => x > island.x0 && x < island.x1 && z > island.z0 && z < island.z1;
for (let i = 0; i + 1 < r.path.length; i++) {
  const a = r.path[i];
  const b = r.path[i + 1];
  for (let k = 0; k <= 100; k++) if (inside(a[0] + (b[0] - a[0]) * (k / 100), a[2] + (b[2] - a[2]) * (k / 100))) return fail(`the path crosses the island between corner ${i} and ${i + 1}`);
}
const straight = Math.hypot(to[0] - from[0], to[2] - from[2]);
if (!(r.length > straight + 0.1)) return fail(`path length ${r.length} is not longer than the straight line ${straight.toFixed(2)}`);
// The cook's loop points are reachable.
for (const n of ['cook_spawn', 'cook_a', 'cook_b', 'cook_c', 'cook_d']) {
  const p = D.region('anchorPos', { name: n });
  const c = D.region('navClosest', { pos: p });
  if (!c) return fail(`cook anchor ${n} is not on the navmesh`);
}
log.push(`path of ${r.path.length} corners, ${r.length} m vs ${straight.toFixed(2)} m straight`);
return { ok: true, log };
