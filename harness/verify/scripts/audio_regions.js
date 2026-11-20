// P2B-018 audio_regions: the ambience of every Chapter 1 region in its mission variants. Page-side (an async function body).
// 1. Each variant (den night rain; kitchen night rain; shotengai night rain, heavy rain, dawn clear, night clear; alley
//    heavy rain; the den to kitchen pipe; P3-025 the pachinko hall and its staff room at night; P3-027 under the tracks at
//    night, clear and rain; P4-020 the rooftops by day and at dusk, clear; P4-021 the rooftops at night in fog and in heavy
//    rain; P4-023 the Inari shrine at night in fog; P4-025 the sento at night; P5-008 the storm drains at night, clear) loads with only ambience playing (sfx, music
//    and voice at 0). The probe's sources that pass their conditions (`ambience.active`) are the expected set, every one in range plays, the rain loops' rain
//    level is 0 in clear, 0.6 in rain and 1.0 in heavy rain (+-0.1) and each rain loop's gain is its distance gain times
//    that level. The master meter reads between -36 and -12 dBFS in every variant (P7-382: was -45 to -18 before the P7-195 ambience bus trim; printed as a table), and no region has
//    a bare silence gap (meter under -60 dBFS) longer than 4 s over the stays (60 s or more of wall time in all).
// 2. One-shots: 120 s of sim in shotengai west (night, rain, time scale 3): at least 2 train passes and 3 other one-shots
//    in the log, each id's intervals inside its range and never overlapping its own take; the train's rumble loop swells
//    and fades over 8 to 14 s (the probe's swell and the loop's level rise, then fall).
// 3. CPU: no frame's audio part (the audio frame plus this frame's ambience step work) over 40 ms in that run; a pipe trip
//    (den > pipe > kitchen) keeps the 100 ms frame rule (the outside rule of audio_reverb for a render call that waited).
// Rules: the rat is placed with D.respawn (anchors) and never walks; fades are wall clock, so loops are read once their
// fade is in; the log is read as the run goes (its ring holds 2000 events).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const amb = () => st().ambience;
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const set = (k, v) => D.ui('setting', { path: `audio.${k}`, value: v });
const distGain = (d, r) => (d >= r ? 0 : d <= 0.2 * r ? 1 : Math.min(1, (r / d - 1) / 4));
const bedGain = (d, r) => (d >= r ? 0 : d <= 0.7 * r ? 1 : Math.cos(((d - 0.7 * r) / (0.3 * r)) * (Math.PI / 2)));
// The sources each variant must have (independent of the data file: the brief's list). The train rumble plays only during
// a swell and is checked in part 2.
const DEN = ['sfx_amb_den_traffic_far', 'sfx_amb_kitchen_above_hum', 'sfx_amb_sewer_drips', 'sfx_amb_sewer_drips', 'sfx_amb_den_drain_trickle', 'sfx_amb_candle_flicker'];
const KITCHEN = ['sfx_amb_kitchen_room_tone', 'sfx_amb_fridge_hum', 'sfx_amb_pot_simmer', 'sfx_amb_rain_on_window', 'sfx_amb_dining_cooler_hum', 'sfx_amb_tube_buzz_failing', 'sfx_amb_exhaust_fan'];
const SG_DRY = ['sfx_amb_arcade_street_far', 'sfx_amb_vending_hum', 'sfx_amb_ramen_shop_hum', 'sfx_amb_pachinko'];
const SG_WET = ['sfx_amb_rain_glass_roof', 'sfx_roof_drip_puddle', 'sfx_roof_drip_puddle'];
const ALLEY = ['sfx_amb_alley_rain', 'sfx_amb_alley_street_far', 'sfx_amb_ac_hum', 'sfx_amb_distant_tv', 'sfx_amb_gutter_rain', 'sfx_amb_rain_on_metal', 'sfx_amb_pipe_drip', 'sfx_water_rush'];
const PIPE = ['sfx_amb_pipe_wind', 'sfx_kitchen_through_grate', 'sfx_amb_sewer_drips', 'sfx_amb_sewer_drips'];
// P3-025: the Golden Dragon (night clear, its only variant): the hall's roar box bed, the back of house bed, the jingles along
// the three aisles, the prize window, the office AC, the duct's draught. Heard from the front aisle and the bagman's desk.
const PACHINKO = ['sfx_amb_pachinko', 'sfx_amb_backroom_tone', 'sfx_amb_pachinko_jingle_loop', 'sfx_amb_pachinko_jingle_loop', 'sfx_amb_pachinko_jingle_loop', 'sfx_amb_prize_counter_hum', 'sfx_amb_office_ac_hum', 'sfx_amb_duct_draft'];
// P3-027: under the tracks (night clear M19, night rain M12 and M17): the lane's bed, the grill, the izakaya's chatter and the
// yakitori couple, the drinks fridge, the arcade's street through the west arch; in rain the deck's drumming and the gap's
// pour too. The train's rumble and the stalls' rattle play only in a window (part 2's swell rule covers the arcade's).
const GD_DRY = ['sfx_amb_under_tracks', 'sfx_amb_grill_sizzle', 'sfx_amb_gadoshita_chatter', 'sfx_amb_gadoshita_chatter', 'sfx_amb_fridge_hum', 'sfx_amb_arcade_street_far'];
const GD_WET = ['sfx_amb_rain_on_deck', 'sfx_amb_rain_on_metal'];
// P4-020: the rooftops by day (M22) and at dusk (M27): the wind and the far traffic beds, the pigeons by day, the outdoor units'
// hum (roof A, route B's unit, the units over the canyon), the kitchen vent on roof C, the canyon's street; the neon's buzz at
// dusk. The gust bed follows the gusts' envelope (checked by rooftops_look).
const ROOF = ['sfx_amb_rooftop_wind', 'sfx_amb_city_traffic_far', 'sfx_amb_ac_hum', 'sfx_amb_ac_hum', 'sfx_amb_ac_hum', 'sfx_amb_exhaust_fan', 'sfx_amb_alley_street_far'];
// P4-021: night fog (M23's end): the fog's hush and the neon; night heavy rain (M30): the rain bed, the rain on the canopy's
// sheet and on the tanks (roof B, the maze), the neon; the canyon's street is empty in the rain.
const ROOF_RAIN = ['sfx_amb_rooftop_wind', 'sfx_amb_city_traffic_far', 'sfx_amb_ac_hum', 'sfx_amb_ac_hum', 'sfx_amb_ac_hum', 'sfx_amb_exhaust_fan', 'sfx_amb_neon_buzz', 'sfx_amb_rooftop_rain', 'sfx_amb_rain_on_tin', 'sfx_amb_rain_on_metal', 'sfx_amb_rain_on_metal'];
// P4-023: the Inari shrine at night in fog (M23), from the foot of the steps: the shrine's night bed, the fog's hush, the
// crickets (by the south fence, behind the hall), the candles (the kento's, the offering table's), the side street; no rain
// bed in the fog.
const SHRINE_FOG = ['sfx_amb_shrine_night', 'sfx_amb_fog_tone', 'sfx_amb_cricket_chirp', 'sfx_amb_cricket_chirp', 'sfx_amb_candle_flicker', 'sfx_amb_candle_flicker', 'sfx_amb_alley_street_far'];
// P4-025: the sento at night (M26, M38), from route B's stool by the bath: the room tone, the bathers' chatter over the
// partition (the hall's box bed), the spout, the boiler's roar and its firebox, the sump, the drinks cooler, the drain
// channel's trickle, the street at the front door. Indoors: no rain bed.
const SENTO = ['sfx_amb_sento_room_tone', 'sfx_amb_bath_echo_chatter', 'sfx_amb_bath_spout_splash', 'sfx_amb_boiler_rumble', 'sfx_amb_boiler_fire_crackle', 'sfx_amb_sump_gurgle', 'sfx_amb_dining_cooler_hum', 'sfx_amb_den_drain_trickle', 'sfx_amb_alley_street_far'];
// P5-008: the storm drains on a clear night (M31, M33, M39), from the canal's head in the first reach: the drains' water bed;
// the chamber's drips, the culvert's trickle, the lapping and the chatter behind the junk; the reach's inflow rush, lapping,
// drips on the west wall, the chatter past the north barricade, the seep through the junk; the two currents' hum (P5-005,
// from the flows). No rain bed in the clear.
const DRAINS_CLEAR = ['sfx_amb_drains_water', 'sfx_amb_sewer_drips', 'sfx_water_trickle_loop', 'sfx_amb_water_lap_gurgle', 'sfx_amb_rat_chatter_far', 'sfx_water_rush', 'sfx_amb_water_lap_gurgle', 'sfx_amb_sewer_drips', 'sfx_amb_rat_chatter_far', 'sfx_water_trickle_loop', 'sfx_current_rush_loop', 'sfx_current_rush_loop', 'sfx_current_rush_loop',
  // P5-013: the fortress's current channel and its lip hum too.
  'sfx_current_rush_loop', 'sfx_current_rush_loop'];
