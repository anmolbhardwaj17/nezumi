// P4-020 rooftops look and sound pass checks. Page-side script (the body of an async function), Medium, day clear (M22)
// then dusk clear (M27); P4-021 then night fog (M23's end) and night heavy rain (M30). The flying crows are taken out first (a dive would move the rat). Timing: the gem is read on one
// held step, shots hold the region's visual clock, so two builds log the same numbers.
// 1. The light gem at the stealth stations: `region('lightAt', {pos})`, logged `gem <day|dusk> <kind> <station> <value>`
//    and returned in summary.gems. Day FAILS when an open roof station reads 0.5 or less, or a shade station (under the
//    laundry canopy, under the outdoor units, under the tank stand, under the maze's tanks) reads 0.3 or more. Dusk FAILS
//    when a lamp lit lane (the hut's door, the machine room's door, the sodium lamp over the stand, the canopy bulb, the
//    maze bulb, the antenna's floodlight) reads 0.35 or less. Route points and the dusk covers are logged only.
// 2. Sound (heard gains over the ambience and master volumes): the wind and the city's traffic over the open roofs, the
//    pigeons by day only, the outdoor units' hum by the units and not on roof C, the kitchen vent by the vent, the gust bed
//    (its level: base gain x the gust's envelope) silent just before a gust's warning and
//    swelling (0.4 or more) in a gust's push, the neon's buzz at the sign by dusk only.
// 3. Rat height shots (HUD hidden, the visual clock held): day rt_look_day_<open|canopy|ac|tank|roof_b|vent|maze|crow>,
//    dusk rt_look_dusk_<hut|sodium|canopy|coping|maze|catwalk|canyon>. verify's light check judges each.
// 5. P4-021 night fog and night heavy rain, each: the gem (`gem <fog|rain> <kind> <station> <value>`) FAILS when a lit
//    station (the neon washed catwalk by the sign, Mori's lit window lane at the end of route C: the coping's corner, the
//    window unit, the sill) reads 0.35 or less, or a dark one (the roof B tank stand's shadow and beside the tank, the maze
//    under and between its tanks) reads 0.15 or more; the dusk lanes are logged. Sound: fog: the fog's hush on the open
//    roof, no rain loop; rain: the rain bed on the open roof, the rain on the canopy's sheet under it, on the roof B tank,
//    no thunder in the schedule, the canyon's street silent. The light shafts draw in the fog (region('volumes') active),
//    none in the rain; the drips in the rain. Shots rt_look_<fog|rain>_<hut|sodium|tank|canopy|maze|catwalk|coping|window>.
// 4. The crow's dive shadow on open tar by day (rt_look_day_crow): a crow staged half way into a dive at a spot 1 m ahead of
//    the rat; the frame with the shadow and the same held frame with the crow gone are grabbed and the shadow's core (the
//    quarter of the pixels it darkens, those it darkens most) must be 15 percent or more darker than the tar there (Weber
//    contrast, logged).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;
const yawTo = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2]);

const B = -1.4; // roof B
const MT = 0.9; // the machine room's roof and the tank's lid
const DAY = {
  lit: [
    ['a_open', [4.0, 0, 3.0]],
    ['a_hut_step', [3.6, 0, 6.2]],
    ['b_open', [12.2, B, 3.0]],
    ['tank_lid', [14.0, MT, 7.35]],
    ['machine_roof', [14.25, MT, 10.75]],
    ['c_open', [20.8, 0, 7.0]],
    ['d_open', [31.0, 0, 3.6]],
    ['catwalk', [29.4, 2.6, 1.95]],
  ],
  shade: [
    ['canopy_mid', [4.85, 0, 11.4]],
    ['canopy_west', [2.0, 0, 12.6]],
    ['under_ac_a', [4.8, 0, 0.42]],
    ['under_ac_step', [8.6, 0, 4.0]],
    ['under_stand', [14.0, B, 6.8]],
    ['under_maze_sw', [28.75, 0, 5.8]],
    ['under_maze_ne', [34.05, 0, 10.6]],
  ],
  route: [
    ['laundry_line', [5.0, 1.25, 10.9]],
    ['parapet_pipe', [9.4, 1.25, 10.9]],
    ['cable_mid', [17.0, MT, 10.0]],
    ['coping_d', [29.0, 0.95, 13.9]],
    ['maze_lane', [30.1, 0, 9.4]],
    ['win_ac', [36.3, 1.18, 13.03]],
  ],
};
const DUSK = {
  lit: [
    ['hut_door', [3.2, 0, 6.25]],
    ['machine_door', [11.75, B, 9.45]],
    ['sodium', [12.5, B, 7.5]],
    ['canopy_bulb', [5.2, 0, 12.7]],
    ['maze_bulb', [31.1, 0, 8.2]],
    ['mast_flood', [21.4, 0, 9.6]],
  ],
  cover: [
    ['under_ac_a', [4.8, 0, 0.42]],
    ['under_stand', [14.0, B, 6.8]],
    ['under_maze_sw', [28.75, 0, 5.8]],
    ['canopy_west', [2.0, 0, 12.6]],
    ['a_open', [4.0, 0, 3.0]],
    ['coping_d', [29.0, 0.95, 13.9]],
    ['c_open', [20.8, 0, 7.0]],
  ],
};

