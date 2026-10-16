// P2B-032 glare on bright lamps and the dawn sun. Page-side script (the body of an async function), scenarios `glare`
// (High), `glare_medium` and `glare_low` (shots `glare_<view>`, `glare_<view>_medium`, `glare_<view>_low`). For each view:
// load the region in its variant, place the rat with cameraPlace (the real follow camera at rat height, aimed at the
// source), let the occlusion ease settle, hold one sim step and shoot it twice: `<name>` with the glare and `<name>__off`
// with it pinned off (`region('glare', {on: false})`), so the pair differs by the glare alone (`glarecheck.mjs --shots`
// reads the pairs: mean luminance rise at most 0.03). Per view it logs what drew (`region('glare')`: each source's gain and
// its eased occlusion `vis` read back from the GPU) and the light gem with the glare on and off (render only: it must not
// move).
// Checks: the preset's flags (High `full` with ghosts and a streak, up to 3 sources; Medium `soft`, no ghosts, at most 2;
// Low none built and nothing drawn), a source drawn and seen in every open view, the alley lamp behind a shirt on the
// laundry line (`alley_lamp_behind`, 36 cm beside `alley_lamp_open`) hidden (vis under 0.25 where the open pose reads
// over 0.8), and with
// the no flashing setting a steady glare (40 frames of the night pendant while the sim runs: gain x vis varies under 5
// percent of its mean). `?glareviews=a,b` limits the views.
const D = window.__nezumi.debug;
const S = window.__sim;
const q = new URLSearchParams(location.search).get('quality') || 'medium';
const only = (new URLSearchParams(location.search).get('glareviews') || '').split(',').filter(Boolean);
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const grounded = () => D.state().player && D.state().player.grounded;
const r3 = (n) => Math.round(n * 1000) / 1000;

// The door lamp's bulb in the back alley, the sodium pendant at x 15 in the arcade, the sunlit roof pane at x 10 (dawn).
const ALLEY_LAMP = [5.05, 2.41, -1.08];
const SG_LAMP = [15, 4.66, 0.6];
const SG_PANE = [10, 7.61, 2.31];
const aim = (feet, at) => Math.atan2(at[0] - feet[0], at[2] - feet[2]);

// Rat height views: feet, the point the rat (and so the camera) faces, the camera pitch (negative looks up), the source
// that must glare (`expect`), and for the occlusion pair the source that must be hidden (`hidden`).
const VIEWS = [
  // M05's heavy rain: the sodium bulb over the kitchen's back door, from the alley floor 3 m east of the stoop.
  { name: 'alley_lamp', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [7.5, 0, 0.6], at: ALLEY_LAMP, pitch: -0.4, expect: 'alley_door_lamp' },
  // The same lamp from the west end of the alley, under the laundry line: in the open beside a hanging shirt, then 36 cm to
  // the north with the shirt between the camera and the bulb (a held sim step, so the cloth's sway is the same each run).
  { name: 'alley_lamp_open', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [2.0, 0, 0.36], at: ALLEY_LAMP, pitch: -0.45, expect: 'alley_door_lamp' },
  { name: 'alley_lamp_behind', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [2.0, 0, 0.0], at: ALLEY_LAMP, pitch: -0.45, hidden: 'alley_door_lamp' },
  // M04's night rain: a sodium pendant over the arcade, from the floor 6 m to its west, looking up toward its shade.
  { name: 'sg_night_lamp', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [9.0, 0, 1.3], at: SG_LAMP, pitch: -0.6, expect: 'sg_lamp_15' },
  // M06's dawn: from the north row's shutters up through the roof glass, where the low sun's shafts come through the panes.
  { name: 'sg_dawn_roof', region: 'shotengai', variant: { time: 'dawn', weather: 'clear' }, feet: [5.5, 0, -3.2], at: SG_PANE, pitch: -0.7, expect: 'sg_sun_10' },
  // M09's heavy rain: the bicycle patrol riding toward the rat with his headlight on (a staged spawn, as volumes.js does),
  // the rat 3.6 m beside his lane: inside the headlight's glare, outside its light shaft.
  { name: 'sg_bike_headlight', region: 'shotengai', variant: { time: 'night', weather: 'heavy_rain' }, feet: [9.4, 0, -2.2], at: [4.2, 0, 1.4], pitch: 0.05, bike: true, bikeAt: 4.2, expect: 'bike_headlight:glare_bike' },
];

let loaded = '';
async function stage(v) {
  const key = `${v.region}:${JSON.stringify(v.variant)}`;
  if (loaded !== key || D.state().region !== v.region) {
    loaded = key;
    await D.loadRegion(v.region, v.variant);
    await S.until(`${v.region} loaded`, () => D.state().region === v.region && grounded(), 20);
  }
  const yaw = v.yaw ?? aim(v.feet, v.at);
  if (v.bike) {
    const lane = [];
    for (let i = 0; i < 64; i++) {
      if (!D.region('anchorPos', { name: `bike_lane_${i}` })) break;
      lane.push(`bike_lane_${i}`);
    }
    if (lane.length < 4) throw new Error('no bike lane anchors');
    if (!D.region('aiSpawn', { spec: { id: 'glare_bike', archetype: 'officer', bike: { lane, period: 60, offset: 0.5 } } })) throw new Error('the bike did not spawn');
    const officer = () => {
      const g = D.region('aiState', { id: 'glare_bike' });
      return Array.isArray(g) ? g[0] : undefined;
    };
    D.region('cameraPlace', { feet: v.feet, yaw, pitch: v.pitch });
    await S.until('the bike riding into view', () => {
      const g = officer();
      return g && !g.away && g.pos[0] > v.bikeAt;
    }, 30);
    note(`bike at ${JSON.stringify(officer().pos.map(r3))}`);
  }
  if (!D.region('cameraPlace', { feet: v.feet, yaw, pitch: v.pitch })) throw new Error(`${v.name}: cameraPlace failed`);
  await S.waitSim(v.bike ? 0.1 : 0.6);
  D.hud(false);
  await S.frames(2);
}

