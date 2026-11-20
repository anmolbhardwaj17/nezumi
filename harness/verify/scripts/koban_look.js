// P5-020 koban look and sound pass checks, night rain (M35). Page-side script (the body of an async function), Medium.
// The staff stay (held where they spawn: nobody is sent anywhere new, so every run frames the same people). Timing: the gem
// is read on held visual clock phases (S.gemRanges: the failing tube over the file aisle stutters on the visual clock), shots
// hold the region's visual clock, so two builds log the same numbers.
// 1. The light gem at the stealth stations (`region('lightAt')` over 100 held phases), logged `gem night <kind> <station>
//    <value> (min max)` and returned in summary.gems. FAILS when a hidden station (under the desk island, the file aisle, the
//    file row's gap, under the lobby bench) peaks at 0.15 or more, a lit one (the hall's west, middle and east, hall_end, the
//    stairs) dips to 0.35 or less, or a dim one (the office's open floor) leaves 0.15 to 0.35. Under the monitor desk (a Hide
//    press spot) and the rest are logged. P5-020 set these with the lights: the office's and the lobby's panels light down as
//    troffers (spots), the street's glow through the glass is render only; the hall, the camera room and the wing are P5-017's.
//    `window.__kobanLookMeasure = 1` stops after the gems and returns every source and each station's blocked rays.
// 2. The look in force: the grade key `koban/night/*`, the region look, the bake applied.
// 3. Sound (heard gains over the ambience and master volumes): the tubes' hum everywhere inside, the typing and the base
//    radio's chatter at the desk island, the ceiling fan in the file aisle, the rain on the glass at the windows and the
//    front door (rain loops at the rain level), the failing tube's buzz under it, the evidence room's hum, the street at the
//    front door; no rain on glass deep in the evidence room; the reverb space `kitchen` (a hard room); the drawer clank in
//    the one-shot schedule.
// 4. Claw foley: steps on the vinyl (linoleum) floors are the hard tile takes, steps on the carpet in Mori's corner are cloth.
// 5. Life: the failing tube's flicker and the ceiling fan turning (`region('kobanLook')`); the drips off the ceiling stain
//    and the canopy (rain) and the light motion logged.
// 6. Rat height shots (HUD hidden, the visual clock held): koban_look_<office|island|windows|file_aisle|mori|camera_room|
//    hall|lobby|interrogation|keypad|evidence_room|lockers|nook|exit_vent>. verify's light check judges each.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;
const REGION = 'koban';
const MEASURE = window.__kobanLookMeasure === 1;

const STATIONS = {
  dark: [
    ['under_desk_s1', [2.9, 0, 1.85]],
    ['under_desk_n0', [1.5, 0, 2.6]],
    ['file_aisle', [6.3, 0, 4.48]],
    ['files_gap', [6.72, 0, 3.78]],
    ['under_lobby_bench', [9.25, 0, 5.2]],
  ],
  lit: [
    ['hall_w', [5.7, 0, 6.4]],
    ['hall_mid', [7.5, 0, 6.4]],
    ['hall_e', [9.6, 0, 6.4]],
    ['hall_end', [10.85, 0, 6.85]],
    ['stairs', [11.1, 1.2, 2.95]],
  ],
  dim: [
    ['office_open', [3.2, 0, 3.4]],
    ['office_east', [4.8, 0, 3.0]],
  ],
  logged: [
    // The monitor desk is a Hide press spot (P5-019 koban_staff); the camera room's light is P5-017's (the staff check).
    ['under_monitor_desk', [5.1, 0, 10.55]],
    ['office_west', [1.2, 0, 4.0]],
    ['window_sill_floor', [1.8, 0, 0.62]],
    ['mori_drawer', [7.59, 0, 0.62]],
    ['kettle', [5.5, 0, 0.7]],
    ['lobby', [9.6, 0, 2.5]],
    ['interrogation', [1.8, 0, 7.5]],
    ['camera_room', [5.0, 0, 9.4]],
    ['rack_top', [6.4, 0.62, 8.83]],
    ['ev_corridor', [10.5, 0, 8.5]],
    ['keypad', [10.58, 0.014, 10.1]],
    ['evidence_room', [8.0, 0, 9.6]],
    ['lockers_top', [6.98, 1.8, 8.6]],
    ['duct_top', [3.0, 2.55, 5.0]],
    ['nook', [-0.8, 0, 7.0]],
  ],
};

