// P4-023 Inari shrine look and sound pass checks, night fog (M23). Page-side script (the body of an async function), Medium.
// The priest is taken out of the frame's way (his sweeping post is off the stations). Timing: the gem is read on held
// visual clock phases (S.gemRanges, P5-086: the kento's and the hall's candles flutter, so one held step read the kento
// break anywhere from 0.405 to 0.509), shots hold the region's visual clock, so two builds log the same numbers.
// 1. The light gem at the stealth stations: `region('lightAt', {pos})` (S.gemRanges), logged `gem fog <kind> <station> <value>` and
//    returned in summary.gems: a tunnel station at its brightest phase, a lit one at its darkest. FAILS when a tunnel station (both sections away from the break: the stepping slabs, the
//    south sill, the squeeze gaps) reads 0.15 or more, or a lantern pool (the kento's in the break, under the festival
//    lanterns, the hall's two lanterns on the podium) or the offering table's top reads 0.35 or less. The forecourt, the
//    stone lanterns' sides, the ema rail, the stoop, the eaves and the street are logged only.
// 2. Sound (heard gains over the ambience and master volumes): the shrine's night bed and the fog's hush in the forecourt,
//    the crickets by the south fence, the kento's candle up close, the side street at the foot of the steps; no rain loop;
//    the wind chime and the far temple bell in the one-shot schedule.
// 3. The fog's life: light shafts drawn (region('volumes') active), drips (the eave, the rain chain), the ground mist, moths
//    and the wind's paper pieces (region('wind')), the reacting clutter (region('clutter')).
// 4. Rat height shots (HUD hidden, the visual clock held): ish_look_fog_<steps|gate|tunnel|break|festival|table|hall|
//    priest|eaves>. verify's light check judges each.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;
const yawTo = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2]);

// The squeeze gaps either side of the shifted torii of the second section (layout GAP_X, TORII_S / TORII_N).
const GAP_X = 13.295;
const NIGHT = {
  dark: [
    ['tunnel1_slabs', [9.4, 0.015, 5.0]],
    ['tunnel1_west', [8.2, 0.015, 5.0]],
    ['tunnel1_sill', [9.4, 0.06, 4.52]],
    ['tunnel2_slabs', [13.6, 0.015, 5.0]],
    ['tunnel2_east', [15.0, 0.015, 5.0]],
    ['gap_s', [GAP_X, 0, 4.35]],
    ['gap_n', [GAP_X, 0, 5.65]],
  ],
  lit: [
    ['kento_break', [11.45, 0, 5.0]],
    ['festival_pool', [12.2, 0, 7.6]],
    ['hall_lantern_s', [21.55, 0.4, 3.4]],
    ['hall_lantern_n', [21.55, 0.4, 6.6]],
    ['offering_table', [19.75, 0.9, 6.15]],
  ],
  logged: [
    ['steps_top', [3.8, 0, 5.0]],
    ['sando_west', [5.6, 0.015, 5.0]],
    ['stone_lantern_s', [6.5, 0.015, 3.7]],
    ['stone_lantern_n', [6.5, 0.015, 6.3]],
    ['behind_fox_left', [5.3, 0, 2.46]],
    ['ema_rail', [17.5, 1.75, 5.85]],
    ['under_cloth', [19.8, 0, 6.2]],
    ['stoop', [16.9, 0.02, 9.0]],
    ['priest_post', [18.6, 0, 7.3]],
    ['eaves', [21.15, 3.069, 7.15]],
    ['street', [1.9, -1.2, 5.0]],
  ],
};

/** Gems at a list of stations over the held phases (`ranges`, from S.gemRanges), each at `side` ('min' or 'max'). */
function gemsOf(list, ranges, side) {
  const out = {};
  for (const [id, p] of list) {
    const r = ranges[id];
    out[id] = r ? r[side] : null;
    const d = D.region('lightInfo', { pos: p });
    note(`  ${id} [${p.join(', ')}]: level ${r && r[side]} (min ${r && r.min} max ${r && r.max}), ambient ${d && d.ambient}, sky ${d && d.sky}`);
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
    if (!a || a.region !== 'inari_shrine') return false;
    const want = a.active.filter((s) => s.inRange && s.playing !== false);
    const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'inari_shrine');
    return want.every((s) => !loops.some((l) => l.key === s.key) || loops.some((l) => l.key === s.key && l.fade >= 0.999));
  }, 10);
  await S.waitSim(0.9);
  const st = D.audio('state');
  const vol = st.volumes.ambience * st.volumes.master;
  const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'inari_shrine');
  const by = {};
  for (const l of loops) by[l.id] = r3((by[l.id] ?? 0) + l.gain / Math.max(1e-6, vol));
  note(`heard ${name}: ${Object.entries(by).map(([k, v]) => `${k.replace('sfx_amb_', '')} ${v}`).join(', ')}`);
  return by;
}

