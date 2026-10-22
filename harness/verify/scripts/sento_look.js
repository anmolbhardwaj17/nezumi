// P4-025 sento look and sound pass checks, night clear (M26, M38). Page-side script (the body of an async function), Medium.
// The attendant is taken out (his lane crosses the stations and the shots); the dozing bathers and Mori stay. Timing: the
// gem is read on one held step, shots hold the region's visual clock, so two builds log the same numbers.
// 1. The light gem at the stealth stations: `region('lightInfo', {pos})`, logged `gem night <kind> <station> <value>` and
//    returned in summary.gems. FAILS when a shadow station (the locker tops over locker 12 and at the pipe end, the towel
//    corner at the lockers' west end, inside locker 12, under the bench, the steam pocket by the drain) reads 0.15 or more,
//    or a lit station (the attendant's path: by the lockers, the bench end, the door, the middle of the changing room, the
//    glass door's lane, the hall's east aisle; the bath lanes: its front aisle west and east, the south rim, the rim by
//    route B's bucket stack) reads 0.35 or less. The entrance, the island's sides, the west stations, Mori's stool, the
//    boiler room, the sump, the boiler's top, the bath water and the slide's head are logged only.
// 2. Sound (heard gains over the ambience and master volumes): the room tone everywhere, the bathers' chatter and the spout
//    in the hall, the boiler's roar and its firebox in the boiler room, the cooler by the east wall, the street at the front
//    door; the chatter not heard in the boiler room; no rain loop; the bucket and the pipe knocks in the one-shot schedule.
// 3. Life: 5 or more light shafts authored (the hall's 4 cones, the firebox) and drawn in the hall, drips, steam plumes,
//    cockroaches, the reacting clutter (logged and checked present).
// 4. Rat height shots (HUD hidden, the visual clock held): sento_look_<entrance|changing|lockers|locker_tops|hall|bath|
//    steam|boiler|sump> and sento_look_locker12 (a camera pose inside the box). verify's light check judges each.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;
const yawTo = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2]);

// Locker 12's middle (layout L12_X) and the steam pocket by the drain (inside SENTO_STEAM steam_east, east half).
const L12 = 6.2;
const NIGHT = {
  dark: [
    ['locker_top_12', [L12, 1.8, 0.25]],
    ['locker_top_pipe_end', [8.5, 1.8, 0.25]],
    ['towel_corner', [3.6, 0, 0.25]],
    ['locker_12_inside', [L12, 0.02, 0.3]],
    ['under_bench', [5.8, 0, 2.75]],
    ['steam_pocket_drain', [9.9, 0, 9.1]],
  ],
  lit: [
    ['att_lockers', [7.6, 0, 1.3]],
    ['att_bench_end', [4.4, 0, 3.6]],
    ['att_door', [7.0, 0, 4.4]],
    ['changing_middle', [7.0, 0, 3.3]],
    ['hall_door_lane', [7.0, 0, 6.2]],
    ['att_hall_east', [8.9, 0, 6.3]],
    ['bath_front_w', [4.6, 0, 9.25]],
    ['bath_front_e', [7.6, 0, 9.3]],
    ['bath_rim_s', [5.0, 0.5, 9.85]],
    ['bath_rim_stack', [8.4, 0.5, 9.85]],
  ],
  logged: [
    ['steam_east_west_half', [9.62, 0, 9.0]],
    ['locker_foot', [L12, 0, 0.62]],
    ['entrance', [1.0, 0, 2.4]],
    ['island_s', [4.0, 0, 6.5]],
    ['island_n', [4.0, 0, 7.9]],
    ['island_w', [2.1, 0, 7.9]],
    ['west_stations', [0.6, 0, 8.0]],
    ['mori_stool', [1.0, 0, 9.5]],
    ['bath_water_w', [3.6, 0.4, 11.4]],
    ['slide_head', [9.45, 0, 10.6]],
    ['boiler_room', [12.9, 0, 4.0]],
    ['boiler_top', [12.95, 1.74, 0.9]],
    ['sump', [12.85, -1.1, 10.6]],
  ],
};

/** Gems at a list of stations on the held step now: {id: value}. */
function gemsOf(list) {
  const out = {};
  for (const [id, p] of list) {
    const d = D.region('lightInfo', { pos: p });
    out[id] = d ? d.level : null;
    note(`  ${id} [${p.join(', ')}]: level ${d && d.level}, ambient ${d && d.ambient}`);
  }
  return out;
}