async function shoot(v) {
  // High is the plain name; other presets carry theirs (the scenarios run in parallel and must not share a file).
  const name = `glare_${v.name}${q === 'high' ? '' : `_${q}`}`;
  await stage(v);
  const held = await S.holdNow();
  try {
    D.region('glare', { on: null });
    // Held frames still run the occlusion pass: let its ease settle on this exact frame.
    await S.frames(8);
    const info = D.region('glare', {});
    const pos = D.state().player.pos;
    const g = (x) => (x && typeof x === 'object' ? x.level ?? x.light ?? x.value ?? JSON.stringify(x) : x);
    const gemOn = g(D.region('lightAt', { pos }));
    await window.__shot(name);
    D.region('glare', { on: false });
    await S.frames(2);
    const gemOff = g(D.region('lightAt', { pos }));
    await window.__shot(`${name}__off`);
    D.region('glare', { on: null });
    await S.frames(1);
    const drawn = info.drawn.map((d) => `${d.id} gain ${d.gain} vis ${d.vis} at ${d.u},${d.v} ${d.dist} m`).join('; ');
    note(`${name}: ${info.mode}, drew ${info.active} of ${info.candidates} (${drawn || 'none'}), estimate ${info.estimate} scale ${info.scale}, gem on ${JSON.stringify(gemOn)} off ${JSON.stringify(gemOff)}`);
    return { name, view: v, info, gemOn, gemOff };
  } finally {
    if (held) D.region('simHold', { release: true });
  }
}

/** With the no flashing setting: 40 frames of a running sim at the night pendant; gain x vis must hold steady. */
async function steady() {
  const v = VIEWS.find((x) => x.name === 'sg_night_lamp');
  D.ui('setting', { path: 'access.lightning', value: false });
  try {
    await stage(v);
    await S.waitSim(1.0);
    const vals = [];
    let calm = false;
    for (let i = 0; i < 40; i++) {
      await S.frames(1);
      const info = D.region('glare', {});
      calm = info.calm;
      const d = info.drawn.find((x) => x.id === v.expect);
      vals.push(d ? d.gain * (d.vis ?? 0) : 0);
    }
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const range = Math.max(...vals) - Math.min(...vals);
    note(`steady (no flashing): calm ${calm}, gain x vis mean ${r3(mean)} range ${r3(range)} over ${vals.length} frames`);
    return { calm, mean, range };
  } finally {
    D.ui('setting', { path: 'access.lightning', value: true });
  }
}

try {
  const results = [];
  for (const v of VIEWS) {
    if (only.length && !only.includes(v.name)) continue;
    results.push(await shoot(v));
  }
  const want = { low: { mode: 'off', max: 0 }, medium: { mode: 'soft', max: 2 }, high: { mode: 'full', max: 3 } }[q];
  for (const r of results) {
    const i = r.info;
    if (i.mode !== want.mode) return fail(`${r.name}: glare mode ${i.mode} on ${q} (want ${want.mode})`);
    if (i.ghosts !== (q === 'high')) return fail(`${r.name}: ghosts ${i.ghosts} on ${q}`);
    if (i.active > want.max) return fail(`${r.name}: ${i.active} sources drawn on ${q} (cap ${want.max})`);
    if (q === 'low') {
      if (i.built || i.active > 0) return fail(`${r.name}: Low drew glare`);
      continue;
    }
    if (r.view.expect) {
      const d = i.drawn.find((x) => x.id === r.view.expect);
      if (!d) return fail(`${r.name}: ${r.view.expect} not drawn (${i.drawn.map((x) => x.id).join(',') || 'none'})`);
      if (!(d.vis > 0.5)) return fail(`${r.name}: ${r.view.expect} hidden (vis ${d.vis})`);
    }
    if (JSON.stringify(r.gemOn) !== JSON.stringify(r.gemOff)) return fail(`${r.name}: the light gem moved with the glare (${JSON.stringify(r.gemOn)} vs ${JSON.stringify(r.gemOff)})`);
  }
  const far = results.find((r) => r.view.name === 'alley_lamp_open');
  const post = results.find((r) => r.view.name === 'alley_lamp_behind');
  if (q !== 'low' && far && post) {
    const a = far.info.drawn.find((x) => x.id === 'alley_door_lamp');
    const b = post.info.drawn.find((x) => x.id === 'alley_door_lamp');
    const va = a ? a.vis : 0;
    const vb = b ? b.vis : 0;
    note(`occlusion: alley lamp in the open vis ${va}, behind the shirt vis ${vb}`);
    if (!(va > 0.8 && vb < 0.25)) return fail(`occlusion: open ${va}, behind the shirt ${vb} (want over 0.8 and under 0.25)`);
  }
  let calm = null;
  if (q !== 'low' && (!only.length || only.includes('sg_night_lamp'))) {
    calm = await steady();
    if (!calm.calm) return fail('the no flashing setting did not reach the glare (calm false)');
    if (!(calm.mean > 0) || calm.range > 0.05 * calm.mean) return fail(`no flashing: glare not steady (mean ${r3(calm.mean)}, range ${r3(calm.range)})`);
  }
  return { ok: true, log, summary: { quality: q, steady: calm, views: results.map((r) => ({ name: r.name, mode: r.info.mode, ghosts: r.info.ghosts, maxSources: r.info.maxSources, drawn: r.info.drawn, estimate: r.info.estimate, gem: r.gemOn })) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
