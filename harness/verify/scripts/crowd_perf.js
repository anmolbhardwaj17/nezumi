// crowd_perf (P4-013): eight pedestrians plus one guard on test_street at medium, devicePixelRatio 2: draw calls under 250
// (drawStats over every pass, and D.perf) and 45 fps or more on the real GPU (not judged under software GL). Staging only:
// region('crowd', {op: 'spawn'}) with four lanes across the street in front of the rat (two each way) and region('aiSpawn').
const D = window.__nezumi.debug;
const R = (cmd, args) => D.region(cmd, args);
const frames = (n) => new Promise((resolve) => { let i = 0; const f = () => (++i >= n ? resolve() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const problems = [];
const log = [];
let metrics = {};
try {
  if (window.devicePixelRatio !== 2) problems.push(`devicePixelRatio is ${window.devicePixelRatio}`);
  const lane = (id, z, east) => ({ id, points: east ? [[-5.7, 0, z], [5.7, 0, z]] : [[5.7, 0, z], [-5.7, 0, z]] });
  const ids = R('crowd', { op: 'spawn', count: 8, seed: 'crowd_perf', lanes: [lane('a', -1.4, true), lane('b', -0.7, false), lane('c', 1.5, true), lane('d', 2.3, false)] }).ids;
  if (!ids || ids.length !== 8) problems.push(`spawned ${JSON.stringify(ids)}, not eight`);
  if (!R('aiSpawn', { spec: { id: 'officer', archetype: 'officer', route: ['puddle', 'machine'] } })) problems.push('the officer did not spawn');
  await frames(90);
  const shown = R('crowd').walkers.filter((w) => !w.away).length;
  const ds = R('drawStats');
  const perf = await D.perf(3000);
  metrics = { crowdFps: Math.round(perf.avgFps * 10) / 10, crowdCalls: perf.drawCalls, crowdTriangles: perf.triangles, crowdWalking: shown };
  log.push(`eight pedestrians (${shown} on the street now) and an officer on test_street, medium, DPR 2: ${Math.round(perf.avgFps * 10) / 10} fps (min ${Math.round(perf.minFps ?? 0)}), ${perf.drawCalls} draw calls, ${perf.triangles} triangles; drawStats ${JSON.stringify(ds)}`);
  if (perf.drawCalls >= 250) problems.push(`${perf.drawCalls} draw calls (limit 250)`);
  if (!perf.software && perf.avgFps < 45) problems.push(`${Math.round(perf.avgFps)} fps (want 45 or more)`);
  await window.__shot('crowd_perf_test_street');
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log, metrics, summary: log.join(' | ') };
