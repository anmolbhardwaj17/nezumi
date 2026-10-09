// Region links, preloading and streaming through links (P1-006). Page-side async function body, window.__nezumi only.
// test_room <-> test_course through their link anchors, test_street preload and sweep, and no growth in GPU or physics
// memory after repeated round trips (travel uses the same dispose path as loadRegion).
const D = window.__nezumi.debug;
const log = [];
const frames = (n) =>
  new Promise((resolve) => {
    let i = 0;
    const f = () => (++i >= n ? resolve() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
const fail = (reason) => ({ ok: false, reason, log });
const near = (p, x, z, tol = 0.25) => Math.hypot(p[0] - x, p[2] - z) < tol;
const mem = async () => {
  await frames(4);
  return D.region('memory');
};
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes', 'registryTextures'];

await D.loadRegion('test_room', { time: 'night', weather: 'clear' });
await frames(5);
const links = D.region('links').map((l) => `${l.via}>${l.to}`).sort();
log.push(`links ${links.join(',')}`);
if (links.join() !== 'door_course>test_course,door_street>test_street') return fail(`unexpected links ${links}`);

// Unknown via: nothing happens.
if ((await D.region('travel', { via: 'nope' })) !== null) return fail('travel through an unknown link should return null');
if (D.state().region !== 'test_room') return fail('region changed on a bad link');

// Walk through the course door and back.
const r1 = await D.region('travel', { via: 'door_course' });
log.push(`travel ${JSON.stringify(r1)}`);
if (!r1 || r1.to !== 'test_course' || r1.spawn !== 'door_room') return fail(`bad travel result ${JSON.stringify(r1)}`);
await frames(5);
if (D.state().region !== 'test_course') return fail(`expected test_course, got ${D.state().region}`);
let p = D.state().player;
if (!p || !near(p.pos, -0.5, 0.5)) return fail(`arrival near door_room expected, got ${JSON.stringify(p && p.pos)}`);
const r2 = await D.region('travel', { via: 'door_room' });
if (!r2 || r2.to !== 'test_room' || r2.spawn !== 'door_course') return fail(`bad travel back ${JSON.stringify(r2)}`);
await frames(5);
p = D.state().player;
if (D.state().region !== 'test_room' || !p || !near(p.pos, 0.9, -1.4)) return fail(`return arrival wrong: ${D.state().region} ${JSON.stringify(p && p.pos)}`);

// The player is controllable after arrival: held move input moves the rat.
const y0 = p.pos[0];
D.input('move', [0, 1]);
await window.__sim.waitSim(0.5); // P2-122: half a second of sim with move held, not wall time
D.input('move', [0, 0]);
const p2 = D.state().player;
if (Math.hypot(p2.pos[0] - p.pos[0], p2.pos[2] - p.pos[2]) < 0.05) return fail(`player did not move after arriving (x ${y0})`);

// Preload then sweep.
await D.region('preload', { id: 'test_street' });
let res = D.region('memory').regions.slice().sort();
log.push(`after preload ${res.join('+')}`);
if (res.join() !== 'test_room,test_street') return fail(`preload should make test_street resident: ${res}`);
D.region('needed', { ids: [] });
res = D.region('memory').regions;
if (res.join() !== 'test_room') return fail(`needed [] should sweep the preloaded region: ${res}`);

// Baseline then ten round trips, half of them with the target preloaded.
await D.loadRegion('test_room', { time: 'night', weather: 'clear' });
for (let i = 0; i < 2; i++) {
  await D.region('travel', { via: 'door_course' });
  await D.region('travel', { via: 'door_room' });
}
const base = await mem();
if (base.liveGeometries < 1) return fail('geometry registry is off (liveGeometries < 1), the leak check would be blind');
log.push(`baseline ${KEYS.map((k) => `${k}=${base[k]}`).join(' ')}`);
for (let i = 1; i <= 10; i++) {
  if (i % 2 === 0) await D.region('preload', { id: 'test_course' });
  const t = await D.region('travel', { via: 'door_course' });
  if (!t) return fail(`round trip ${i}: travel out failed`);
  const b = await D.region('travel', { via: 'door_room' });
  if (!b) return fail(`round trip ${i}: travel back failed`);
  const m = await mem();
  for (const k of KEYS) if (m[k] !== base[k]) return fail(`round trip ${i}: ${k} ${base[k]} -> ${m[k]} (leak)`);
  if (m.regions.length !== 1) return fail(`round trip ${i}: resident regions ${m.regions}`);
}
log.push('10 round trips: memory back to baseline');

// ---- den.kitchen_pipe <-> ramen_kitchen.floor_drain (P2-014): both ways, arriving on the link anchor of the other side, no memory growth.
await D.loadRegion('den', { time: 'night', weather: 'clear' });
await frames(5);
const dl = D.region('links').map((l) => `${l.via}>${l.to}`);
log.push(`den links ${dl.join(',')}`);
if (!dl.includes('kitchen_pipe>ramen_kitchen')) return fail(`the den has no kitchen_pipe link: ${dl}`);
const up = await D.region('travel', { via: 'kitchen_pipe' });
log.push(`den to kitchen ${JSON.stringify(up)}`);
if (!up || up.to !== 'ramen_kitchen' || up.spawn !== 'floor_drain') return fail(`bad travel up ${JSON.stringify(up)}`);
await frames(5);
let kp = D.state().player;
const drain = D.region('anchorPos', { name: 'floor_drain' });
if (D.state().region !== 'ramen_kitchen' || !kp || !near(kp.pos, drain[0], drain[2], 0.25)) return fail(`kitchen arrival wrong: ${D.state().region} ${JSON.stringify(kp && kp.pos)} vs ${JSON.stringify(drain)}`);
const down = await D.region('travel', { via: 'floor_drain' });
log.push(`kitchen to den ${JSON.stringify(down)}`);
if (!down || down.to !== 'den' || down.spawn !== 'kitchen_pipe') return fail(`bad travel down ${JSON.stringify(down)}`);
await frames(5);
kp = D.state().player;
const pipe = D.region('anchorPos', { name: 'kitchen_pipe' });
if (D.state().region !== 'den' || !kp || !near(kp.pos, pipe[0], pipe[2], 0.25)) return fail(`den arrival wrong: ${D.state().region} ${JSON.stringify(kp && kp.pos)} vs ${JSON.stringify(pipe)}`);
for (let i = 0; i < 2; i++) {
  await D.region('travel', { via: 'kitchen_pipe' });
  await D.region('travel', { via: 'floor_drain' });
}
const kbase = await mem();
log.push(`kitchen baseline ${KEYS.map((k) => `${k}=${kbase[k]}`).join(' ')}`);
for (let i = 1; i <= 6; i++) {
  if (!(await D.region('travel', { via: 'kitchen_pipe' }))) return fail(`kitchen trip ${i}: travel up failed`);
  if (!(await D.region('travel', { via: 'floor_drain' }))) return fail(`kitchen trip ${i}: travel down failed`);
  const m = await mem();
  for (const k of KEYS) if (m[k] !== kbase[k]) return fail(`kitchen trip ${i}: ${k} ${kbase[k]} -> ${m[k]} (leak)`);
  if (m.regions.length !== 1) return fail(`kitchen trip ${i}: resident regions ${m.regions}`);
}
log.push('6 den <> kitchen round trips: memory back to baseline');
return { ok: true, log, baseline: base };
