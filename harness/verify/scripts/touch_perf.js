// P7-007: the mobile profile perf pass (scenarios touch_perf_mobile on Low and touch_perf_mobile_medium on Medium): an iPad Air
// class tablet, 1180x820 CSS at DPR 2, Chrome CPU throttling 4x, touch on (the overlay is up while measured). Views: the M01 den
// at the spawn and after a turn, and the shotengai street at night in the rain (the heaviest common street). Each window is
// 4 s of D.perf. The numbers go in the log; touch_perf_mobile fails when the den's mean is under 30 fps.
// This Mac's GPU stands in for the tablet's, so only the CPU side is throttled: the GPU numbers are a floor, not an iPad.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const R = (op, ...a) => window.__realInput(op, ...a);
const views = [];
const fmt = (p) => `${p.avgFps.toFixed(1)} fps, p95 ${p.p95FrameMs.toFixed(1)} ms, cpu p50 ${p.cpuMs ? p.cpuMs.p50.toFixed(1) : '?'} p95 ${p.cpuMs ? p.cpuMs.p95.toFixed(1) : '?'} ms, gpu p50 ${p.gpuMs ? p.gpuMs.p50.toFixed(1) : `? (${p.gpuNote})`} ms, ${p.drawCalls} calls, ${Math.round(p.triangles / 1000)}k tris`;
const measure = async (name) => {
  await S.frames(20);
  const p = await D.perf(4000);
  views.push({ name, avgFps: +p.avgFps.toFixed(1), p95: +p.p95FrameMs.toFixed(1), cpuP50: p.cpuMs ? +p.cpuMs.p50.toFixed(1) : null, cpuP95: p.cpuMs ? +p.cpuMs.p95.toFixed(1) : null, gpuP50: p.gpuMs ? +p.gpuMs.p50.toFixed(1) : null, calls: p.drawCalls });
  note(`${name}: ${fmt(p)}`);
  return p;
};
try {
  const st = D.ui('state');
  note(`profile: ${window.innerWidth}x${window.innerHeight} DPR ${window.devicePixelRatio}, CPU throttle ${window.__cpuThrottle || 1}x, preset ${st.applied && st.applied.quality}`);
  await D.startMission('M01');
  await S.until('Haru on the ground in M01', () => D.state().player && D.state().player.grounded && D.ui('state').screen === 'play', 60, { wallMs: 240000 });
  await S.waitSim(1);
  // A tap: touch is the device, so the overlay is drawn while measured (as on a tablet).
  await R('touchStart', 9, window.innerWidth * 0.7, window.innerHeight * 0.3);
  await R('touchEnd', 9);
  await S.until('the touch overlay', () => D.ui('state').touch.visible, 5, { wallMs: 20000 });
  const den = await measure('den_m01_spawn');
  D.region('cameraPlace', { feet: [0.2, 0, -1.0], yaw: Math.PI * 0.75, pitch: 0.2 });
  await measure('den_m01_room');
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  await S.until('the rat on the shotengai street', () => D.state().player && D.state().player.grounded && !D.ui('state').loading.visible, 60, { wallMs: 240000 });
  await S.waitSim(1);
  await measure('shotengai_night_rain');
  window.__touchPerf = views;
  if (!window.__perfReportOnly && den.avgFps < 30) return fail(`den at ${den.avgFps.toFixed(1)} fps on the mobile profile (want 30 or more)`);
  return { ok: true, log, perfViews: views };
} catch (e) {
  return fail(String((e && e.message) || e));
}