// P4-021 night stations (fog and heavy rain): the neon washed catwalk by the sign and Mori's lit window lane at the end of
// route C over 0.35; the tank's shadows on roof B and the laundry maze (under its tanks, the lanes between them away from
// the bulb) under 0.15.
const NIGHT = {
  lit: [
    ['catwalk_sign', [34.9, 2.6, 1.9]],
    ['catwalk_bay', [34.0, 2.6, 1.9]],
    ['catwalk_east', [33.6, 2.6, 1.95]],
    ['coping_corner', [36.62, 0.95, 13.92]],
    ['window_unit', [36.15, 1.18, 13.03]],
    ['sill', [38.12, 1.12, 13.025]],
  ],
  dark: [
    ['under_stand', [14.0, B, 6.8]],
    ['tank_east', [15.25, B, 7.0]],
    ['under_maze_sw', [28.75, 0, 5.8]],
    ['under_maze_ne', [34.05, 0, 10.6]],
    ['maze_west_lane', [28.75, 0, 8.2]],
    ['maze_east_lane', [34.05, 0, 8.2]],
  ],
};

function calm() {
  for (const id of ['crow_a', 'crow_b']) D.region('crows', { op: 'remove', id });
}

/** Gems at a list of stations on the held step now: {id: value}. */
function gemsOf(list) {
  const out = {};
  for (const [id, p] of list) {
    const d = D.region('lightInfo', { pos: p });
    out[id] = d ? d.level : null;
    note(`  ${id} [${p.join(', ')}]: level ${d && d.level}, ambient ${d && d.ambient}, sky ${d && d.sky}`);
  }
  return out;
}

async function shotAt(name, v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.12, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.7);
  const ci = D.region('cameraInfo');
  if (!ci || ci.clear === false) throw new Error(`${name}: the camera is not clear`);
  D.hud(false);
  await S.shot(name);
  D.hud(true);
  note(`shot ${name}: light ${D.state().player.light}`);
}

/** The heard gain (after distance, before occlusion) of this region's ambience loops by id, every in range loop faded in. */
async function heardAt(name, feet, yaw) {
  if (!D.region('cameraPlace', { feet, yaw, pitch: 0.12 })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.3);
  await S.until(`${name}: the ambience in range faded in`, () => {
    const st = D.audio('state');
    const a = st.ambience;
    if (!a || a.region !== 'rooftops') return false;
    const want = a.active.filter((s) => s.inRange && s.playing !== false);
    const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'rooftops');
    return want.every((s) => !loops.some((l) => l.key === s.key) || loops.some((l) => l.key === s.key && l.fade >= 0.999));
  }, 10);
  await S.waitSim(0.9);
  const st = D.audio('state');
  const vol = st.volumes.ambience * st.volumes.master;
  const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'rooftops');
  const by = {};
  for (const l of loops) by[l.id] = r3((by[l.id] ?? 0) + l.gain / Math.max(1e-6, vol));
  note(`heard ${name}: ${Object.entries(by).map(([k, v]) => `${k.replace('sfx_amb_', '')} ${v}`).join(', ')}`);
  return by;
}

/** Luminance (0..1, 320 px wide) of the frame drawn now. */
async function grab() {
  const f = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 320 });
  if (!f || !f.rgb || !f.rgb.length) throw new Error('frameGrab returned no pixels');
  const n = f.rgb.length / 3;
  const l = new Float32Array(n);
  for (let i = 0; i < n; i++) l[i] = (0.2126 * f.rgb[i * 3] + 0.7152 * f.rgb[i * 3 + 1] + 0.0722 * f.rgb[i * 3 + 2]) / 255;
  return l;
}

