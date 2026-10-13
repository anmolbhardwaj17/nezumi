// Den stills (P1-007). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the real follow
// camera at rat height, rat in frame) and takes a shot. Config: window.__denShots = { prefix: 'den_night', only: [names], high: true }.
// Timing (P2-122): waits are sim time, render frames or game conditions (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const info0 = D.region('denInfo') || {};
const auto = info0.era === 'past' ? 'den_past' : info0.time === 'day' ? 'den_day' : info0.weather === 'rain' || info0.weather === 'storm' ? 'den_rain' : 'den_night';
const cfg = Object.assign({ prefix: auto, only: null, high: true }, window.__denShots || {});
const P = Math.PI;
const views = [
  { name: 'spawn', feet: [-2.3, 0, 0.95], yaw: P / 2, pitch: 0.2 },
  { name: 'ladder', feet: [-2.01, 0, -0.85], yaw: P, pitch: 0.34 },
  { name: 'chest', feet: [-1.45, 0, 1.285], yaw: P / 2, pitch: 0.2 },
  { name: 'stove', feet: [-0.25, 0, -0.75], yaw: P, pitch: 0.3 },
  { name: 'bridge', feet: [-0.1, 0, -0.1], yaw: 1.19, pitch: 0.22 },
  // P2-066: the east room moved 1.8 m east (the drain is 2.2 m wide); a ninth view looks along the pipe over it.
  { name: 'tetsu', feet: [2.95, 0, 0.85], yaw: 1.08, pitch: 0.28 },
  { name: 'hatch', feet: [3.4, 0, -0.3], yaw: P / 2, pitch: 0.22 },
  { name: 'bench', feet: [3.65, 0, -0.85], yaw: P, pitch: 0.34 },
  { name: 'drain', feet: [0.2, 0, -0.75], yaw: 1.85, pitch: 0.3 },
];
// P2-114 opening probe: the drawn rat's screen height as a share of the frame (`ratDrawn`: the posed fur and eyes, the
// tail excluded; attempt 1 measured the 12 x 23 cm proxy box, which doubles the height from a high camera), no drawn mesh
// between the camera and the rat's head or back, and the highest drawn point of Haru's nest under the rat's back.
function openingProbe(D) {
  const r = D.region('ratDrawn');
  const pts = D.region('ratPoints');
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const nest = (D.region('denInfo') || {}).haruNest;
  let rim = { top: -Infinity };
  for (let k = 0; nest && k <= 10; k++) {
    const t = D.region('drawnTop', { x: nest.x, z: nest.z, r: 0.04 + (nest.radius - 0.02) * (k / 10), n: 48 });
    if (t.top > rim.top) rim = t;
  }
  const frac = r ? (r.y1 - r.y0) / r.h : 0;
  const problems = [];
  if (!r || !r.visible || r.x0 < 0 || r.y0 < 0 || r.x1 > r.w || r.y1 > r.h) problems.push(`the rat is not fully on screen (${JSON.stringify(r)})`);
  if (head.blocked) problems.push(`a mesh (${head.by}) sits between the camera and the rat's head`);
  if (back.blocked) problems.push(`a mesh (${back.by}) sits between the camera and the rat's back`);
  if (!nest) problems.push('no haruNest in denInfo');
  else if (!(rim.top < pts.back[1] - 0.01)) problems.push(`the nest top ${rim.top} m (${rim.by} at ${rim.at}) is not 1 cm under the rat's back ${pts.back[1]} m`);
  const line = `opening: drawn rat ${(frac * 100).toFixed(1)}% of the frame height (${Math.round(r ? r.y1 - r.y0 : 0)} px), head ${head.blocked ? 'blocked' : 'clear'}, back ${back.blocked ? 'blocked' : 'clear'}, nest top ${rim.top} m vs back ${pts.back[1]} m`;
  return { frac, problems, line };
}
const log = [];
try {
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  for (const v of views) {
    if (cfg.only && !cfg.only.includes(v.name)) continue;
    // The spawn view is the real thing: respawn on the anchor (its own framing) and let the follow camera settle.
    const info = v.name === 'spawn' ? (D.respawn('spawn_nest'), await S.waitSim(1.2), D.region('cameraInfo')) : D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    await S.waitSim(0.5);
    if (info && info.clear === false) log.push(`${v.name}: camera not clear`);
    if (v.name === 'spawn') {
      // The rat must be fully on screen and nothing drawn may sit between the camera and its centre (P2-002).
      const r = D.region('ratScreen');
      const ray = D.region('ratRay');
      const onScreen = r && r.visible && r.x0 >= 0 && r.y0 >= 0 && r.x1 <= r.w && r.y1 <= r.h;
      log.push(`spawn: ratScreen ${r ? [r.x0, r.y0, r.x1, r.y1].map(Math.round).join(',') : 'none'} ray ${JSON.stringify(ray)}`);
      if (!onScreen) throw new Error(`spawn: the rat is not fully on screen (${JSON.stringify(r)})`);
      if (!ray || ray.blocked) throw new Error(`spawn: the camera ray to the rat is blocked by ${ray && ray.by} at ${ray && ray.hitDist} m of ${ray && ray.dist} m`);
      const o = openingProbe(D);
      log.push(o.line);
      if (o.frac < 0.15 || o.frac > 0.25) o.problems.push(`the rat is ${(o.frac * 100).toFixed(1)}% of the frame height (want 15 to 25%)`);
      if (o.problems.length > 0) throw new Error(`spawn: ${o.problems.join('; ')}`);
    }
    await S.shot(`${cfg.prefix}_${v.name}`);
  }
  if (cfg.high) {
    D.setCamera('overview');
    await S.waitSim(0.5);
    await S.shot(`${cfg.prefix}_high`);
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
