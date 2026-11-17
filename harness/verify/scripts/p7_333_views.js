// P7-333 floor gloss views: the two shots Anmol named ("beat pipe 1"): the den channel pipe (camera_channel's campipe_*_1,
// den night rain) and the back alley route B gas pipe (ba_route_b_pipe, night heavy rain flood), at the same poses, with
// each pose's floor census in the log. Page-side script (async function body), run with
//   shoot.mjs --script harness/verify/scripts/p7_333_views.js --url "index.html?debug=1&p7333=before"
// Shots p7_333_<prefix>_<pose>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const q = new URLSearchParams(location.search);
const prefix = q.get('p7333') || 'now';
const P = Math.PI;
const POSES = [
  { id: 'campipe', region: 'den', variant: { time: 'night', weather: 'rain' }, feet: [0.65, -0.1, -1.15], yaw: P, pitch: 0.16 },
  { id: 'den_stove', region: 'den', variant: { time: 'night', weather: 'rain' }, feet: [-0.25, 0, -0.75], yaw: P, pitch: 0.3 },
  { id: 'ba_pipe', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [2.6, 0.205, 1.42], yaw: P / 2, pitch: 0.16 },
  { id: 'ba_rain_floor', region: 'back_alley', variant: { time: 'night', weather: 'rain' }, feet: [2.6, 0.205, 1.42], yaw: P / 2, pitch: 0.16 },
];
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  let loaded = '';
  for (const p of POSES) {
    const key = `${p.region}/${p.variant.time}/${p.variant.weather}`;
    if (key !== loaded) {
      await D.loadRegion(p.region, p.variant);
      await S.until(`region ${p.region}`, () => D.state().region === p.region && D.state().player && D.state().player.grounded, 25).catch(() => null);
      D.region('aiCones', { on: false });
      await S.waitSim(1.0);
      loaded = key;
    }
    D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch });
    D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch });
    await S.waitSim(0.8);
    D.hud(false);
    await S.frames(3);
    const c = await D.region('floorCensus', {});
    for (const r of (c ? c.rows : []).filter((x) => x.share >= 0.05).slice(0, 4)) {
      log.push(`${p.id} ${Math.round(r.share * 100)}% ${r.map || r.color} rough ${r.roughness} dry ${r.roughDry} mirror ${r.roughMirror} env ${r.envMap ? r.envMapIntensity : '-'} sheen ${r.sheenDry}/${r.sheenMirror}`);
    }
    await window.__shot(`p7_333_${prefix}_${p.id}`);
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
