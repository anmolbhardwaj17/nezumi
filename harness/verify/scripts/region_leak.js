// Region streaming leak check (P1-006). Page-side: the body of an async function. Uses window.__nezumi only.
// Loads a cycle of regions many times and asserts that GPU geometries and textures (renderer.info.memory), shader
// programs, Rapier colliders and worlds, ref-counted registry textures and resident regions all return to the baseline.
// The ids come from window.__regionLeak.ids (set by the scenario with an eval step). P1-007 reruns it with the den by
// changing 'test_room' to 'den' in the scenario; the first id is the "home" the cycle returns to.
const D = window.__nezumi.debug;
const cfg = Object.assign({ ids: ['test_room', 'test_course', 'test_street'], cycles: 10, variant: { time: 'night', weather: 'rain' } }, window.__regionLeak || {});
const frames = (n) =>
  new Promise((resolve) => {
    let i = 0;
    const f = () => (++i >= n ? resolve() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
const KEYS = ['geometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'registryTextures'];
const log = [];
const snap = async () => {
  await frames(4); // let a few frames render so renderer.info counts what is really uploaded
  return D.region('memory');
};
const fmt = (m) => KEYS.map((k) => `${k}=${m[k]}`).join(' ') + ` regions=${m.regions.join('+')}`;

const home = cfg.ids[0];
const cycle = async () => {
  for (const id of cfg.ids) {
    await D.loadRegion(id, cfg.variant);
    await frames(3);
  }
  await D.loadRegion(home, cfg.variant);
  return snap();
};

await cycle(); // warm up: shader programs, environment maps and file textures are created once and cached
const baseline = await cycle();
log.push(`baseline ${fmt(baseline)}`);
if (baseline.regions.length !== 1) return { ok: false, reason: `expected only the home region resident, got ${baseline.regions.join(',')}`, log };

const series = [];
for (let c = 1; c <= cfg.cycles; c++) {
  const m = await cycle();
  series.push(m);
  log.push(`cycle ${c} ${fmt(m)}`);
  for (const k of KEYS) {
    if (m[k] !== baseline[k]) return { ok: false, reason: `cycle ${c}: ${k} ${baseline[k]} -> ${m[k]} (leak)`, log, baseline, last: m };
  }
  if (m.regions.length !== 1) return { ok: false, reason: `cycle ${c}: resident regions ${m.regions.join(',')}`, log };
}
if (baseline.colliders < 1) return { ok: false, reason: 'home region has no colliders, nothing was checked', log };
if (baseline.registryFileTextures < 1) log.push('note: no file backed texture was resident in the home region');
return { ok: true, log, baseline, last: series[series.length - 1], fileTextures: baseline.registryFileTextures };
