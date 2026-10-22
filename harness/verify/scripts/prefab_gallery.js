// prefab_gallery (P1-005): every prefab at real scale, rat for scale, draw call budget, scatter. Page-side script
// (async function body). Uses window.__nezumi.debug only; takes the review shots with await window.__shot(name).
// Timing (P2-122): a shot first lets `wait` ms worth of sim pass (the camera move settles), then holds the sim for the
// shot (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 350) => { await S.waitSim(wait / 1000); await S.shot(name); };

try {
  const info = await R('info');
  log.push(`props ${info.props}, prop meshes ${info.propMeshes} (naive ${info.naiveMeshes}), triangles ${info.triangles}, colliders ${info.colliders}`);
  need(info.props >= 40, `only ${info.props} props (need 40)`);
  need(info.propMeshes < info.naiveMeshes, 'batching saved nothing');

  // Real size check: the measured bounds of each slot against the size declared in the library (a table the unit test pins).
  const sizes = Object.fromEntries(info.slots.map((s) => [s.id, s.size]));
  need(sizes.bottle_cap && sizes.bottle_cap[0] < 0.035 && sizes.bottle_cap[1] < 0.01, 'bottle cap is not cap sized');
  need(sizes.can_drink && Math.abs(sizes.can_drink[1] - 0.127) < 0.01, 'can is not 12.7 cm tall');
  need(sizes.shelf_metal && sizes.shelf_metal[1] > 1.7, 'shelf is not human height');

  await R('overview');
  await shot('gallery_overview', 500);
  const perf = await D.perf(1500);
  log.push(`overview perf: ${Math.round(perf.avgFps)} fps, ${perf.drawCalls} draw calls, ${perf.triangles} triangles`);
  // P4-042: back to 150 (P2-064 had raised it to 160 at 154 draws, the sweep then saw 160). The 160 came from batch cells cut
  // at world 0 (the rows straddle x 0 and z 0, so each surface was up to four meshes, each drawn again for shadows) and the
  // throw marker drawn at the origin (no player syncs it here). One 40 m cell from the room's corner: about 108 draws.
  // The batching itself is held by `propMeshes < naiveMeshes` above.
  need(perf.drawCalls <= 150, `draw calls ${perf.drawCalls} (budget 150)`);

  const groups = [
    ['small', 3, 'gallery_small'],
    ['medium', 3, 'gallery_medium'],
    ['large', 3, 'gallery_large'],
  ];
  for (const [row, parts, name] of groups) {
    for (let part = 0; part < parts; part++) {
      const r = await R('frameGroup', { row, parts, part });
      need(r.ok, `frameGroup ${row} ${part}: ${r.error}`);
      await shot(`${name}_${part + 1}`);
    }
  }
  // P2-064: the spoon launcher at real size (a 34 cm serving spoon on a 6 cm block).
  need(sizes.spoon_launcher && Math.abs(sizes.spoon_launcher[2] - 0.356) < 0.01 && Math.abs(sizes.spoon_launcher[1] - 0.13) < 0.005, 'spoon launcher is not 36 cm long and 13 cm tall');
  for (const id of ['bottle_cap', 'can_drink', 'cage_trap', 'pipe_straight', 'bucket', 'umbrella_open', 'thimble', 'sushi_mat', 'shelf_metal', 'stool_round', 'spoon_launcher']) {
    const r = await R('frame', { id });
    need(r.ok, `frame ${id}: ${r.error}`);
    await shot(`gallery_close_${id}`);
  }
  await R('frame', { id: 'crate_beer', view: 'high' });
  await shot('gallery_high_crate_beer');
  await R('scatter');
  await shot('gallery_scatter');

  // Colliders: show them over a few props to compare with the meshes.
  D.colliders(true);
  await R('frameGroup', { ids: ['bucket', 'trash_bag', 'umbrella_open', 'stool_round', 'cage_trap'] });
  await shot('gallery_colliders');
  D.colliders(false);
  await R('overview');

  // Leak check: batches, decals, the prop kit and the rat must all give their GPU resources, textures and colliders back.
  const frames = (n) => new Promise((resolve) => { let i = 0; const f = () => (++i >= n ? resolve() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const variant = { time: 'night', weather: 'clear' };
  const cycle = async () => {
    await D.loadRegion('test_room', variant); await frames(3);
    await D.loadRegion('prefab_gallery', variant); await frames(3);
    await D.loadRegion('test_room', variant); await frames(40);
    return D.region('memory');
  };
  await cycle();
  const base = await cycle();
  let last = base;
  for (let i = 0; i < 4; i++) last = await cycle();
  log.push(`leak baseline textures=${base.textures} registry=${base.registryTextures} colliders=${base.colliders} worlds=${base.physicsWorlds} live geometries=${base.liveGeometries}; after 4 more cycles textures=${last.textures} registry=${last.registryTextures} colliders=${last.colliders} worlds=${last.physicsWorlds} live geometries=${last.liveGeometries}`);
  for (const k of ['liveGeometries', 'textures', 'registryTextures', 'colliders', 'physicsWorlds']) need(last[k] === base[k], `leak: ${k} ${base[k]} -> ${last[k]}`);
  need(base.liveGeometries > 0, 'geometry registry is off (liveGeometries < 1), the leak check would be blind');
  need(last.regions.length === 1, `leak: resident regions ${last.regions.join(',')}`);
  // End on the gallery overview so the perf probe verify --all runs after this script measures the gallery itself.
  await D.loadRegion('prefab_gallery', variant);
  await frames(5);
  await R('overview');
  await frames(30);
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
