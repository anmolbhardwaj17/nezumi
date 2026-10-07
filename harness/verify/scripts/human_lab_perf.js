// human_lab_perf (P2-036): six smooth humans walking at devicePixelRatio 2, medium quality. Budget per human (draw calls,
// triangles) from region('humanInfo'), and a 60 fps check on the real GPU (not judged under software GL).
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = (cmd, args) => D.region(cmd, args);
const frames = (n) => new Promise((resolve) => { let i = 0; const f = () => (++i >= n ? resolve() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const problems = [];
const log = [];
try {
  if (window.devicePixelRatio !== 2) problems.push(`devicePixelRatio is ${window.devicePixelRatio}`);
  await R('humanLineup', { view: 'rat', pose: 'walk', steps: 20, hold: false });
  await frames(30);
  const info = await R('humanInfo');
  let worst = 0;
  for (const h of info.humans) {
    worst = Math.max(worst, h.measured.triangles);
    log.push(`${h.variant}: ${h.measured.drawCalls} calls, ${h.measured.triangles} triangles`);
    if (h.measured.drawCalls > 3) problems.push(`${h.variant}: ${h.measured.drawCalls} draw calls (max 3)`);
    if (h.measured.triangles > 25000) problems.push(`${h.variant}: ${h.measured.triangles} triangles (max 25000)`);
  }
  const perf = await D.perf(3000);
  log.push(`six humans walking, DPR 2, medium: ${Math.round(perf.avgFps)} fps (min ${Math.round(perf.minFps ?? 0)}), ${perf.drawCalls} draw calls, ${perf.triangles} triangles, worst human ${worst} triangles`);
  if (!perf.software && perf.avgFps < 55) problems.push(`six humans ran at ${Math.round(perf.avgFps)} fps at DPR 2 (want 55 or more, the display limit is 60)`);
  await window.__shot('human_six_walking_dpr2');
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
