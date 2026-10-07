// Den stills (P1-007). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the real follow
// camera at rat height, rat in frame) and takes a shot. Config: window.__denShots = { prefix: 'den_night', only: [names], high: true }.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const info0 = D.region('denInfo') || {};
const auto = info0.era === 'past' ? 'den_past' : info0.time === 'day' ? 'den_day' : info0.weather === 'rain' || info0.weather === 'storm' ? 'den_rain' : 'den_night';
const cfg = Object.assign({ prefix: auto, only: null, high: true }, window.__denShots || {});
const P = Math.PI;
const views = [
  { name: 'spawn', feet: [-2.3, 0, 0.95], yaw: P / 2, pitch: 0.2 },
  { name: 'ladder', feet: [-1.95, 0, -0.85], yaw: P, pitch: 0.34 },
  { name: 'chest', feet: [-1.45, 0, 1.285], yaw: P / 2, pitch: 0.2 },
  { name: 'stove', feet: [-0.25, 0, -0.75], yaw: P, pitch: 0.3 },
  { name: 'bridge', feet: [-0.1, 0, -0.1], yaw: 1.19, pitch: 0.22 },
  { name: 'tetsu', feet: [1.15, 0, 0.85], yaw: 1.08, pitch: 0.28 },
  { name: 'hatch', feet: [1.6, 0, -0.3], yaw: P / 2, pitch: 0.22 },
  { name: 'bench', feet: [1.85, 0, -0.85], yaw: P, pitch: 0.34 },
];
const log = [];
try {
  for (let i = 0; i < 80 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
  for (const v of views) {
    if (cfg.only && !cfg.only.includes(v.name)) continue;
    const info = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    await sleep(500);
    if (info && info.clear === false) log.push(`${v.name}: camera not clear`);
    await window.__shot(`${cfg.prefix}_${v.name}`);
  }
  if (cfg.high) {
    D.setCamera('overview');
    await sleep(500);
    await window.__shot(`${cfg.prefix}_high`);
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
