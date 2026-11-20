// P3-027 gadoshita look and sound pass checks. Page-side script (the body of an async function), Medium, night clear (M19)
// and night rain (M12, M17). Timing (P2-122): the gem is read on one held step at a fixed absolute sim time, shots hold the
// region's visual clock, so two builds log the same numbers.
// 1. The light gem at the lane's stealth stations: `region('lightAt', {pos})`, logged `gem <kind> <station> <value>` and
//    returned in summary.gems. FAILS when a dark spot (the shuttered recesses on both sides, under the drunk bench, under
//    the izakaya counter and its stools, the lane's dark south stretch, the east end's bags, the foot of the first track
//    pillar by the charcoal box) reads 0.15 or more, or a lit lane (the west arch, the lane under the west bulb and the
//    bench bulb, in front of the yakitori stall, the izakaya counter's delivery spot, the lane under the east bulb) 0.35 or
//    less. Route points (the crate stair, the wire, the rod, the pillar seat, the girder, deck A) are logged only.
// 2. Sound (heard gains over the ambience and master volumes): the grill's sizzle is heard at the grill and the izakaya's
//    chatter at its counter (0.3 or more), the sizzle gone at the far end; the train's rumble and the stalls' rattle play only
//    on the train's schedule (silent in the quiet gap, the rumble at 0.6 or more in a window, with the lane masked there); in
//    rain the rain on the deck and through the gap play, in the clear neither.
// 3. Rat height shots (HUD hidden, the visual clock held), night clear: gd_look_west_arch, gd_look_grill (the smoke and the
//    stall bulb's cone), gd_look_lanterns (the low lanterns' glare over the crate stair), gd_look_noren (the noren cloth over the counter), gd_look_bench (the bulb's cone, its moths), gd_look_lane (down
//    the lane: the deck's underside), gd_look_east (the dark east end); night rain: gd_look_rain_gap (drips through the deck
//    gap into their puddles), gd_look_rain_izakaya.
//    verify's light check judges each.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;

const DARK = [
  ['south_b1', [2.4, 0, -0.6]],
  ['south_b2', [7.0, 0, -0.6]],
  ['south_b3', [11.4, 0, -0.6]],
  ['south_b4', [15.8, 0, -0.6]],
  ['south_b5', [20.2, 0, -0.6]],
  ['north_a1', [2.4, 0, 6.6]],
  ['north_a5', [20.2, 0, 6.6]],
  ['under_bench', [6.5, 0, 0.25]],
  ['under_counter', [14.0, 0, 4.45]],
  ['stools', [13.6, 0, 4.25]],
  ['lane_south_mid', [11.0, 0, 0.8]],
  ['east_bags', [21.2, 0, 5.4]],
  ['p1_foot', [4.3, 0, 5.6]],
];
const LIT = [
  ['west_arch', [0.45, 0, 3.0]],
  ['west_lane', [2.4, 0, 1.4]],
  ['bench_lane', [6.5, 0, 1.3]],
  ['yakitori_front', [6.1, 0, 4.25]],
  ['izakaya_counter', [15.8, 0.95, 5.1]],
  ['east_lane', [20.6, 0, 1.4]],
];
const ROUTE = [
  ['crates_foot', [8.4, 0, 2.72]],
  ['stair_top', [8.4, 1.555, 4.85]],
  ['wire_mid', [10.6, 1.66, 4.85]],
  ['rod_mid', [13.5, 1.765, 4.85]],
  ['charcoal_box', [5.72, 0, 4.1]],
  ['seat_p1', [4.35, 2.3, 5.2]],
  ['girder_mid', [7.0, 2.3, 5.2]],
  ['deck_a', [9.55, 2.3, 5.2]],
  ['counter_west', [12.6, 0.95, 5.2]],
  ['lane_mid', [11.0, 0, 3.0]],
];

async function shotAt(name, v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.12, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.7);
  const ci = D.region('cameraInfo');
  if (!ci || ci.clear === false) throw new Error(`${name}: the camera is not clear`);
  D.hud(false);
  await S.shot(name);
  D.hud(true);
}

