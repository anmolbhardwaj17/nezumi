// P7-312 the shrine environment rebuild: the same views before and after. Page-side script (async function body), run with
// `shoot.mjs --region inari_shrine --time night --weather fog --script harness/verify/scripts/p7_312_views.js`.
// Each view twice: the real follow camera at the rat (`cameraPlace`) and a rat eye camera (`setCamera` 6 cm over the
// ground, 25 cm ahead of the rat, looking the same way). Shots `p7312_<prefix><view>_game` and `_eye`; the url param
// `p7312=before|after` sets the prefix; `p7312views=gate,fox` shoots a subset. Waits are sim time, shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const prefix = new URLSearchParams(location.search).get('p7312') ? `${new URLSearchParams(location.search).get('p7312')}_` : '';
const VIEWS = [
  { name: 'gate', feet: [4.0, 0.015, 5.0], yaw: P / 2, pitch: 0.16, eyeLook: [1, 0.12, 0] },
  { name: 'tunnel', feet: [8.2, 0.015, 5.0], yaw: P / 2, pitch: 0.12, eyeLook: [1, 0.08, 0] },
  { name: 'fox', feet: [5.05, 0.015, 4.5], yaw: P - 0.25, pitch: 0.0, eyeLook: [0.1, 0.25, -1] },
  { name: 'trees_s', feet: [12.0, 0.015, 1.1], yaw: P + 0.35, pitch: -0.25, eyeLook: [-0.35, 0.55, -1] },
  { name: 'trees_n', feet: [11.5, 0.015, 6.3], yaw: 0.75, pitch: -0.22, eyeLook: [0.7, 0.42, 1] },
];
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'inari_shrine') return { ok: false, reason: 'region is not inari_shrine', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const only = (new URLSearchParams(location.search).get('p7312views') || '').split(',').filter(Boolean);
  for (const v of VIEWS) {
    if (only.length && !only.includes(v.name)) continue;
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    await S.shot(`p7312_${prefix}${v.name}_game`);
    // The rat eye camera stands 25 cm ahead of the rat (out of its head), 6 cm over the ground.
    const L = Math.hypot(v.eyeLook[0], v.eyeLook[2]) || 1;
    const e = [v.feet[0] + (v.eyeLook[0] / L) * 0.25, v.feet[1] + 0.06, v.feet[2] + (v.eyeLook[2] / L) * 0.25];
    D.setCamera({ pos: e, target: [e[0] + v.eyeLook[0], e[1] + v.eyeLook[1], e[2] + v.eyeLook[2]] });
    await S.waitSim(0.2);
    await S.shot(`p7312_${prefix}${v.name}_eye`);
    log.push(`${v.name}: light ${D.state().player.light}`);
  }
  const perf = D.perf ? D.perf() : null;
  if (perf) log.push(`draws ${perf.calls ?? perf.drawCalls} tris ${perf.triangles}`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
