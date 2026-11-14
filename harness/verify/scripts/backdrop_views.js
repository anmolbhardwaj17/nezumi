// P7-252 backdrop views: every far backdrop the player looks at, shot at the game camera (cameraPlace: the real follow
// camera at rat height). Shots bd_<view>_<pose>. Page-side script (the body of an async function).
// Filter with ?bdviews=a,b (a view id or its prefix). Data: none (the poses are here, they are the before and after set).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const only = (new URLSearchParams(location.search).get('bdviews') || '').split(',').filter(Boolean);
const want = (name) => !only.length || only.some((o) => name === o || name.startsWith(o));
const grounded = () => D.state().player && D.state().player.grounded;
const E = Math.PI / 2;
const W = -Math.PI / 2;
const SG_POSES = [
  { id: 'east_far', feet: [30.5, 0, 0.4], yaw: E, pitch: 0.14 },
  { id: 'east_near', feet: [38.2, 0, -0.5], yaw: E, pitch: 0.1 },
  { id: 'east_side', feet: [37.0, 0, 2.6], yaw: E - 0.45, pitch: 0.16 },
  { id: 'west_far', feet: [9.5, 0, 0.3], yaw: W, pitch: 0.14 },
  { id: 'west_near', feet: [2.0, 0, -0.5], yaw: W, pitch: 0.1 },
  { id: 'west_side', feet: [3.0, 0, -2.4], yaw: W - 0.45, pitch: 0.16 },
];
// The rooftops (P7-252 second part): the opening's end pose over the harbour (CH1_intro_s1's camera), rat height views
// west, south and east, and a high overview of the city ring.
const RT_POSES = [
  { id: 'harbour', feet: [30.6, 0.5, 0.15], yaw: E, pitch: 0.1, camera: { pos: [30.2, 1.16, 1.1], target: [30.95, 1.0, -1.8] } },
  { id: 'harbour_wide', feet: [30.6, 0.5, 0.15], yaw: E, pitch: 0.1, camera: { pos: [25.6, 4.8, 1.0], target: [34.5, 2.2, -6.0] } },
  { id: 'north_west', feet: [8.0, 0, 1.0], yaw: 0, pitch: 0.12, camera: { pos: [8.0, 2.4, 0.6], target: [-20, -3, -60] } },
  // P7-261: high views over the land rows of the city ring (blocks, roof clutter, neon, billboards, the hills).
  { id: 'city_west', feet: [4.0, 0, 7.0], yaw: W, pitch: 0.1, camera: { pos: [10.0, 9.0, 7.0], target: [-60, 0, -8] } },
  { id: 'city_south', feet: [20.5, 0, 12.0], yaw: 0, pitch: 0.1, camera: { pos: [14.0, 9.0, 12.0], target: [-10, 0, 80] } },
  { id: 'city_east', feet: [34.0, 0, 7.0], yaw: E, pitch: 0.1, camera: { pos: [24.0, 9.0, 8.0], target: [100, 0, 40] } },
];
const VIEWS = [
  { id: 'sg_night_rain', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, poses: SG_POSES },
  { id: 'sg_night_clear', region: 'shotengai', variant: { time: 'night', weather: 'clear' }, poses: SG_POSES.filter((p) => p.id.endsWith('_far')) },
  { id: 'sg_dawn', region: 'shotengai', variant: { time: 'dawn', weather: 'clear' }, poses: SG_POSES.filter((p) => !p.id.endsWith('_side')) },
  { id: 'sg_day', region: 'shotengai', variant: { time: 'day', weather: 'clear' }, poses: SG_POSES.filter((p) => !p.id.endsWith('_side')) },
  { id: 'rt_night_rain', region: 'rooftops', variant: { time: 'night', weather: 'rain' }, poses: RT_POSES },
  { id: 'rt_dusk', region: 'rooftops', variant: { time: 'dusk', weather: 'clear' }, poses: RT_POSES },
  { id: 'rt_day', region: 'rooftops', variant: { time: 'day', weather: 'clear' }, poses: RT_POSES },
  { id: 'rt_fog', region: 'rooftops', variant: { time: 'night', weather: 'fog' }, poses: RT_POSES.filter((p) => p.id === 'harbour') },
  { id: 'koban', region: 'koban', variant: { time: 'night', weather: 'rain' }, poses: [{ id: 'window', feet: [3.0, 0, 1.0], yaw: Math.PI, pitch: 0.2, camera: { pos: [3.0, 1.15, 2.4], target: [3.0, 1.45, 0] } }] },
  { id: 'kujo', region: 'kujo_facility', variant: { time: 'night', weather: 'clear' }, poses: [{ id: 'yard', feet: [17.2, 0, 20.9], yaw: 0, pitch: 0.12 }] },
];

async function load(region, variant) {
  await D.loadRegion(region, variant);
  await S.until(`region ${region}`, () => D.state().region === region && (!D.state().player || grounded()), 15);
  await S.waitSim(1.0);
}

try {
  let n = 0;
  for (const v of VIEWS.filter((x) => want(x.id))) {
    await load(v.region, v.variant);
    for (const p of v.poses) {
      if (!D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch })) return { ok: false, reason: `${v.id}_${p.id}: cameraPlace failed`, log };
      await S.waitSim(0.8);
      // A still whose backdrop the follow camera cannot frame (the koban window over the desks) takes a fixed camera.
      if (p.camera) {
        D.setCamera(p.camera);
        await S.waitSim(0.3);
      }
      D.hud(false);
      await S.frames(3);
      await window.__shot(`bd_${v.id}_${p.id}`);
      n++;
    }
    const info = D.region('gpuTextures');
    if (info) note(`${v.id}: textures ${JSON.stringify(info).slice(0, 160)}`);
  }
  note(`${n} shots`);
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