// P6-025: the harbor in the typhoon: every source that passes the weather (`ambience.active`; which ones reach the rat is the layers' gain, printed per row).
const HARBOR_STORM = ['sfx_amb_rain_on_metal', 'sfx_amb_typhoon_wind_harbor', 'sfx_amb_typhoon_rain_harbor', 'sfx_amb_harbor_storm', 'sfx_amb_harbor_waves', 'sfx_boat_engine_idle_storm', 'sfx_boat_deck_rain_wet'];
// P5-020: the koban (police station) at night in the rain (M35), from the office floor: the tubes' hum (the station's box bed),
// the typing and the base radio at the desk island, the counter's handheld radios, the ceiling fan and the failing tube over the
// file aisle, the rain on the two windows and the front door, the street beyond the door, the evidence room's tube, the rain on
// the nook's tin canopy outside.
const KOBAN_RAIN = ['sfx_amb_koban_fluorescent_hum', 'sfx_amb_typing_keys', 'sfx_amb_koban_radio', 'sfx_amb_koban_radio', 'sfx_amb_ceiling_fan_whir', 'sfx_amb_tube_buzz_failing', 'sfx_amb_rain_on_window', 'sfx_amb_rain_on_window', 'sfx_amb_rain_on_window', 'sfx_amb_alley_street_far', 'sfx_amb_evidence_tube_hum', 'sfx_amb_rain_on_tin'];
// P6-016: the Kujo facility at night, clear (M43) and storm (M44), from the cage room's door: the ventilation's box bed, the caged rats' box bed,
// the fan coil box, the corridor's tube, the conveyor's machinery through the north wall; in the storm the rain on the steel roof (a box bed) and on the
// cage room's skylight. The vault reverb (region data).
const KUJO = ['sfx_amb_facility_vent_hum', 'sfx_amb_cage_room_rats', 'sfx_amb_exhaust_fan', 'sfx_amb_duct_draft', 'sfx_amb_office_ac_hum', 'sfx_amb_evidence_tube_hum', 'sfx_amb_conveyor_loop'];
const VARIANTS = [
  { name: 'den night rain', region: 'den', time: 'night', weather: 'rain', at: 'a_bridge_east', want: DEN },
  { name: 'kitchen night rain', region: 'ramen_kitchen', time: 'night', weather: 'rain', at: 'cook_island', want: KITCHEN },
  { name: 'shotengai night rain', region: 'shotengai', time: 'night', weather: 'rain', at: 'drain_grate_a', want: [...SG_WET, ...SG_DRY, 'sfx_amb_neon_buzz'] },
  { name: 'shotengai night heavy rain', region: 'shotengai', time: 'night', weather: 'heavy_rain', at: 'drain_grate_a', want: [...SG_WET, ...SG_DRY, 'sfx_amb_neon_buzz'] },
  { name: 'shotengai dawn clear', region: 'shotengai', time: 'dawn', weather: 'clear', at: 'drain_grate_a', want: [...SG_DRY, 'sfx_amb_birds_dawn'] },
  { name: 'shotengai night clear', region: 'shotengai', time: 'night', weather: 'clear', at: 'drain_grate_a', want: [...SG_DRY, 'sfx_amb_neon_buzz'] },
  { name: 'alley night heavy rain', region: 'back_alley', time: 'night', weather: 'heavy_rain', at: 'trash_bags', want: ALLEY },
  { name: 'pipe night rain', region: 'conn_den_kitchen', time: 'night', weather: 'rain', at: 'a_footing', want: PIPE },
  { name: 'pachinko night hall', region: 'pachinko', time: 'night', weather: 'clear', at: 'machine_row_a', want: PACHINKO },
  { name: 'pachinko night office', region: 'pachinko', time: 'night', weather: 'clear', at: 'staff_desk', want: PACHINKO },
  { name: 'gadoshita night clear', region: 'gadoshita', time: 'night', weather: 'clear', at: 'yakitori_grill', want: GD_DRY },
  { name: 'gadoshita night rain', region: 'gadoshita', time: 'night', weather: 'rain', at: 'izakaya_counter', want: [...GD_DRY, ...GD_WET] },
  { name: 'rooftops day clear', region: 'rooftops', time: 'day', weather: 'clear', at: 'ladder_top', want: [...ROOF, 'sfx_amb_rooftop_birds'] },
  { name: 'rooftops dusk clear', region: 'rooftops', time: 'dusk', weather: 'clear', at: 'c_coping', want: [...ROOF, 'sfx_amb_neon_buzz'] },
  { name: 'rooftops night fog', region: 'rooftops', time: 'night', weather: 'fog', at: 'antenna', want: [...ROOF, 'sfx_amb_neon_buzz', 'sfx_amb_fog_tone'] },
  { name: 'rooftops night heavy rain', region: 'rooftops', time: 'night', weather: 'heavy_rain', at: 'karasu_nest', want: ROOF_RAIN },
  { name: 'inari shrine night fog', region: 'inari_shrine', time: 'night', weather: 'fog', at: 'steps_bottom', want: SHRINE_FOG },
  { name: 'sento night clear', region: 'sento', time: 'night', weather: 'clear', at: 'bucket_stack', want: SENTO },
  { name: 'storm drains night clear', region: 'storm_drains', time: 'night', weather: 'clear', at: 'current_channel', want: DRAINS_CLEAR },
  { name: 'koban night rain', region: 'koban', time: 'night', weather: 'rain', at: 'office_floor', want: KOBAN_RAIN },
  { name: 'kujo_facility night clear', region: 'kujo_facility', time: 'night', weather: 'clear', at: 'cage_room', want: KUJO },
  // P6-025: the harbor: the typhoon on the docks, thin in the shed, the boat's engine and deck at the stern; M42's plain rain by day.
  { name: 'harbor night storm docks', region: 'harbor', time: 'night', weather: 'storm', at: 'crane_base', want: HARBOR_STORM },
  { name: 'harbor night storm shed', region: 'harbor', time: 'night', weather: 'storm', at: 'warehouse_floor', want: HARBOR_STORM, thin: 'sfx_amb_typhoon_rain_harbor' },
  { name: 'harbor night storm deck', region: 'harbor', time: 'night', weather: 'storm', at: 'kujo_boat', want: HARBOR_STORM },
  // P6-032: the Kurosawa roof: the typhoon over all of it, the sign's buzz on the catwalk.
  { name: 'kurosawa_hq night storm sign', region: 'kurosawa_hq', time: 'night', weather: 'storm', at: 'roof_sign', want: ['sfx_amb_typhoon_rooftop_wind', 'sfx_amb_typhoon_rain_harbor', 'sfx_amb_neon_sign_buzz_storm', 'sfx_amb_rain_on_metal', 'sfx_amb_city_traffic_far'] },
  { name: 'harbor day rain', region: 'harbor', time: 'day', weather: 'rain', at: 'warehouse_door', want: ['sfx_amb_rain_on_metal', 'sfx_amb_harbor_storm', 'sfx_amb_harbor_waves'] },
  { name: 'kujo_facility night storm', region: 'kujo_facility', time: 'night', weather: 'storm', at: 'cage_room', want: [...KUJO, 'sfx_amb_rain_on_metal', 'sfx_amb_rain_on_window', 'sfx_amb_rain_on_window', 'sfx_amb_harbor_storm'] },
];
const RAIN = { clear: 0, rain: 0.6, heavy_rain: 1, storm: 1, fog: 0 };
const sorted = (xs) => [...xs].sort();
const IGNORE = new Set(['sfx_amb_train_rumble', 'sfx_train_shake_rattle', 'sfx_amb_rooftop_gust']);