async function shotAt(name, v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.12 })) throw new Error(`${name}: cameraPlace failed`);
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
    if (!a || a.region !== REGION) return false;
    const want = a.active.filter((s) => s.inRange && s.playing !== false);
    const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === REGION);
    return want.every((s) => !loops.some((l) => l.key === s.key) || loops.some((l) => l.key === s.key && l.fade >= 0.999));
  }, 10);
  await S.waitSim(0.9);
  const st = D.audio('state');
  const vol = st.volumes.ambience * st.volumes.master;
  const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === REGION);
  const by = {};
  for (const l of loops) by[l.id] = r3((by[l.id] ?? 0) + l.gain / Math.max(1e-6, vol));
  note(`heard ${name}: ${Object.entries(by).map(([k, v]) => `${k.replace('sfx_amb_', '')} ${v}`).join(', ')}`);
  return by;
}

/** Walks the rat along `move` (stick) for `sec` of sim and returns the claw foley ids played meanwhile. */
async function walkFoley(name, feet, yaw, sec, move = [0, 1]) {
  if (!D.region('cameraPlace', { feet, yaw, pitch: 0.15 })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.4);
  D.audio('log');
  const t0 = S.clock().t;
  await S.until(`${name}: walking`, () => {
    D.input('move', move);
    return S.clock().t - t0 >= sec;
  }, sec + 4);
  D.input('move', [0, 0]);
  await S.waitSim(0.3);
  const ids = D.audio('log').events.filter((e) => e.type === 'sfx:play' && /^sfx_rat_(step|wade|land)_/.test(e.id)).map((e) => e.id);
  note(`foley ${name}: ${ids.length} sounds, ${[...new Set(ids)].join(', ') || 'none'}`);
  return ids;
}