/** The heard gain (after distance and occlusion) of this region's ambience loops by id, every in range loop faded in. */
async function heardAt(name, feet, yaw, region = 'gadoshita') {
  if (!D.region('cameraPlace', { feet, yaw, pitch: 0.12 })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.3);
  await S.until(`${name}: the ambience in range faded in`, () => {
    const st = D.audio('state');
    const a = st.ambience;
    if (!a || a.region !== region) return false;
    const want = a.active.filter((s) => s.inRange && s.playing !== false);
    const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === region);
    return want.every((s) => !loops.some((l) => l.key === s.key) || loops.some((l) => l.key === s.key && l.fade >= 0.999));
  }, 10);
  await S.waitSim(0.9);
  const st = D.audio('state');
  const vol = st.volumes.ambience * st.volumes.master;
  const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === region);
  // Heard gain over the ambience and master volumes (1: a source at full gain beside the camera).
  const by = {};
  for (const l of loops) by[l.id] = r3((by[l.id] ?? 0) + l.gain / Math.max(1e-6, vol));
  note(`heard ${name}: ${Object.entries(by).map(([k, v]) => `${k.replace('sfx_amb_', '')} ${v}`).join(', ')}`);
  return by;
}

try {
  await D.loadRegion('gadoshita', { time: 'night', weather: 'clear' });
  await S.until('the lane', () => D.state().region === 'gadoshita' && grounded(), 20);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });

  // ---- 1. The gem on one held step at sim 6 s.
  if (S.hold().t > 5.5) return fail(`loaded at sim ${S.hold().t.toFixed(2)}, past the hold at 6 s`);
  S.release();
  await S.holdAt(6);
  await S.frames(1);
  const gems = { dark: {}, lit: {}, route: {} };
  for (const [id, p] of DARK) gems.dark[id] = D.region('lightAt', { pos: p });
  for (const [id, p] of LIT) gems.lit[id] = D.region('lightAt', { pos: p });
  for (const [id, p] of ROUTE) gems.route[id] = D.region('lightAt', { pos: p });
  const ambient = D.region('lightInfo').ambient;
  S.release();
  note(`ambient ${ambient}`);
  for (const kind of ['dark', 'lit', 'route']) for (const [id, v] of Object.entries(gems[kind])) note(`gem ${kind} ${id} ${v}`);
  const bad = [];
  for (const [id, v] of Object.entries(gems.dark)) if (!(v < 0.15)) bad.push(`dark ${id} ${v} (want under 0.15)`);
  for (const [id, v] of Object.entries(gems.lit)) if (!(v > 0.35)) bad.push(`lit ${id} ${v} (want over 0.35)`);
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. Sound (night clear): the spots where they belong, the train on its schedule.
  const heard = {};
  heard.grill = await heardAt('grill', [7.0, 0, 4.15], 0);
  heard.izakaya = await heardAt('izakaya', [14.2, 0, 3.9], 0);
  heard.east = await heardAt('east_end', [22.8, 0, 3.0], P / 2);
  if (!((heard.grill['sfx_amb_grill_sizzle'] ?? 0) >= 0.3)) bad.push(`the grill sizzle at the grill ${heard.grill['sfx_amb_grill_sizzle'] ?? 0} (want 0.3 or more)`);
  if (!((heard.izakaya['sfx_amb_gadoshita_chatter'] ?? 0) >= 0.3)) bad.push(`the chatter at the izakaya ${heard.izakaya['sfx_amb_gadoshita_chatter'] ?? 0} (want 0.3 or more)`);
  if ((heard.east['sfx_amb_grill_sizzle'] ?? 0) > 0.02) bad.push(`the grill sizzle heard at the east end (${heard.east['sfx_amb_grill_sizzle']})`);
  for (const id of ['sfx_amb_rain_on_deck', 'sfx_amb_rain_on_metal']) if ((heard.grill[id] ?? 0) > 0) bad.push(`${id} plays in the clear`);
  // The quiet gap: no rumble, no rattle; a window: both, the lane masked.
  D.region('masking', { seek: 'quiet', offset: 3 });
  heard.quiet = await heardAt('train_quiet', [9.0, 0, 2.2], P / 2);
  const mq = D.region('masking');
  D.region('masking', { seek: 'window', offset: 1.0 });
  await S.waitSim(1.2);
  heard.window = await heardAt('train_window', [9.0, 0, 2.2], P / 2);
  const mw = D.region('masking');
  note(`masking: quiet ${mq && mq.atRat}, window ${mw && mw.atRat}`);
  if ((heard.quiet['sfx_amb_train_rumble'] ?? 0) > 0.05 || (heard.quiet['sfx_train_shake_rattle'] ?? 0) > 0.05) bad.push(`the train heard in the quiet gap: rumble ${heard.quiet['sfx_amb_train_rumble'] ?? 0}, rattle ${heard.quiet['sfx_train_shake_rattle'] ?? 0}`);
  if (!((heard.window['sfx_amb_train_rumble'] ?? 0) >= 0.6)) bad.push(`the rumble in a window ${heard.window['sfx_amb_train_rumble'] ?? 0} (want 0.6 or more)`);
  if (!((heard.window['sfx_train_shake_rattle'] ?? 0) > 0.15)) bad.push(`the stalls' rattle in a window ${heard.window['sfx_train_shake_rattle'] ?? 0}`);
  if (!(mw && mw.atRat < 0.5) || !(mq && mq.atRat === 1)) bad.push(`masking quiet ${mq && mq.atRat}, window ${mw && mw.atRat}`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);
  D.region('masking', { seek: 'quiet', offset: 3 });

  // ---- 3. Shots, the visual clock held (night clear).
  D.region('visualClock', { at: 14.2 });
  try {
    await shotAt('gd_look_west_arch', { feet: [1.0, 0, 2.4], yaw: P / 2 - 0.3, pitch: 0.1 });
    await shotAt('gd_look_grill', { feet: [6.3, 0, 3.4], yaw: 0.3, pitch: -0.02 });
    await shotAt('gd_look_lanterns', { feet: [9.2, 0, 3.7], yaw: 0.95, pitch: -0.12 });
    await shotAt('gd_look_noren', { feet: [12.4, 0, 3.3], yaw: 0.55, pitch: -0.05 });
    await shotAt('gd_look_bench', { feet: [5.2, 0, 2.0], yaw: P - 0.45, pitch: 0.0 });
    await shotAt('gd_look_lane', { feet: [1.2, 0, 3.0], yaw: P / 2, pitch: -0.08 });
    await shotAt('gd_look_east', { feet: [18.0, 0, 2.6], yaw: P / 2 + 0.15, pitch: 0.1 });
    const vol = D.region('volumes', {});
    const gl = D.region('glare', {});
    const cr = D.region('creatures', {});
    const wd = D.region('wind', {});
    note(`volumes ${vol && vol.active}/${vol && vol.candidates}, glare candidates ${gl && gl.candidates}, creatures ${JSON.stringify(cr && cr.counts)}, wind ${wd && wd.strength} items ${wd && wd.items && wd.items.length}`);
  } finally {
    D.region('visualClock', { at: null });
  }

  // ---- The rain variant: drips through the deck gap, puddles, the rain beds.
  await D.loadRegion('gadoshita', { time: 'night', weather: 'rain' });
  await S.until('the lane in rain', () => D.state().region === 'gadoshita' && grounded(), 20);
  D.region('aiCones', { on: false });
  heard.rain = await heardAt('rain', [9.0, 0, 2.2], P / 2);
  // P7-355 trimmed every rain layer to 0.6 of its gain (RAIN_TRIM): measured here before it 0.495 deck and 0.106 gap, after 0.297 and 0.064.
  // The floors are the old 0.3 and 0.06 times that trim.
  if (!((heard.rain['sfx_amb_rain_on_deck'] ?? 0) > 0.18)) bad.push(`rain on the deck in rain ${heard.rain['sfx_amb_rain_on_deck'] ?? 0}`);
  if (!((heard.rain['sfx_amb_rain_on_metal'] ?? 0) > 0.036)) bad.push(`rain through the gap in rain ${heard.rain['sfx_amb_rain_on_metal'] ?? 0}`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);
  D.region('visualClock', { at: 14.2 });
  try {
    await shotAt('gd_look_rain_gap', { feet: [8.2, 0, 2.3], yaw: 1.22, pitch: 0.04 });
    await shotAt('gd_look_rain_izakaya', { feet: [14.9, 0, 2.1], yaw: 0.95, pitch: 0.04 });
  } finally {
    D.region('visualClock', { at: null });
  }
  return { ok: true, log, summary: { ambient, gems, heard } };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