const bad = [];
const gems = {};
const heard = {};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  await D.loadRegion('inari_shrine', { time: 'night', weather: 'fog' });
  await S.until('the shrine at night in fog', () => D.state().region === 'inari_shrine' && grounded(), 20);
  await S.waitSim(0.3);

  // ---- 1. Gems over the held candle phases: tunnel stations at their brightest, lit ones at their darkest.
  note(`fog ambient (open sky) ${D.region('lightInfo').ambient}`);
  const ranges = await S.gemRanges([...NIGHT.dark, ...NIGHT.lit, ...NIGHT.logged]);
  gems.fog = { dark: gemsOf(NIGHT.dark, ranges, 'max'), lit: gemsOf(NIGHT.lit, ranges, 'min'), logged: gemsOf(NIGHT.logged, ranges, 'max'), ranges };
  for (const [id, v] of Object.entries(gems.fog.dark)) if (!(v < 0.15)) bad.push(`fog tunnel ${id} ${v} (want under 0.15)`);
  for (const [id, v] of Object.entries(gems.fog.lit)) if (!(v > 0.35)) bad.push(`fog lit ${id} ${v} (want over 0.35)`);
  for (const kind of ['dark', 'lit', 'logged']) for (const [id, v] of Object.entries(gems.fog[kind])) note(`gem fog ${kind} ${id} ${v} (min ${ranges[id].min} max ${ranges[id].max})`);
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. Sound.
  heard.forecourt = await heardAt('fog_forecourt', [5.6, 0.015, 1.4], 0.8);
  heard.kento = await heardAt('fog_kento', [11.6, 0, 4.8], P / 2);
  heard.street = await heardAt('fog_street', [0.4, -1.2, 5.0], P / 2);
  const h = (k, id) => heard[k][id] ?? 0;
  if (!(h('forecourt', 'sfx_amb_shrine_night') >= 0.3)) bad.push(`the shrine's night bed in the forecourt ${h('forecourt', 'sfx_amb_shrine_night')} (want 0.3 or more)`);
  if (!(h('forecourt', 'sfx_amb_fog_tone') >= 0.2)) bad.push(`the fog's hush in the forecourt ${h('forecourt', 'sfx_amb_fog_tone')} (want 0.2 or more)`);
  if (!(h('forecourt', 'sfx_amb_cricket_chirp') >= 0.2)) bad.push(`the crickets by the south fence ${h('forecourt', 'sfx_amb_cricket_chirp')} (want 0.2 or more)`);
  if (!(h('kento', 'sfx_amb_candle_flicker') >= 0.06)) bad.push(`the kento's candle up close ${h('kento', 'sfx_amb_candle_flicker')} (want 0.06 or more: a quiet flutter)`);
  if (h('forecourt', 'sfx_amb_candle_flicker') > 0) bad.push(`a candle heard from the forecourt (${h('forecourt', 'sfx_amb_candle_flicker')})`);
  if (!(h('street', 'sfx_amb_alley_street_far') >= 0.2)) bad.push(`the side street at the foot of the steps ${h('street', 'sfx_amb_alley_street_far')} (want 0.2 or more)`);
  for (const k of Object.keys(heard)) if (h(k, 'sfx_amb_rain_on_leaves') > 0) bad.push(`the rain bed heard in the fog (${k})`);
  const shots = (D.audio('state').ambience.oneShots || []).map((o) => o.id);
  note(`one-shots scheduled: ${shots.join(', ')}`);
  for (const id of ['sfx_amb_wind_chime_bell', 'sfx_amb_temple_bell_far']) if (!shots.includes(id)) bad.push(`${id} not in the one-shot schedule`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);

  // ---- 3. The fog's life.
  D.region('visualClock', { at: 12.4 });
  await shotAt('ish_look_fog_steps', { feet: [1.9, -1.2, 5.25], yaw: P / 2 - 0.15, pitch: 0.22 });
  const vols = D.region('volumes');
  note(`light shafts: active ${vols && vols.active} of ${vols && vols.candidates}, drawn ${vols && vols.drawn && vols.drawn.join(', ')}, frame estimate ${vols && vols.estimate}`);
  if (!vols || !(vols.candidates >= 8)) bad.push(`light shafts authored ${vols && vols.candidates} (want 8 or more)`);
  const parts = D.region('particles');
  note(`particles: ${JSON.stringify(parts).slice(0, 500)}`);
  const w = D.region('wind');
  note(`wind: ${JSON.stringify(w && { region: w.region, weather: w.weather, strength: w.strength, pieces: w.pieces, kinds: w.kinds }).slice(0, 400)}`);
  const cr = D.region('creatures');
  note(`creatures: ${JSON.stringify(cr).slice(0, 400)}`);
  const cl = D.region('clutter');
  note(`clutter: ${JSON.stringify(cl).slice(0, 300)}`);

  // ---- 4. Rat height shots.
  await shotAt('ish_look_fog_gate', { feet: [4.0, 0.015, 5.0], yaw: P / 2, pitch: 0.16 });
  await shotAt('ish_look_fog_tunnel', { feet: [8.2, 0.015, 5.0], yaw: P / 2, pitch: 0.12 });
  if (vols && D.region('volumes').active < 1) bad.push('no light shafts drawn at the tunnel');
  await shotAt('ish_look_fog_break', { feet: [10.5, 0.015, 5.0], yaw: P / 2 + 0.2, pitch: 0.18 });
  await shotAt('ish_look_fog_festival', { feet: [10.4, 0, 6.6], yaw: yawTo([10.4, 0, 6.6], [12.6, 0, 7.7]), pitch: 0.24 });
  await shotAt('ish_look_fog_table', { feet: [19.6, 0.9, 6.0], yaw: P / 2 - 0.3, pitch: 0.2 });
  await shotAt('ish_look_fog_hall', { feet: [19.3, 0.015, 4.4], yaw: yawTo([19.3, 0, 4.4], [21.55, 0, 3.4]) - 0.4, pitch: 0.22 });
  await shotAt('ish_look_fog_priest', { feet: [16.9, 0.02, 8.85], yaw: 0.6, pitch: 0.18 });
  await shotAt('ish_look_fog_eaves', { feet: [21.15, 3.069, 7.15], yaw: 0.2, pitch: 0.3 });
  D.region('visualClock', { at: null });
  if (bad.length) return fail(`fog: ${bad.join('; ')}`);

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