const bad = [];
const gems = {};
const heard = {};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.loadRegion(REGION, { time: 'night', weather: 'rain' });
  await S.until('the koban at night', () => D.state().region === REGION && grounded(), 20);
  // After the load (it draws the cameras' floor cones afresh): no AI cones in the shots.
  D.region('aiCones', { on: false });
  D.region('kobanStaff', { hold: true });
  await S.waitSim(1.3);

  // ---- 1. Gems over held visual clock phases: hidden stations at their brightest, lit ones at their darkest.
  note(`night ambient ${D.region('lightInfo').ambient}`);
  const all = [...STATIONS.dark, ...STATIONS.lit, ...STATIONS.dim, ...STATIONS.logged];
  const ranges = await S.gemRanges(all);
  const pick = (list, key) => Object.fromEntries(list.map(([id]) => [id, ranges[id][key]]));
  gems.night = { dark: pick(STATIONS.dark, 'max'), lit: pick(STATIONS.lit, 'min'), dim: pick(STATIONS.dim, 'max'), logged: pick(STATIONS.logged, 'max'), ranges };
  for (const kind of ['dark', 'lit', 'dim', 'logged']) for (const [id] of STATIONS[kind]) note(`gem night ${kind} ${id} ${kind === 'lit' ? ranges[id].min : ranges[id].max} (min ${ranges[id].min} max ${ranges[id].max})`);
  for (const [id, v] of Object.entries(gems.night.dark)) if (!(v < 0.15)) bad.push(`hidden ${id} ${v} (want under 0.15)`);
  for (const [id, v] of Object.entries(gems.night.lit)) if (!(v > 0.35)) bad.push(`lit ${id} ${v} (want over 0.35)`);
  for (const [id] of STATIONS.dim) {
    const r = ranges[id];
    if (!(r.min >= 0.15 && r.max <= 0.35)) bad.push(`dim ${id} ${r.min} to ${r.max} (want 0.15 to 0.35)`);
  }
  if (MEASURE) {
    const info = D.region('lightInfo');
    const detail = Object.fromEntries(all.map(([id, p]) => [id, D.region('lightAt', { pos: p, detail: true })]));
    return { ok: true, reason: 'measure only', log, summary: { gems, sources: info.sources, ambient: info.ambient, detail, log } };
  }
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. The look in force.
  const g = D.region('grade');
  note(`grade: ${JSON.stringify(g).slice(0, 200)}`);
  if (!g || !/^koban\/night\//.test(g.key)) bad.push(`the grade on screen ${g && g.key} (want koban/night/*)`);
  const rl = D.region('regionLook');
  note(`region look: ${JSON.stringify(rl).slice(0, 300)}`);
  const bk = D.region('bake', {});
  note(`bake: ${JSON.stringify(bk).slice(0, 300)}`);
  if (!bk || !(bk.targets > 0 || bk.applied > 0 || bk.meshes > 0)) bad.push(`no bake applied (${JSON.stringify(bk).slice(0, 120)})`);
  if (bad.length) return fail(`look: ${bad.join('; ')}`);

  // ---- 3. Sound.
  heard.island = await heardAt('island', [2.6, 0, 1.15], P / 2);
  heard.windows = await heardAt('windows', [1.8, 0, 0.62], P);
  // The rain loops in range at the windows: each at the rain level (0.6 in rain).
  const rainLoops = D.audio('state').loops.filter((l) => l.channel === 'ambience' && l.region === REGION && !l.leaving && l.rain !== null && l.rain !== undefined);
  note(`rain loops at the windows: ${rainLoops.map((l) => `${l.id} rain ${l.rain}`).join(', ') || 'none'}`);
  if (!rainLoops.length) bad.push('no rain loop playing at the windows');
  for (const l of rainLoops) if (Math.abs(l.rain - 0.6) > 0.1) bad.push(`rain loop ${l.id} at rain level ${l.rain} (want 0.6 in rain)`);
  heard.aisle = await heardAt('aisle', [6.5, 0, 4.48], P / 2);
  heard.lobby = await heardAt('lobby', [9.6, 0, 0.8], P);
  heard.evidence = await heardAt('evidence', [7.6, 0, 9.4], P);
  const h = (k, id) => heard[k][id] ?? 0;
  for (const k of ['island', 'windows', 'aisle', 'lobby', 'evidence']) if (!(h(k, 'sfx_amb_koban_fluorescent_hum') >= 0.2)) bad.push(`the tubes' hum at ${k} ${h(k, 'sfx_amb_koban_fluorescent_hum')} (want 0.2 or more)`);
  if (!(h('island', 'sfx_amb_typing_keys') >= 0.15)) bad.push(`the typing at the desk island ${h('island', 'sfx_amb_typing_keys')} (want 0.15 or more)`);
  if (!(h('island', 'sfx_amb_koban_radio') >= 0.15)) bad.push(`the base radio at the desk island ${h('island', 'sfx_amb_koban_radio')} (want 0.15 or more)`);
  if (!(h('aisle', 'sfx_amb_ceiling_fan_whir') >= 0.2)) bad.push(`the ceiling fan in the file aisle ${h('aisle', 'sfx_amb_ceiling_fan_whir')} (want 0.2 or more)`);
  if (!(h('aisle', 'sfx_amb_tube_buzz_failing') >= 0.08)) bad.push(`the failing tube over the file aisle ${h('aisle', 'sfx_amb_tube_buzz_failing')} (want 0.08 or more)`);
  // P7-355 trimmed every rain layer to 0.6 of its gain (RAIN_TRIM): measured here before it 0.269 at the windows and 0.211 at the door, after 0.161 and 0.127 (ratio 0.60).
  // The floors are the old 0.15 times that trim.
  if (!(h('windows', 'sfx_amb_rain_on_window') >= 0.09)) bad.push(`the rain on the glass at the windows ${h('windows', 'sfx_amb_rain_on_window')} (want 0.09 or more)`);
  if (!(h('lobby', 'sfx_amb_rain_on_window') >= 0.09)) bad.push(`the rain on the front door's glass ${h('lobby', 'sfx_amb_rain_on_window')} (want 0.09 or more)`);
  if (!(h('lobby', 'sfx_amb_alley_street_far') >= 0.1)) bad.push(`the street at the front door ${h('lobby', 'sfx_amb_alley_street_far')} (want 0.1 or more)`);
  if (h('evidence', 'sfx_amb_rain_on_window') > 0) bad.push(`the rain on glass heard deep in the evidence room (${h('evidence', 'sfx_amb_rain_on_window')})`);
  if (!(h('evidence', 'sfx_amb_evidence_tube_hum') >= 0.15)) bad.push(`the evidence room's tube hum ${h('evidence', 'sfx_amb_evidence_tube_hum')} (want 0.15 or more)`);
  const st = D.audio('state');
  note(`reverb: ${JSON.stringify(st.reverb).slice(0, 200)}`);
  if (!st.reverb || st.reverb.space !== 'kitchen') bad.push(`the reverb space ${st.reverb && st.reverb.space} (want kitchen)`);
  const oneShots = (st.ambience.oneShots || []).map((o) => o.id);
  note(`one-shots scheduled: ${oneShots.join(', ')}`);
  if (!oneShots.includes('sfx_amb_drawer_clank_far')) bad.push('sfx_amb_drawer_clank_far not in the one-shot schedule');
  note(`music: ${JSON.stringify(st.music).slice(0, 240)}`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);

  // ---- 4. Claw foley: the vinyl floors (linoleum: the hard tile takes) and the carpet in Mori's corner (cloth).
  const lino = await walkFoley('office_vinyl', [3.2, 0, 3.6], P / 2, 1.0);
  const linoSteps = lino.filter((id) => /^sfx_rat_step_/.test(id));
  if (!linoSteps.length) bad.push('no steps on the office vinyl');
  else if (!linoSteps.every((id) => /^sfx_rat_step_tile_[abc]$/.test(id))) bad.push(`steps on the office vinyl: ${[...new Set(linoSteps)].join(', ')} (want the tile takes)`);
  const carpet = await walkFoley('mori_carpet', [6.6, 0, 0.35], P / 2, 0.8);
  const carpetSteps = carpet.filter((id) => /^sfx_rat_step_/.test(id));
  if (!carpetSteps.some((id) => /^sfx_rat_step_cloth_[abc]$/.test(id))) bad.push(`steps on the carpet in Mori's corner: ${[...new Set(carpetSteps)].join(', ') || 'none'} (want cloth)`);
  if (bad.length) return fail(`foley: ${bad.join('; ')}`);

  // ---- 5. Life.
  const lm = D.region('lightMotion');
  note(`light motion: ${JSON.stringify(lm).slice(0, 300)}`);
  const parts = D.region('particles');
  note(`particles: ${JSON.stringify(parts).slice(0, 500)}`);
  const ki = D.region('kobanLook');
  note(`koban look: ${JSON.stringify(ki).slice(0, 300)}`);
  if (!ki || !(ki.fanTurns > 0)) bad.push(`the ceiling fan is not turning (${JSON.stringify(ki)})`);
  if (bad.length) return fail(`life: ${bad.join('; ')}`);

  // ---- 6. Rat height shots.
  D.region('visualClock', { at: 2.0 });
  await shotAt('koban_look_office', { feet: [3.2, 0, 3.4], yaw: P - 0.4, pitch: 0.1 });
  await shotAt('koban_look_island', { feet: [2.2, 0, 3.4], yaw: P, pitch: 0.08 });
  await shotAt('koban_look_windows', { feet: [1.8, 0, 0.62], yaw: P, pitch: -0.3 });
  await shotAt('koban_look_file_aisle', { feet: [5.7, 0, 4.48], yaw: P / 2, pitch: -0.05 });
  await shotAt('koban_look_mori', { feet: [6.3, 0, 0.45], yaw: P / 2 - 0.3, pitch: 0.12 });
  await shotAt('koban_look_camera_room', { feet: [5.0, 0, 9.4], yaw: 0.5, pitch: 0.05 });
  await shotAt('koban_look_hall', { feet: [4.6, 0, 6.4], yaw: P / 2, pitch: 0.08 });
  await shotAt('koban_look_lobby', { feet: [9.6, 0, 4.7], yaw: P - 0.25, pitch: 0.05 });
  await shotAt('koban_look_interrogation', { feet: [2.6, 0, 7.4], yaw: -0.5, pitch: 0.08 });
  await shotAt('koban_look_keypad', { feet: [10.58, 0.014, 10.1], yaw: -P / 2, pitch: 0.2 });
  await shotAt('koban_look_evidence_room', { feet: [8.9, 0, 10.38], yaw: P + 0.1, pitch: 0.1 });
  await shotAt('koban_look_lockers', { feet: [8.0, 0, 9.3], yaw: P, pitch: 0.05 });
  await shotAt('koban_look_nook', { feet: [-0.75, 0, 7.6], yaw: P - 0.35, pitch: 0.2 });
  await shotAt('koban_look_exit_vent', { feet: [-0.85, 0, 9.9], yaw: 0, pitch: 0.12 });
  D.region('visualClock', { at: null });


  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { gems, heard, log } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  try {
    D.region('visualClock', { at: null });
    D.region('kobanStaff', { hold: false });
  } catch (_) {
    /* the region may be gone */
  }
}