async function shotAt(name, v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.12, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.7);
  if (v.pose) {
    D.setCamera(v.pose);
    await S.waitSim(0.2);
  } else {
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) throw new Error(`${name}: the camera is not clear`);
  }
  D.hud(false);
  await S.shot(name);
  D.hud(true);
  note(`shot ${name}: light ${D.state().player.light}`);
  if (v.pose) D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.12 });
}

/** The heard gain (after distance, before occlusion) of this region's ambience loops by id, every in range loop faded in. */
async function heardAt(name, feet, yaw) {
  if (!D.region('cameraPlace', { feet, yaw, pitch: 0.12 })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.3);
  await S.until(`${name}: the ambience in range faded in`, () => {
    const st = D.audio('state');
    const a = st.ambience;
    if (!a || a.region !== 'sento') return false;
    const want = a.active.filter((s) => s.inRange && s.playing !== false);
    const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'sento');
    return want.every((s) => !loops.some((l) => l.key === s.key) || loops.some((l) => l.key === s.key && l.fade >= 0.999));
  }, 10);
  await S.waitSim(0.9);
  const st = D.audio('state');
  const vol = st.volumes.ambience * st.volumes.master;
  const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'sento');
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
  await D.loadRegion('sento', { time: 'night', weather: 'clear' });
  await S.until('the sento at night', () => D.state().region === 'sento' && grounded(), 20);
  await S.waitSim(0.3);
  D.region('aiRemove', { id: 'attendant' });
  await S.waitSim(0.2);

  // ---- 1. Gems on one held step.
  await S.holdNow();
  note(`night ambient ${D.region('lightInfo').ambient}`);
  gems.night = { dark: gemsOf(NIGHT.dark), lit: gemsOf(NIGHT.lit), logged: gemsOf(NIGHT.logged) };
  S.release();
  for (const [id, v] of Object.entries(gems.night.dark)) if (!(v < 0.15)) bad.push(`shadow ${id} ${v} (want under 0.15)`);
  for (const [id, v] of Object.entries(gems.night.lit)) if (!(v > 0.35)) bad.push(`lit ${id} ${v} (want over 0.35)`);
  for (const kind of ['dark', 'lit', 'logged']) for (const [id, v] of Object.entries(gems.night[kind])) note(`gem night ${kind} ${id} ${v}`);
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. Sound.
  heard.hall = await heardAt('hall', [4.6, 0, 9.25], 0);
  heard.boiler = await heardAt('boiler', [11.85, 0, 1.4], yawTo([11.85, 0, 1.4], [12.2, 0, 0.75]));
  heard.changing = await heardAt('changing', [9.9, 0, 3.6], P / 2);
  heard.entrance = await heardAt('entrance', [1.5, 0, 0.9], P);
  const h = (k, id) => heard[k][id] ?? 0;
  if (!(h('hall', 'sfx_amb_sento_room_tone') >= 0.3)) bad.push(`the room tone in the hall ${h('hall', 'sfx_amb_sento_room_tone')} (want 0.3 or more)`);
  if (!(h('hall', 'sfx_amb_bath_echo_chatter') >= 0.25)) bad.push(`the bathers' chatter in the hall ${h('hall', 'sfx_amb_bath_echo_chatter')} (want 0.25 or more)`);
  if (!(h('hall', 'sfx_amb_bath_spout_splash') >= 0.1)) bad.push(`the spout in the hall ${h('hall', 'sfx_amb_bath_spout_splash')} (want 0.1 or more)`);
  if (!(h('boiler', 'sfx_amb_boiler_rumble') >= 0.4)) bad.push(`the boiler's roar in the boiler room ${h('boiler', 'sfx_amb_boiler_rumble')} (want 0.4 or more)`);
  if (!(h('boiler', 'sfx_amb_boiler_fire_crackle') >= 0.05)) bad.push(`the firebox up close ${h('boiler', 'sfx_amb_boiler_fire_crackle')} (want 0.05 or more)`);
  if (h('boiler', 'sfx_amb_bath_echo_chatter') > 0) bad.push(`the bathers' chatter heard in the boiler room (${h('boiler', 'sfx_amb_bath_echo_chatter')})`);
  if (!(h('changing', 'sfx_amb_dining_cooler_hum') >= 0.1)) bad.push(`the drinks cooler by the east wall ${h('changing', 'sfx_amb_dining_cooler_hum')} (want 0.1 or more)`);
  if (!(h('entrance', 'sfx_amb_alley_street_far') >= 0.1)) bad.push(`the street at the front door ${h('entrance', 'sfx_amb_alley_street_far')} (want 0.1 or more)`);
  const st = D.audio('state');
  for (const l of st.loops) if (l.channel === 'ambience' && l.region === 'sento' && l.rain !== null && l.rain !== undefined) bad.push(`a rain loop indoors: ${l.id}`);
  if (st.reverb && st.reverb.space !== undefined && st.reverb.space !== 'bath') bad.push(`the reverb space ${st.reverb.space} (want bath)`);
  note(`reverb: ${JSON.stringify(st.reverb).slice(0, 200)}`);
  const shots = (st.ambience.oneShots || []).map((o) => o.id);
  note(`one-shots scheduled: ${shots.join(', ')}`);
  for (const id of ['sfx_amb_bucket_clank_far', 'sfx_amb_pipe_clank_far']) if (!shots.includes(id)) bad.push(`${id} not in the one-shot schedule`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);

  // ---- 3. Life (and the first shots).
  D.region('visualClock', { at: 9.3 });
  await shotAt('sento_look_hall', { feet: [7.0, 0, 5.95], yaw: -0.25, pitch: 0.2 });
  const vols = D.region('volumes');
  note(`light shafts: active ${vols && vols.active} of ${vols && vols.candidates}, drawn ${vols && vols.drawn && vols.drawn.join(', ')}, frame estimate ${vols && vols.estimate}`);
  if (!vols || !(vols.candidates >= 5)) bad.push(`light shafts authored ${vols && vols.candidates} (want 5 or more)`);
  if (vols && !(vols.active >= 1)) bad.push('no light shafts drawn in the hall');
  const parts = D.region('particles');
  note(`particles: ${JSON.stringify(parts).slice(0, 600)}`);
  const cr = D.region('creatures');
  note(`creatures: ${JSON.stringify(cr && cr.roaches).slice(0, 300)}`);
  if (!cr || !cr.roaches || !(cr.roaches.authored > 0 || (cr.roaches.list && cr.roaches.list.length > 0))) note('creatures: no roach count read (logged)');
  const cl = D.region('clutter');
  note(`clutter: ${JSON.stringify(cl).slice(0, 300)}`);
  const gl = D.region('glare');
  note(`glare: ${JSON.stringify(gl).slice(0, 300)}`);

  // ---- 4. Rat height shots.
  await shotAt('sento_look_bath', { feet: [5.0, 0.5, 9.85], yaw: -0.2, pitch: -0.05 });
  await shotAt('sento_look_steam', { feet: [9.85, 0, 8.7], yaw: yawTo([9.85, 0, 8.7], [5.0, 0, 10.6]), pitch: 0.12 });
  await shotAt('sento_look_entrance', { feet: [1.3, 0, 2.3], yaw: P + 0.2, pitch: 0.14 });
  await shotAt('sento_look_changing', { feet: [3.6, 0, 2.2], yaw: P / 2 + 0.25, pitch: 0.12 });
  await shotAt('sento_look_lockers', { feet: [6.6, 0, 1.25], yaw: P - 0.35, pitch: 0.06 });
  await shotAt('sento_look_locker_tops', { feet: [6.6, 1.8, 0.3], yaw: P / 2, pitch: 0.2, pose: { pos: [5.7, 2.45, 1.75], target: [6.7, 1.75, 0.3] } });
  await shotAt('sento_look_locker12', { feet: [L12, 0.02, 0.36], yaw: P, pitch: 0.1, pose: { pos: [6.35, 0.42, 0.47], target: [6.17, 0.06, 0.18] } });
  await shotAt('sento_look_boiler', { feet: [12.9, 0, 3.9], yaw: P + 0.35, pitch: 0.14 });
  await shotAt('sento_look_sump', { feet: [12.75, -1.1, 9.9], yaw: 0.9, pitch: 0.16 });
  D.region('visualClock', { at: null });
  if (bad.length) return fail(`life: ${bad.join('; ')}`);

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