// The meter, sampled every frame: the longest run under -60 dBFS (bare silence) per region.
const silence = {};
let wallSampled = 0;
async function sampleMeterFor(region, wallMs) {
  const w0 = performance.now();
  let quietSince = null;
  let longest = silence[region] ?? 0;
  let last = w0;
  while (performance.now() - w0 < wallMs) {
    const m = D.audio('meter');
    const now = performance.now();
    if (m.rmsDb < -60) {
      if (quietSince === null) quietSince = now;
      longest = Math.max(longest, now - quietSince);
    } else quietSince = null;
    wallSampled += now - last;
    last = now;
    await S.frames(1);
  }
  silence[region] = longest;
}

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  for (const k of ['sfx', 'music', 'voice']) set(k, 0);
  const vol = () => st().volumes.ambience * st().volumes.master;
  note(`volumes: ambience ${st().volumes.ambience}, master ${st().volumes.master}; sfx, music and voice 0`);

  // ---- 1. Every variant.
  const table = [];
  for (const v of VARIANTS) {
    await D.loadRegion(v.region, { time: v.time, weather: v.weather });
    if (!D.respawn(v.at)) return fail(`${v.name}: no anchor ${v.at}`);
    await S.waitSim(0.5);
    if (amb().region !== v.region) return fail(`${v.name}: the mixer plays ${amb().region}`);
    // Every source in range plays, fully faded in (wall clock fades).
    const ready = () => {
      const a = amb();
      const loops = st().loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === v.region);
      const want = a.active.filter((s) => s.inRange && !IGNORE.has(s.id));
      return want.every((s) => loops.some((l) => l.key === s.key && l.fade >= 0.999)) && st().loops.every((l) => l.channel !== 'ambience' || l.region === v.region) ? { a, loops } : null;
    };
    const why = () => {
      const a = amb();
      const loops = st().loops.filter((l) => l.channel === 'ambience');
      return `active ${a.active.map((s) => `${s.key}${s.inRange ? ' in' : ''}${s.playing ? ' playing' : ''}`).join(', ')}; loops ${loops.map((l) => `${l.key} ${l.region} fade ${l.fade}${l.leaving ? ' leaving' : ''}`).join(', ')}`;
    };
    const { a, loops } = await S.until(`${v.name}: the ambience in range fully in`, ready, 10, { ctx: why });
    const active = sorted(a.active.map((s) => s.id).filter((id) => !IGNORE.has(id)));
    if (JSON.stringify(active) !== JSON.stringify(sorted(v.want))) return fail(`${v.name}: sources ${active.join(', ')}; want ${sorted(v.want).join(', ')}`);
    // The rain level and every rain loop's gain.
    const want = RAIN[v.weather];
    if (Math.abs(a.rain.level - want) > 0.1) return fail(`${v.name}: rain level ${a.rain.level}, want ${want} +-0.1`);
    const rainLoops = loops.filter((l) => l.rain !== null && l.rain !== undefined);
    if (want === 0 && rainLoops.length > 0) return fail(`${v.name}: rain loops in the clear: ${rainLoops.map((l) => l.id).join(', ')}`);
    for (const l of rainLoops) {
      if (Math.abs(l.rain - want) > 0.1) return fail(`${v.name}: ${l.id} rain ${l.rain}, want ${want} +-0.1`);
      // A rain loop's gain is its distance gain times its level (rain x base gain) times the volumes.
      const spec = l.bed ? null : l;
      const dg = spec ? distGain(l.distance, radiusOf(l, v.region)) : bedGain(l.distance, radiusOf(l, v.region));
      // P7-355: a rain loop also plays at the rain trim 0.6, the stack cap and the voice duck (probe ambience.rainMix).
      const g = dg * l.level * vol() * 0.6 * (a.rainMix ? a.rainMix.cap * a.rainMix.duck : 1);
      // P6-025: the typhoon's box bed from inside the shed: outside its box and through the wall, thin on purpose (under the distance gain).
      if (v.thin === l.id) {
        if (!(l.gain < g)) return fail(`${v.name}: ${l.id} gain ${l.gain} is not thin in the shed (over ${r3(g)})`);
        continue;
      }
      if (Math.abs(l.gain - g) > 0.003 + 0.03 * g) return fail(`${v.name}: ${l.id} gain ${l.gain}, want ${r3(g)} (distance gain ${r3(dg)}, level ${l.level}, volume ${vol()})`);
    }
    // The meter with only ambience: 1.5 s of wall time so the 1 s window holds only this region, sampled for silence.
    await sampleMeterFor(v.region, 1500);
    const m = D.audio('meter');
    await sampleMeterFor(v.region, 6500);
    const m2 = D.audio('meter');
    const rms = Math.min(m.rmsDb, m2.rmsDb);
    const rmsHi = Math.max(m.rmsDb, m2.rmsDb);
    if (v.region === 'harbor') note(`${v.name}: reverb ${st().reverb && st().reverb.space}, layers ${loops.map((l) => `${l.id} ${r2(l.gain)}`).join(', ')}`);
    table.push({ name: v.name, loops: loops.length, rain: a.rain.level, rms: r2(rms), rmsHi: r2(rmsHi), peak: r2(Math.max(m.peakDb, m2.peakDb)), shots: (a.oneShots || []).reduce((n, o) => n + o.plays, 0) });
    note(`${v.name}: ${loops.length} loops, rms ${r2(rms)} .. ${r2(rmsHi)} dBFS, peak ${r2(Math.max(m.peakDb, m2.peakDb))}`);
    // P7-382: the ambience bus trim of P7-195 (BUS_TRIM.ambience 3.5 = +10.9 dB) moved every reading up by 10.9 dB (measured at the same
    // variants, min..max of the meter, at 4368c1ae = 9ba8d9bc^ and at 8430cf79: den night rain -38.4 .. -37.38 -> -27.59 .. -26.43;
    // shotengai night heavy rain -34.55 .. -34.06 -> -23.6 .. -23.22; alley night heavy rain -34.29 .. -26.57 -> -23.37 .. -15.66 (a loud
    // one-shot swing, peak -3.51); harbor night storm deck -31.71 .. -28.74 -> -20.66 .. -17.94; harbor day rain (quietest) -43.22 .. -41.86
    // -> -32.43 .. -30.87; storm drains -32.4 -> -21.51; 26 variants, all +10.8 to +11.1 dB). The old -45 to -18 was set for the
    // unbussed levels; the new -36 to -12 keeps about 3.6 dB of room on both ends of the measured spread (-32.43 and -15.66).
    // Footsteps in the alley rain stay 17.7 to 21.1 dB over the ambience RMS (rule: 6 dB or more), so the alley is not too loud.
    if (!(rms >= -36 && rmsHi <= -12)) return fail(`${v.name}: the ambience meter read ${r2(rms)} to ${r2(rmsHi)} dBFS (want -36 to -12)`);
  }
  note('ambience meter per region variant (only ambience playing):');
  note('  variant                       loops  rain  rms dBFS (min..max)  peak dBFS  one-shots');
  for (const r of table) note(`  ${r.name.padEnd(30)}${String(r.loops).padStart(5)}  ${r.rain.toFixed(2)}  ${String(r.rms).padStart(7)} .. ${String(r.rmsHi).padEnd(8)}     ${String(r.peak).padStart(7)}  ${r.shots}`);

  // ---- 2. One-shots: 120 s of sim in shotengai west, night rain, time scale 3. Also part 3's frames.
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  if (!D.respawn('start')) return fail('no shotengai start anchor');
  await S.waitSim(0.5);
  D.audio('log');
  const events = [];
  const frames = [];
  let seenFrame = D.clock().frame;
  const collect = () => {
    const ring = D.region('renderTimes').cpu;
    const now = D.clock().frame;
    const fresh = Math.min(ring.length, Math.max(0, now - seenFrame));
    for (const f of ring.slice(ring.length - fresh)) frames.push(f);
    seenFrame = now;
  };
  const rumble = [];
  const swells = new Map();
  D.audio('state');
  const t0 = S.clock().t;
  D.timeScale(3);
  try {
    let lastLog = performance.now();
    while (S.clock().t - t0 < 120) {
      collect();
      const s = st();
      const t = r3(S.clock().t - t0);
      const rl = s.loops.find((l) => l.id === 'sfx_amb_train_rumble' && !l.leaving);
      rumble.push({ t, level: rl ? rl.level : 0 });
      for (const sw of s.ambience.swells || []) swells.set(sw.start, sw);
      if (performance.now() - lastLog > 1500) {
        for (const e of D.audio('log').events) events.push(e);
        lastLog = performance.now();
      }
      await S.frames(1);
      const m = D.audio('meter');
      if (m.rmsDb < -60) silence.shotengai_run = (silence.shotengai_run ?? 0) + 1;
    }
  } finally {
    D.timeScale(1);
  }
  for (const e of D.audio('log').events) events.push(e);
  collect();
  const plays = events.filter((e) => e.type === 'sfx:play' && e.t >= t0 && /^sfx_amb_/.test(e.id));
  const byId = {};
  for (const p of plays) (byId[p.id] ??= []).push(p.t);
  const shotProbe = amb().oneShots;
  note(`120 s run: ${plays.length} one-shots: ${Object.entries(byId).map(([id, ts]) => `${id.replace('sfx_amb_', '')} x${ts.length} at ${ts.map((x) => r2(x - t0)).join(', ')}`).join('; ')}`);
  const trains = byId.sfx_amb_train_distant || [];
  const others = plays.filter((p) => p.id !== 'sfx_amb_train_distant');
  if (trains.length < 2) return fail(`only ${trains.length} train passes in 120 s (want 2 or more)`);
  if (others.length < 3) return fail(`only ${others.length} other one-shots in 120 s (want 3 or more)`);
  for (const [id, ts] of Object.entries(byId)) {
    const p = shotProbe.find((o) => o.id === id);
    if (!p) return fail(`${id} played but is not in the region's schedule`);
    for (let i = 1; i < ts.length; i++) {
      const gap = ts[i] - ts[i - 1];
      if (gap < p.min - 0.05 || gap > p.max + 0.05) return fail(`${id}: an interval of ${r2(gap)} s (range ${p.min} to ${p.max})`);
      if (!(gap > p.dur)) return fail(`${id}: played again ${r2(gap)} s after its ${p.dur} s take began (overlapping itself)`);
    }
  }
  // The swell: every train starts one, 8 to 14 s long; the rumble loop's level rises, then falls inside it.
  const sw = [...swells.values()];
  note(`train swells: ${sw.map((s) => `start ${r2(s.start - t0)} s, ${s.sec} s`).join('; ')}`);
  if (sw.length < 2) return fail(`${sw.length} train swells seen (want one per pass, 2 or more)`);
  for (const s of sw) {
    if (!(s.sec >= 8 && s.sec <= 14)) return fail(`a train swell of ${s.sec} s (want 8 to 14)`);
    const start = s.start - t0;
    const inside = rumble.filter((x) => x.t >= start && x.t <= start + s.sec);
    if (start + s.sec > 119) continue;
    const peak = inside.reduce((m, x) => (x.level > m.level ? x : m), { t: start, level: 0 });
    const before = rumble.filter((x) => x.t < start - 0.5 && x.t > start - 3);
    const after = rumble.filter((x) => x.t > start + s.sec + 0.2 && x.t < start + s.sec + 3);
    note(`swell at ${r2(start)} s: rumble level peak ${peak.level} at ${r2(peak.t - start)} s; before ${before.length ? Math.max(...before.map((x) => x.level)) : 'n/a'}, after ${after.length ? Math.max(...after.map((x) => x.level)) : 'n/a'}`);
    if (!(peak.level > 0.5)) return fail(`the rumble rose only to ${peak.level} in the swell at ${r2(start)} s`);
    if (!(peak.t - start > 0.2 * s.sec && peak.t - start < 0.7 * s.sec)) return fail(`the rumble peaked ${r2(peak.t - start)} s into a ${s.sec} s swell (want a rise, then a fall)`);
    if (after.some((x) => x.level > 0.001)) return fail('the rumble still played after its swell');
  }

  // ---- 3. CPU: the audio part of every frame of the run (with this frame's ambience step work).
  const audioMax = frames.reduce((m, f) => Math.max(m, f.audio || 0), 0);
  const worst = frames.reduce((m, f) => (f.ms > m.ms ? f : m), { ms: 0 });
  const cpu = amb().cpu;
  note(`run frames: ${frames.length}, worst audio part ${r2(audioMax)} ms, worst frame ${JSON.stringify(worst)}; ambience step CPU mean ${cpu.msMean} ms, max ${cpu.msMax} ms over ${cpu.steps} steps`);
  if (!(audioMax < 40)) return fail(`a frame's audio part took ${r2(audioMax)} ms (limit 40)`);

  // A pipe trip (den > pipe > kitchen): the frame rule round the two swaps.
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the den', () => D.state().region === 'den' && D.state().player && D.state().player.grounded, 20);
  await S.waitSim(1);
  const programKeys = () => new Set(D.region('memory').programKeys);
  let keysBefore = programKeys();
  frames.length = 0;
  seenFrame = D.clock().frame;
  const trip = D.region('travel', { via: 'kitchen_pipe', style: 'pass' });
  let arrivedAt = null;
  for (let i = 0; i < 3000; i++) {
    collect();
    if (D.state().region !== 'ramen_kitchen') keysBefore = programKeys();
    if (D.state().region === 'ramen_kitchen' && arrivedAt === null) arrivedAt = performance.now();
    if (arrivedAt !== null && performance.now() - arrivedAt > 1500) break;
    await S.frames(1);
  }
  await trip;
  collect();
  const tripAudio = frames.reduce((m, f) => Math.max(m, f.audio || 0), 0);
  const wf = frames.reduce((m, f) => (f.ms > m.ms ? f : m), { ms: 0 });
  const own = typeof wf.render === 'number' ? r3(wf.ms - wf.render) : wf.ms;
  const madeAfter = [...programKeys()].filter((k) => !keysBefore.has(k));
  note(`pipe trip: ${frames.length} frames, worst ${JSON.stringify(wf)} (own work ${own} ms, programs made in the kitchen ${madeAfter.length}); worst audio part ${r2(tripAudio)} ms; kitchen loops ${st().loops.filter((l) => l.region === 'ramen_kitchen' && !l.leaving).map((l) => l.id.replace('sfx_amb_', '')).join(', ')}`);
  if (!(tripAudio < 40)) return fail(`the audio part of a trip frame took ${r2(tripAudio)} ms (limit 40)`);
  if (wf.ms > 100) {
    const outside = typeof wf.render === 'number' && own <= 50 && madeAfter.length === 0;
    if (!outside) return fail(`a frame of ${wf.ms} ms round the pipe swaps (limit 100; render ${wf.render} ms, own work ${own} ms)`);
    note(`a ${wf.ms} ms frame with ${own} ms of own work: the render call waited outside the page`);
  }

  // Silence: the longest bare stretch per region (the meter's 1 s window under -60 dBFS for more than 3 s is a gap over 4 s).
  note(`bare silence (meter under -60 dBFS), longest per region over ${r2(wallSampled / 1000)} s of wall time: ${Object.entries(silence).filter(([k]) => k !== 'shotengai_run').map(([k, ms]) => `${k} ${r2(ms / 1000)} s`).join(', ')}; frames under -60 in the 120 s run: ${silence.shotengai_run ?? 0}`);
  if (wallSampled < 60000) return fail(`only ${r2(wallSampled / 1000)} s of wall time sampled for silence (want 60)`);
  for (const [k, ms] of Object.entries(silence)) if (k !== 'shotengai_run' && ms > 3000) return fail(`${k}: a bare silence of ${r2(ms / 1000 + 1)} s or more`);
  for (const k of ['sfx', 'music', 'voice']) set(k, k === 'sfx' ? 0.9 : k === 'music' ? 0.6 : 1);
  return { ok: true, log, summary: { table, trains: trains.length, others: others.length, swells: sw.map((s) => s.sec), audioMax: r2(audioMax), tripAudio: r2(tripAudio) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}

/** A loop's radius from the region data the page uses (the probe does not carry it): read from its distance curve. */
function radiusOf(l, region) {
  const RADII = { sfx_amb_rain_on_window: 6, sfx_amb_rain_glass_roof: 30, sfx_roof_drip_puddle: 3, sfx_amb_alley_rain: 25, sfx_amb_gutter_rain: 5, sfx_amb_rain_on_metal: 4 };
  // P3-027: rain loops whose radius differs in a region (src/data/ambience.json).
  const BY_REGION = { kurosawa_hq: { sfx_amb_rain_on_metal: 6, sfx_amb_typhoon_rain_harbor: 12 }, harbor: { sfx_amb_rain_on_metal: 3, sfx_amb_harbor_storm: 12, sfx_amb_typhoon_rain_harbor: 12, sfx_boat_deck_rain_wet: 6 }, kujo_facility: { sfx_amb_rain_on_metal: 3, sfx_amb_rain_on_window: 10, sfx_amb_harbor_storm: 12 }, gadoshita: { sfx_amb_rain_on_deck: 30, sfx_amb_rain_on_metal: 9 }, rooftops: { sfx_amb_rooftop_rain: 40, sfx_amb_rain_on_tin: 6, sfx_amb_rain_on_metal: 8 }, inari_shrine: { sfx_amb_rain_on_leaves: 30 }, koban: { sfx_amb_rain_on_tin: 4 } };
  return BY_REGION[region]?.[l.id] ?? RADII[l.id] ?? 1;
}