const bad = [];
const gems = {};
const heard = {};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  await D.loadRegion('rooftops', { time: 'day', weather: 'clear' });
  await S.until('the roofs by day', () => D.state().region === 'rooftops' && grounded(), 20);
  calm();
  await S.waitSim(0.3);

  // ---- 1. Day gems on one held step.
  await S.holdNow();
  note(`day ambient (open sky) ${D.region('lightInfo').ambient}`);
  gems.day = { lit: gemsOf(DAY.lit), shade: gemsOf(DAY.shade), route: gemsOf(DAY.route) };
  S.release();
  for (const [id, v] of Object.entries(gems.day.lit)) if (!(v > 0.5)) bad.push(`day open ${id} ${v} (want over 0.5)`);
  for (const [id, v] of Object.entries(gems.day.shade)) if (!(v < 0.3)) bad.push(`day shade ${id} ${v} (want under 0.3)`);
  for (const kind of ['lit', 'shade', 'route']) for (const [id, v] of Object.entries(gems.day[kind])) note(`gem day ${kind} ${id} ${v}`);
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. Day sound.
  heard.dayOpen = await heardAt('day_open', [6.0, 0, 5.0], 0);
  heard.dayAc = await heardAt('day_ac', [5.35, 0, 0.95], P);
  heard.dayC = await heardAt('day_roof_c', [21.6, 0, 4.9], yawTo([21.6, 0, 4.9], [22.55, 0, 6.1]));
  const h = (k, id) => heard[k][id] ?? 0;
  if (!(h('dayOpen', 'sfx_amb_rooftop_wind') >= 0.3)) bad.push(`the wind on the open roof ${h('dayOpen', 'sfx_amb_rooftop_wind')} (want 0.3 or more)`);
  if (!(h('dayOpen', 'sfx_amb_city_traffic_far') >= 0.25)) bad.push(`the city's traffic on the open roof ${h('dayOpen', 'sfx_amb_city_traffic_far')} (want 0.25 or more)`);
  if (!(h('dayOpen', 'sfx_amb_rooftop_birds') >= 0.2)) bad.push(`the pigeons by day ${h('dayOpen', 'sfx_amb_rooftop_birds')} (want 0.2 or more)`);
  if (!(h('dayAc', 'sfx_amb_ac_hum') >= 0.25)) bad.push(`the outdoor units' hum by the units ${h('dayAc', 'sfx_amb_ac_hum')} (want 0.25 or more)`);
  if (h('dayC', 'sfx_amb_ac_hum') > 0.02) bad.push(`the outdoor units heard on roof C (${h('dayC', 'sfx_amb_ac_hum')})`);
  if (!(h('dayC', 'sfx_amb_exhaust_fan') >= 0.08)) bad.push(`the kitchen vent on roof C ${h('dayC', 'sfx_amb_exhaust_fan')} (want 0.08 or more)`);
  // The gust bed follows the gust's envelope (its level: base gain x envelope): 0 in the quiet before the next warning,
  // 0.4 or more in the push (read on the loop's level, not its wall clock faded gain).
  const gustLevel = () => {
    const l = D.audio('state').loops.find((x) => x.channel === 'ambience' && !x.leaving && x.id === 'sfx_amb_rooftop_gust');
    return l ? r3(l.level) : 0;
  };
  // Just before the next gust's warning (the quiet is 3 s or more, the bed's tail 1.5 s).
  D.region('gusts', { seek: 'warning', offset: -0.5 });
  await S.waitSim(0.1);
  heard.gustQuiet = gustLevel();
  D.region('gusts', { seek: 'gust', offset: 0.6 });
  await S.waitSim(0.3);
  heard.gustPush = gustLevel();
  note(`the gust bed's level: quiet ${heard.gustQuiet}, push ${heard.gustPush}`);
  if (heard.gustQuiet > 0.05) bad.push(`the gust bed in the quiet (${heard.gustQuiet})`);
  if (!(heard.gustPush >= 0.4)) bad.push(`the gust bed in a push ${heard.gustPush} (want 0.4 or more)`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);
  D.region('gusts', { seek: 'quiet', offset: 1.0 });

  // ---- 3. Day shots, the visual clock held.
  D.region('visualClock', { at: 12.4 });
  await shotAt('rt_look_day_open', { feet: [4.4, 0, 1.6], yaw: -0.25, pitch: 0.1 });
  await shotAt('rt_look_day_canopy', { feet: [4.4, 0, 10.6], yaw: P / 2 + 0.25, pitch: 0.08 });
  // At the mouth of the pocket under an outdoor unit on roof A's south parapet (inside it the gem reads Hidden).
  await shotAt('rt_look_day_ac', { feet: [4.8, 0, 0.66], yaw: P, pitch: 0.14 });
  await shotAt('rt_look_day_tank', { feet: [13.7, B, 5.3], yaw: 0.1, pitch: 0.1 });
  await shotAt('rt_look_day_roof_b', { feet: [10.2, B, 2.2], yaw: 0.9, pitch: 0.06 });
  await shotAt('rt_look_day_vent', { feet: [19.4, 0, 3.4], yaw: 0.85, pitch: 0.1 });
  await shotAt('rt_look_day_maze', { feet: [30.1, 0, 9.4], yaw: 0.35, pitch: 0.12 });

  // ---- 4. The crow's dive shadow on open tar.
  {
    const feet = [4.5, 0, 2.4];
    const spot = [4.5, 0, 3.5];
    D.region('crows', { op: 'spawn', spec: { kind: 'crow', id: 'crow_t', circle: { at: 'crow_circle_a', radius: 3.6, height: 7.6, dir: 1, phaseDeg: 40 } } });
    if (!D.region('cameraPlace', { feet, yaw: 0, pitch: 0.32 })) throw new Error('crow shot: cameraPlace failed');
    await S.waitSim(0.7);
    const st = D.region('crows', { op: 'stage', id: 'crow_t', mode: 'dive', t: 0.45, spot });
    note(`crow staged: ${JSON.stringify(st && st.crow && { mode: st.crow.mode, shadow: st.crow.shadow })}`);
    await S.waitSim(0.2);
    D.hud(false);
    await S.holdNow();
    await S.frames(2);
    const withShadow = await grab();
    await S.shot('rt_look_day_crow');
    D.region('crows', { op: 'remove', id: 'crow_t' });
    await S.frames(3);
    const without = await grab();
    S.release();
    D.hud(true);
    // Every pixel the crow's staging darkened against the frame without it (the near white sky and near black excluded).
    const n = withShadow.length;
    const drops = [];
    for (let i = 0; i < n; i++) {
      const d = without[i] - withShadow[i];
      if (d > 0.01 && without[i] < 0.98 && without[i] > 0.05) drops.push([d / without[i], without[i], withShadow[i]]);
    }
    drops.sort((a, b) => b[0] - a[0]);
    // The core: the quarter of the darkened pixels the shadow darkened most (its body, not its soft rim).
    const core = drops.slice(0, Math.max(20, Math.round(drops.length / 4)));
    const tar = core.reduce((s, x) => s + x[1], 0) / Math.max(1, core.length);
    const sh = core.reduce((s, x) => s + x[2], 0) / Math.max(1, core.length);
    const contrast = tar > 0 ? (tar - sh) / tar : 0;
    gems.crowShadow = { pixels: drops.length, core: core.length, tar: r3(tar), shadow: r3(sh), contrast: r3(contrast) };
    note(`crow shadow on the tar: ${drops.length} pixels darkened, core ${core.length}: tar ${r3(tar)}, shadow ${r3(sh)}, contrast ${r3(contrast)}`);
    if (!(contrast >= 0.15) || drops.length < 40) bad.push(`the crow's dive shadow contrast ${r3(contrast)} over ${drops.length} pixels (want 0.15 or more)`);
  }
  if (bad.length) return fail(`day: ${bad.join('; ')}`);

  // ---- Dusk.
  await D.loadRegion('rooftops', { time: 'dusk', weather: 'clear' });
  await S.until('the roofs at dusk', () => D.state().region === 'rooftops' && grounded(), 20);
  calm();
  await S.waitSim(0.3);
  await S.holdNow();
  note(`dusk ambient (open sky) ${D.region('lightInfo').ambient}`);
  gems.dusk = { lit: gemsOf(DUSK.lit), cover: gemsOf(DUSK.cover) };
  S.release();
  for (const [id, v] of Object.entries(gems.dusk.lit)) if (!(v > 0.35)) bad.push(`dusk lane ${id} ${v} (want over 0.35)`);
  for (const kind of ['lit', 'cover']) for (const [id, v] of Object.entries(gems.dusk[kind])) note(`gem dusk ${kind} ${id} ${v}`);
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  heard.duskBay = await heardAt('dusk_bay', [35.0, 2.6, 1.8], P / 2 + 0.35);
  heard.duskOpen = await heardAt('dusk_open', [6.0, 0, 5.0], 0);
  if (!(h('duskBay', 'sfx_amb_neon_buzz') >= 0.2)) bad.push(`the neon's buzz at the sign by dusk ${h('duskBay', 'sfx_amb_neon_buzz')} (want 0.2 or more)`);
  if (h('duskOpen', 'sfx_amb_rooftop_birds') > 0) bad.push(`the pigeons heard at dusk (${h('duskOpen', 'sfx_amb_rooftop_birds')})`);
  if (!(h('duskOpen', 'sfx_amb_rooftop_wind') >= 0.3)) bad.push(`the wind at dusk ${h('duskOpen', 'sfx_amb_rooftop_wind')}`);
  if (bad.length) return fail(`dusk sound: ${bad.join('; ')}`);

  D.region('visualClock', { at: 12.4 });
  await shotAt('rt_look_dusk_hut', { feet: [4.3, 0, 4.6], yaw: yawTo([4.3, 0, 4.6], [2.9, 0, 6.25]), pitch: 0.06 });
  await shotAt('rt_look_dusk_sodium', { feet: [11.3, B, 5.4], yaw: yawTo([11.3, 0, 5.4], [12.55, 0, 7.95]), pitch: 0.08 });
  await shotAt('rt_look_dusk_canopy', { feet: [3.4, 0, 10.4], yaw: yawTo([3.4, 0, 10.4], [5.2, 0, 12.9]), pitch: 0.06 });
  await shotAt('rt_look_dusk_coping', { feet: [29.0, 0.95, 13.9], yaw: P / 2, pitch: 0.28, camYaw: P / 2 - 0.5 });
  await shotAt('rt_look_dusk_maze', { feet: [30.1, 0, 9.4], yaw: 0.35, pitch: 0.12 });
  await shotAt('rt_look_dusk_catwalk', { feet: [29.4, 2.6, 1.95], yaw: P / 2, pitch: 0.12 });
  // Down the canyon from its west end, 5 m over the street (M27's lane, Mori's walk home).
  D.setCamera({ pos: [24.0, -2.6, 15.5], target: [40.0, -7.0, 15.5] });
  await S.frames(3);
  D.hud(false);
  await S.shot('rt_look_dusk_canyon');
  D.hud(true);

  // ---- 5. P4-021 night fog (M23's end) and night heavy rain (M30).
  for (const [weather, tag] of [['fog', 'fog'], ['heavy_rain', 'rain']]) {
    await D.loadRegion('rooftops', { time: 'night', weather });
    await S.until(`the roofs at night (${weather})`, () => D.state().region === 'rooftops' && grounded(), 20);
    calm();
    await S.waitSim(0.3);
    await S.holdNow();
    note(`${tag} ambient (open sky) ${D.region('lightInfo').ambient}`);
    gems[tag] = { lit: gemsOf(NIGHT.lit), dark: gemsOf(NIGHT.dark), lanes: gemsOf(DUSK.lit) };
    S.release();
    for (const [id, v] of Object.entries(gems[tag].lit)) if (!(v > 0.35)) bad.push(`${tag} lit ${id} ${v} (want over 0.35)`);
    for (const [id, v] of Object.entries(gems[tag].dark)) if (!(v < 0.15)) bad.push(`${tag} dark ${id} ${v} (want under 0.15)`);
    for (const kind of ['lit', 'dark', 'lanes']) for (const [id, v] of Object.entries(gems[tag][kind])) note(`gem ${tag} ${kind} ${id} ${v}`);
    if (bad.length) return fail(`gem: ${bad.join('; ')}`);

    heard[`${tag}Open`] = await heardAt(`${tag}_open`, [6.0, 0, 5.0], 0);
    const rainIds = ['sfx_amb_rooftop_rain', 'sfx_amb_rain_on_tin', 'sfx_amb_rain_on_metal'];
    if (tag === 'fog') {
      if (!(h('fogOpen', 'sfx_amb_fog_tone') >= 0.2)) bad.push(`the fog's hush on the open roof ${h('fogOpen', 'sfx_amb_fog_tone')} (want 0.2 or more)`);
      for (const id of rainIds) if (h('fogOpen', id) > 0) bad.push(`${id} heard in the fog (${h('fogOpen', id)})`);
    } else {
      heard.rainCanopy = await heardAt('rain_canopy', [4.4, 0, 11.0], P / 2);
      heard.rainTank = await heardAt('rain_tank', [13.7, B, 5.3], 0.1);
      heard.rainCanyon = await heardAt('rain_coping', [29.0, 0.95, 13.9], P / 2);
      // P7-355 trimmed every rain layer to 0.6 of its gain (RAIN_TRIM): measured here before it 0.642 open, 0.311 canopy, 0.41 tank, after 0.385 (est), 0.187 and 0.246 (ratio 0.60).
      // The floors are the old 0.3, 0.2 and 0.2 times that trim.
      if (!(h('rainOpen', 'sfx_amb_rooftop_rain') >= 0.18)) bad.push(`the rain on the open roof ${h('rainOpen', 'sfx_amb_rooftop_rain')} (want 0.18 or more)`);
      if (!(h('rainCanopy', 'sfx_amb_rain_on_tin') >= 0.12)) bad.push(`the rain on the canopy's sheet under it ${h('rainCanopy', 'sfx_amb_rain_on_tin')} (want 0.12 or more)`);
      if (!(h('rainTank', 'sfx_amb_rain_on_metal') >= 0.12)) bad.push(`the rain on the roof B tank by it ${h('rainTank', 'sfx_amb_rain_on_metal')} (want 0.12 or more)`);
      if (h('rainCanyon', 'sfx_amb_alley_street_far') > 0) bad.push(`the canyon's street heard in the rain (${h('rainCanyon', 'sfx_amb_alley_street_far')})`);
      const shots = (D.audio('state').ambience.oneShots || []).map((o) => o.id);
      if (shots.some((id) => /thunder/.test(id))) bad.push(`thunder in the rooftops' heavy rain schedule (${shots.join(', ')})`);
      note(`rain one-shots scheduled: ${shots.join(', ')}`);
    }
    if (bad.length) return fail(`${tag} sound: ${bad.join('; ')}`);

    D.region('visualClock', { at: 12.4 });
    await shotAt(`rt_look_${tag}_hut`, { feet: [4.3, 0, 4.6], yaw: yawTo([4.3, 0, 4.6], [2.9, 0, 6.25]), pitch: 0.06 });
    const vols = D.region('volumes');
    note(`${tag} light shafts: active ${vols && vols.active} of ${vols && vols.candidates}, drawn ${vols && vols.drawn && vols.drawn.join(', ')}, frame estimate ${vols && vols.estimate}`);
    if (tag === 'fog' && (!vols || !(vols.active > 0))) bad.push('no light shafts drawn in the fog');
    if (tag === 'rain' && vols && vols.active > 0) bad.push(`light shafts drawn in the rain (${vols.active})`);
    await shotAt(`rt_look_${tag}_sodium`, { feet: [11.3, B, 5.4], yaw: yawTo([11.3, 0, 5.4], [12.55, 0, 7.95]), pitch: 0.08 });
    await shotAt(`rt_look_${tag}_tank`, { feet: [13.7, B, 5.3], yaw: 0.1, pitch: 0.1 });
    await shotAt(`rt_look_${tag}_canopy`, { feet: [3.4, 0, 10.4], yaw: yawTo([3.4, 0, 10.4], [5.2, 0, 12.9]), pitch: 0.06 });
    await shotAt(`rt_look_${tag}_maze`, { feet: [30.1, 0, 9.4], yaw: 0.35, pitch: 0.12 });
    await shotAt(`rt_look_${tag}_catwalk`, { feet: [29.4, 2.6, 1.95], yaw: P / 2, pitch: 0.12 });
    await shotAt(`rt_look_${tag}_coping`, { feet: [29.0, 0.95, 13.9], yaw: P / 2, pitch: 0.28, camYaw: P / 2 - 0.5 });
    await shotAt(`rt_look_${tag}_window`, { feet: [36.3, 1.18, 13.03], yaw: P / 2, pitch: 0.12 });
    const parts = D.region('particles');
    note(`${tag} particles: ${JSON.stringify(parts).slice(0, 400)}`);
    D.region('visualClock', { at: null });
    if (bad.length) return fail(`${tag}: ${bad.join('; ')}`);
  }

  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { gems, heard, log } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  try {
    D.region('visualClock', { at: null });
  } catch (_) {
    /* the region may be gone */
  }
}
