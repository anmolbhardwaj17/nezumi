// P2B-024 light shafts and dust motes. Page-side script (the body of an async function), scenarios `volumes` (Medium),
// `volumes_high` and `volumes_low` (shots `vol_<view>`, `vol_<view>_high`, `vol_<view>_low`). For each view: load the region in its variant, place the rat with cameraPlace (the real follow camera at
// rat height), hold one sim step and shoot it twice: `<name>` with the volumes and `<name>__off` with them pinned off
// (`region('volumes', {on: false})`), so the difference is the shafts and motes alone (`volumecheck.mjs --shots` reads the
// pairs: mean luminance rise at most 0.03). Per view it logs what drew (`region('volumes')`) and the light gem at the rat
// with the volumes on and off (render only: it must not move). Also checks the per preset mote counts and Low.
// `?volviews=a,b` limits the views (by name without the `vol_` prefix).
const D = window.__nezumi.debug;
const S = window.__sim;
const q = new URLSearchParams(location.search).get('quality') || 'medium';
const only = (new URLSearchParams(location.search).get('volviews') || '').split(',').filter(Boolean);
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const grounded = () => D.state().player && D.state().player.grounded;
const NIGHT_CLEAR = { time: 'night', weather: 'clear' };
const P = Math.PI;

// Rat height views (feet, the rat's yaw, the camera pitch; camYaw turns the camera round the rat).
const VIEWS = [
  // The den: the grate's moonlight shaft down onto the floor in front of Tetsu's mat, from the clan row side.
  { name: 'den_grate', region: 'den', variant: NIGHT_CLEAR, feet: [3.8, 0, 0.1], yaw: 0.1, pitch: 0.02 },
  // The den: the hatch lamp's cone over the threshold.
  { name: 'den_hatch', region: 'den', variant: NIGHT_CLEAR, feet: [3.9, 0, -0.55], yaw: 1.35, pitch: 0.1 },
  // The kitchen: the window shaft slanting down from the window over the sink toward the dining room door, from the side.
  { name: 'kitchen_window', region: 'ramen_kitchen', variant: { time: 'night', weather: 'rain' }, feet: [-0.5, 0, -0.6], yaw: -P / 2 - 0.25, pitch: -0.05 },
  // The kitchen: the amber fan out of the fridge slot along the floor.
  { name: 'kitchen_fridge', region: 'ramen_kitchen', variant: { time: 'night', weather: 'rain' }, feet: [1.1, 0, -0.35], yaw: 2.2, pitch: 0.12 },
  // The arcade at dawn: the sun shafts through the south roof glass onto the north row, from the floor by the north row.
  { name: 'sg_dawn_roof', region: 'shotengai', variant: { time: 'dawn', weather: 'clear' }, feet: [7.6, 0, -2.0], yaw: 2.3, pitch: -0.34 },
  // The arcade at night: a sodium pendant's cone down onto the tile (M04's night rain).
  { name: 'sg_night_lamp', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [16.5, 0, 1.25], yaw: -P / 2, pitch: 0.0 },
  // The back alley: the sodium lamp's cone over the kitchen back door (M05's heavy rain).
  // The arcade in heavy rain (M09): the bicycle patrol's headlight shaft while he rides at the rat (a staged spawn, as
  // shotengai_bike_patrol does), the rat beside the lane facing the way he comes.
  { name: 'sg_bike_headlight', region: 'shotengai', variant: { time: 'night', weather: 'heavy_rain' }, feet: [9.2, 0, -1.0], yaw: 0.1, pitch: 0.1, bike: true, bikeAt: 7.3 },
  { name: 'alley_door_lamp', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [6.4, 0, -0.2], yaw: -P / 2 - 0.35, pitch: 0.05 },
];

let loaded = '';
// Worst cases for the 0.03 mean cap (`?volstress=1`): the camera standing in a shaft, looking up or along it.
const STRESS = [
  { name: 'stress_sg_under_lamp', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [15.4, 0, 0.9], yaw: -P / 2, pitch: -0.3 },
  { name: 'stress_sg_lamp_backdrop', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [7.0, 0, 0.6], yaw: -P / 2, pitch: -0.1 },
  { name: 'stress_den_in_grate', region: 'den', variant: NIGHT_CLEAR, feet: [3.9, 0, 0.55], yaw: 0.2, pitch: -0.25 },
  { name: 'stress_kitchen_in_window', region: 'ramen_kitchen', variant: { time: 'night', weather: 'rain' }, feet: [-1.9, 0, -0.2], yaw: P, pitch: -0.2 },
  { name: 'stress_alley_under_lamp', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [5.1, 0, -0.55], yaw: P / 2, pitch: -0.2 },
  { name: 'stress_sg_dawn_up', region: 'shotengai', variant: { time: 'dawn', weather: 'clear' }, feet: [9.0, 0, 0.0], yaw: -2.6, pitch: -0.35 },
];
if (new URLSearchParams(location.search).get('volstress') === '1') VIEWS.push(...STRESS);
async function shoot(v) {
  // Medium is the plain name; other presets carry theirs (the scenarios run in parallel and must not share a file).
  const name = `vol_${v.name}${q === 'medium' ? '' : `_${q}`}`;
  const key = `${v.region}:${JSON.stringify(v.variant)}`;
  if (loaded !== key || D.state().region !== v.region) {
    loaded = key;
    await D.loadRegion(v.region, v.variant);
    await S.until(`${v.region} loaded`, () => D.state().region === v.region && grounded(), 20);
  }
  if (v.bike) {
    const lane = [];
    for (let i = 0; i < 64; i++) {
      if (!D.region('anchorPos', { name: `bike_lane_${i}` })) break;
      lane.push(`bike_lane_${i}`);
    }
    if (lane.length < 4) throw new Error('no bike lane anchors');
    if (!D.region('aiSpawn', { spec: { id: 'vol_bike', archetype: 'officer', bike: { lane, period: 60, offset: 0.5 } } })) throw new Error('the bike did not spawn');
    const officer = () => {
      const g = D.region('aiState', { id: 'vol_bike' });
      return Array.isArray(g) ? g[0] : undefined;
    };
    D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.15 });
    await S.until('the bike riding into view', () => {
      const g = officer();
      return g && !g.away && g.pos[0] > v.bikeAt;
    }, 30);
    note(`bike at ${JSON.stringify(officer().pos.map((n) => Math.round(n * 100) / 100))}`);
  }
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.15, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}), ...(v.arm !== undefined ? { arm: v.arm } : {}) })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(v.bike ? 0.1 : 0.8);
  D.hud(false);
  await S.frames(2);
  const held = await S.holdNow();
  try {
    D.region('volumes', { on: null });
    await S.frames(2);
    const info = D.region('volumes', {});
    const pos = D.state().player.pos;
    const gemOn = D.region('lightAt', { pos });
    await window.__shot(name);
    D.region('volumes', { on: false });
    await S.frames(2);
    const gemOff = D.region('lightAt', { pos });
    await window.__shot(`${name}__off`);
    D.region('volumes', { on: null });
    await S.frames(1);
    const g = (x) => (x && typeof x === 'object' ? x.level ?? x.light ?? x.value ?? JSON.stringify(x) : x);
    note(`${name}: drew ${info.drawn.join(',') || 'none'} (${info.active} of ${info.candidates}), estimate ${info.estimate} scale ${info.scale}, motes ${info.motes.drawn}/${info.motes.cap}, calls ${info.drawCalls}, gem on ${JSON.stringify(g(gemOn))} off ${JSON.stringify(g(gemOff))}`);
    return { name, info, gemOn: g(gemOn), gemOff: g(gemOff) };
  } finally {
    if (held) D.region('simHold', { release: true });
  }
}

try {
  // Look iteration only (`?voltune=strength,moteGain`): factors on every volume; never in the scenario.
  const tune = (new URLSearchParams(location.search).get('voltune') || '').split(',').map(Number);
  if (tune.length === 2 && tune.every((n) => Number.isFinite(n))) D.region('volumes', { tune: { strength: tune[0], moteGain: tune[1] } });
  const results = [];
  for (const v of VIEWS) {
    if (only.length && !only.includes(v.name)) continue;
    results.push(await shoot(v));
  }
  const want = { low: 0, medium: 120, high: 300 }[q];
  for (const r of results) {
    if (r.info.motes.drawn > want) return fail(`${r.name}: ${r.info.motes.drawn} motes drawn on ${q} (cap ${want})`);
    // P7-182: Low draws the shafts too (the same light as Medium), only no motes.
    if (r.info.active === 0) return fail(`${r.name}: no volume drawn`);
    if (q === 'low' && r.info.motes.drawn > 0) return fail(`${r.name}: Low drew motes`);
    if (r.info.drawCalls > 6) return fail(`${r.name}: ${r.info.drawCalls} added draw calls`);
    if (JSON.stringify(r.gemOn) !== JSON.stringify(r.gemOff)) return fail(`${r.name}: the light gem moved with the volumes (${JSON.stringify(r.gemOn)} vs ${JSON.stringify(r.gemOff)})`);
  }
  return { ok: true, log, summary: { quality: q, views: results.map((r) => ({ name: r.name, drawn: r.info.drawn, motes: r.info.motes, drawCalls: r.info.drawCalls, gem: r.gemOn })) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
