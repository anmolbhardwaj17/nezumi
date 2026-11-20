// P6-016 Kujo facility look and sound pass, part 1 (M43 night clear, M44 night storm). Page side (an async function body),
// lockstep. `window.__kujoLook` picks the part: 'clear' (Medium), 'storm' (Medium), 'high' (High: the wet floor's SSR), 'music'
// (M43: a debug region plays no music).
// clear and storm:
// 1. The light gem at the stealth stations (`region('lightAt')` over held phases), logged `gem <kind> <station> <value>`:
//    FAILS when a hidden station peaks at 0.15 or more, a lit one dips to 0.35 or less, or a dim one leaves 0.15 to 0.35.
//    `window.__kujoLookMeasure = 1` stops after the gems and returns the sources.
// 2. The red lamps: the gem at the chamber's mouth equals itself with the lamp at full and off (render only, P5-108), the lamps'
//    light is `noLight` and `bakeSkip`.
// 3. The look in force: the grade key kujo_facility/night/*, the bake and the probes applied (state `applied`), the wet floor
//    held at its mirror share with cards only in the cage room (no card over x 15), AO.
// 4. Sound (heard gains): the ventilation everywhere, the caged rats in the cage room and not in the lab, the fan box, the duct's
//    air on the trunk, the hood, the conveyor through the wall; in the storm the rain loops at the rain level 1 (the roof
//    everywhere, the skylights in the lab and the cage room); the reverb space `vault`; the one shots in the schedule.
// 5. Rat height shots (visual clock held): kujo_look[_storm]_<lab|bench|hood|corridor|chamber|cage_aisle|cross_aisle|r3_top|
//    hose|tetsu|monitors|trunk|prisoners>. verify's light check judges each.
// storm only:
// 6. The flash's step on held frames (`region('storm', {pin})`, `frameGrab`) in the lab and the cage room: FAILS at a mean
//    luminance step of 0.15 or more (the TECH.md photosensitive limit) or over 1% near white. The gem pinned at the peak equals
//    the gem off. Shots kujo_storm_flash_<cage|lab>.
// 7. The schedule as played: 40 s of sim: at least 2 flashes, gaps of 8 s or more, a thunder roll per flash from the dock's
//    door (`sfx_amb_thunder_far`, 0.8 to 2.6 s after it); the no flashing setting holds the level at 0, the thunder still rolls.
// high: the SSR on at the region's share, the cage floor mirrors (the frame's lower half differs with the SSR off) and the lab
//    floor does not; shots kujo_high_<cage_aisle|cage_east|lab>.
// music: the bed mus_stealth_kujo_facility in the mission scene, the tension layer the gas layer: its gain 0 far from a working
//    chamber, 0.7 at a chamber in its warning, the vault reverb.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const REGION = 'kujo_facility';
const MODE = window.__kujoLook || 'clear';
const MEASURE = window.__kujoLookMeasure === 1;
const PREFIX = MODE === 'storm' ? 'kujo_look_storm' : 'kujo_look';

const STATIONS = {
  dark: [
    ['under_lab_table', [1.3, 0, 8.2]],
    ['under_tetsu_table', [24.42, 0, 4.5]],
    ['trunk_top_lab', [6.0, 3.3, 4.5]],
  ],
  lit: [
    ['aisle_mid', [19.6, 0, 4.5]],
    ['aisle_east', [22.2, 0, 4.5]],
    ['lab_south', [4.4, 0, 2.2]],
  ],
  dim: [
    ['lab_north', [4.4, 0, 8.0]],
    ['tetsu_cage', [23.85, 0, 4.5]],
    ['r3_r4_aisle', [18.2, 0, 8.6]],
    ['bench_side', [2.6, 0, 5.4]],
  ],
  logged: [
    ['canisters', [0.32, 0, 2.2]],
    ['fan_box_top', [16.0, 3.3, 4.8]],
    ['cross_aisle', [20.1, 0, 2.35]],
    ['gas_mouth', [9.75, 0, 3.51]],
    ['gas_chamber', [9.65, 0, 4.5]],
    ['cage_door', [15.6, 0, 4.5]],
    ['r2a_top', [17.5, 1.2, 2.35]],
    ['r2b_top', [22.0, 1.2, 2.35]],
    ['r3_top', [23.45, 1.2, 6.65]],
    ['hose_foot', [24.03, 0, 3.15]],
    ['lab_bench', [4.6, 0.92, 6.05]],
    ['tray_east', [20.0, 3.3, 6.65]],
    ['by_monitors', [15.8, 0, 8.0]],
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

const lumOf = (g) => {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  let sum = 0;
  let white = 0;
  const n = g.rgb.length / 3;
  for (let i = 0; i < g.rgb.length; i += 3) {
    const r = g.rgb[i];
    const gg = g.rgb[i + 1];
    const b = g.rgb[i + 2];
    sum += 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
    if (r > 245 && gg > 245 && b > 245) white++;
  }
  return { mean: sum / n, white: white / n };
};
const grab = async (w = 240) => lumOf(await D.region('frameGrab', { w }));

const bad = [];
const gems = {};
const heard = {};

async function runGems() {
  const all = [...STATIONS.dark, ...STATIONS.lit, ...STATIONS.dim, ...STATIONS.logged];
  const ranges = await S.gemRanges(all, { phases: [0.5, 1.5, 2.5, 3.5] });
  const pick = (list, k) => Object.fromEntries(list.map(([id]) => [id, ranges[id][k]]));
  gems.dark = pick(STATIONS.dark, 'max');
  gems.lit = pick(STATIONS.lit, 'min');
  gems.dim = pick(STATIONS.dim, 'max');
  gems.logged = pick(STATIONS.logged, 'max');
  for (const kind of ['dark', 'lit', 'dim', 'logged']) for (const [id] of STATIONS[kind]) note(`gem ${kind} ${id} ${ranges[id].min} to ${ranges[id].max}`);
  for (const [id, v] of Object.entries(gems.dark)) if (!(v < 0.15)) bad.push(`hidden ${id} ${v} (want under 0.15)`);
  for (const [id, v] of Object.entries(gems.lit)) if (!(v > 0.35)) bad.push(`lit ${id} ${v} (want over 0.35)`);
  for (const [id] of STATIONS.dim) {
    const a = ranges[id];
    if (!(a.min >= 0.15 && a.max <= 0.35)) bad.push(`dim ${id} ${a.min} to ${a.max} (want 0.15 to 0.35)`);
  }
}

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'access.lightning', value: true });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);

  if (MODE === 'music') {
    await S.until('the mission bed', () => D.audio('state').music && D.audio('state').music.track === 'mus_stealth_kujo_facility', 12);
    const layer = (id) => (D.audio('state').music.layers || []).find((l) => l.layer === id || l.name === id);
    note(`music at the start: ${JSON.stringify(D.audio('state').music).slice(0, 400)}`);
    const st0 = D.audio('state');
    if (!st0.reverb || st0.reverb.space !== 'vault') bad.push(`the reverb space ${st0.reverb && st0.reverb.space} (want vault)`);
    // Far from the chambers: the layer stays out.
    D.region('gasCycle', { seek: 'warning', id: 'gas_south', at: 0.2, hold: true });
    D.region('cameraPlace', { feet: [1.5, 0, 6.5], yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.5);
    const far = await S.until('the tension layer out far from the chambers', () => {
      const m = D.audio('state').music;
      const t = (m.layers || []).find((l) => l.layer === 'tension');
      return !t || t.target === 0 || t.gain === 0;
    }, 8);
    note(`far: ${JSON.stringify(layer('tension') || null)}`);
    // At the corridor's head, the chamber held in its warning: the gas layer comes up.
    D.region('cameraPlace', { feet: [9.65, 0, 4.5], yaw: P / 2, pitch: 0.1 });
    await S.waitSim(0.3);
    await S.until('the gas layer up at a working chamber', () => {
      const t = (D.audio('state').music.layers || []).find((l) => l.layer === 'tension');
      return t && t.id === 'mus_facility_gas_tension_layer' && t.target >= 0.69;
    }, 8);
    const near = layer('tension');
    note(`near: ${JSON.stringify(near)}`);
    // Safe phase: out again.
    D.region('gasCycle', { seek: 'safe', id: 'gas_south', at: 0.2, hold: true });
    await S.until('the gas layer out in the safe phase', () => {
      const t = (D.audio('state').music.layers || []).find((l) => l.layer === 'tension');
      return !t || t.target === 0;
    }, 8);
    D.region('gasCycle', { hold: false });
    return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { far, near, log } };
  }

  D.region('aiCones', { on: false });

  if (MODE === 'high') {
    const r = D.region('reflections');
    note(`reflections: ${JSON.stringify(r).slice(0, 300)}`);
    if (!r || r.mode !== 'ssr') bad.push(`High mode ${r && r.mode} (want ssr)`);
    if (!r || !(r.strength > 0.5)) bad.push(`the SSR's strength ${r && r.strength}`);
    D.region('visualClock', { at: 2.0 });
    await shotAt('kujo_high_cage_aisle', { feet: [17.0, 0, 4.5], yaw: P / 2, pitch: 0.06 });
    await shotAt('kujo_high_cage_east', { feet: [23.0, 0, 4.5], yaw: -P / 2, pitch: 0.06 });
    await shotAt('kujo_high_cage_north', { feet: [19.0, 0, 8.6], yaw: P / 2 + 0.1, pitch: 0.06 });
    await shotAt('kujo_high_lab', { feet: [7.5, 0, 6.0], yaw: -P / 2 - 0.2, pitch: 0.06 });
    D.region('visualClock', { at: null });
    return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { reflections: r, log } };
  }

  // ---- 1. The gems.
  await runGems();
  if (MEASURE) {
    const info = D.region('lightInfo', { pos: [20, 0, 4.5] });
    return { ok: true, reason: 'measure only', log, summary: { gems, info, log } };
  }
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. The red lamps: render only.
  {
    const mouth = [9.75, 0, 3.51];
    D.region('gasCycle', { seek: 'safe', id: 'gas_south', at: 0.5, hold: true });
    await S.waitSim(0.2);
    const off = D.region('lightAt', { pos: mouth });
    D.region('gasCycle', { seek: 'warning', id: 'gas_south', at: 0.5, hold: true });
    await S.waitSim(0.2);
    const on = D.region('lightAt', { pos: mouth });
    const lamps = D.region('gasCycle').lamps;
    note(`red lamp gem: off ${off}, warning ${on}, lamps ${JSON.stringify(lamps).slice(0, 240)}`);
    gems.lamp = { off, on };
    if (Math.abs(off - on) > 0.001) bad.push(`the red lamp moves the gem (${off} to ${on})`);
    D.region('gasCycle', { hold: false });
  }

  // ---- 3. The look in force.
  const g = D.region('grade');
  note(`grade: ${JSON.stringify(g).slice(0, 200)}`);
  if (!g || !/^kujo_facility\/night\//.test(g.key)) bad.push(`the grade on screen ${g && g.key} (want kujo_facility/night/*)`);
  const bk = D.region('bake');
  note(`bake: ${JSON.stringify(bk).slice(0, 300)}`);
  if (!bk || bk.state !== 'applied') bad.push(`bake state ${bk && bk.state} (want applied)`);
  const pr = D.region('probes');
  note(`probes: ${JSON.stringify(pr).slice(0, 200)}`);
  const rf = D.region('reflections');
  note(`reflections: ${JSON.stringify(rf).slice(0, 300)}`);
  if (!rf || rf.mode !== 'cards' || !(rf.strength > 0.5)) bad.push(`the wet floor's cards ${JSON.stringify(rf).slice(0, 80)}`);
  if (rf && rf.cards && rf.cards.names.some((n) => /^kujo_static/.test(n))) bad.push('a card from a dry room (tubes and console are off the cards)');
  if (bad.length) return fail(`look: ${bad.join('; ')}`);

  // ---- 4. Sound.
  heard.lab = await heardAt('lab', [4.4, 0, 7.6], P / 2);
  heard.trunk = await heardAt('trunk', [6.0, 3.3, 4.5], P / 2);
  heard.corridor = await heardAt('corridor', [9.65, 0, 4.5], P / 2);
  heard.cages = await heardAt('cages', [19.6, 0, 4.5], P / 2);
  const h = (k, id) => heard[k][id] ?? 0;
  for (const k of ['lab', 'trunk', 'corridor', 'cages']) if (!(h(k, 'sfx_amb_facility_vent_hum') >= 0.3)) bad.push(`the ventilation at ${k} ${h(k, 'sfx_amb_facility_vent_hum')} (want 0.3 or more)`);
  if (!(h('cages', 'sfx_amb_cage_room_rats') >= 0.3)) bad.push(`the caged rats in the cage room ${h('cages', 'sfx_amb_cage_room_rats')} (want 0.3 or more)`);
  if (h('lab', 'sfx_amb_cage_room_rats') > 0.02) bad.push(`the caged rats heard in the lab (${h('lab', 'sfx_amb_cage_room_rats')})`);
  if (!(h('trunk', 'sfx_amb_duct_draft') >= 0.2)) bad.push(`the duct's air on the trunk ${h('trunk', 'sfx_amb_duct_draft')} (want 0.2 or more)`);
  if (!(h('cages', 'sfx_amb_exhaust_fan') + h('corridor', 'sfx_amb_exhaust_fan') > 0.02)) bad.push('no fan box');
  if (!(h('cages', 'sfx_amb_conveyor_loop') >= 0.02)) bad.push(`the conveyor's machinery ${h('cages', 'sfx_amb_conveyor_loop')}`);
  if (MODE === 'storm') {
    // P7-355 trimmed every rain layer to 0.6 of its gain (RAIN_TRIM): measured here before it 0.378 lab, 0.409 corridor, 0.365 cages (roof) and 0.214 cages (skylight),
    // after 0.227, 0.246, 0.218 and 0.128 (ratio 0.60). The floors are the old 0.3 and 0.1 times that trim (P7-379).
    for (const k of ['lab', 'corridor', 'cages']) if (!(h(k, 'sfx_amb_rain_on_metal') >= 0.18)) bad.push(`the rain on the roof at ${k} ${h(k, 'sfx_amb_rain_on_metal')} (want 0.18 or more)`);
    if (!(h('cages', 'sfx_amb_rain_on_window') >= 0.06)) bad.push(`the rain on the cage room's skylight ${h('cages', 'sfx_amb_rain_on_window')}`);
    const rain = D.audio('state').loops.filter((l) => l.channel === 'ambience' && l.region === REGION && !l.leaving && l.rain !== null && l.rain !== undefined);
    note(`rain loops: ${rain.map((l) => `${l.id} rain ${l.rain}`).join(', ') || 'none'}`);
    if (!rain.length) bad.push('no rain loop');
    for (const l of rain) if (Math.abs(l.rain - 1) > 0.1) bad.push(`rain loop ${l.id} at level ${l.rain} (want 1 in the storm)`);
  } else if (h('cages', 'sfx_amb_rain_on_metal') > 0 || h('cages', 'sfx_amb_rain_on_window') > 0) bad.push('rain heard on a clear night');
  const st = D.audio('state');
  note(`reverb: ${JSON.stringify(st.reverb).slice(0, 200)}`);
  if (!st.reverb || st.reverb.space !== 'vault') bad.push(`the reverb space ${st.reverb && st.reverb.space} (want vault)`);
  const oneShots = (st.ambience.oneShots || []).map((o) => o.id);
  note(`one-shots scheduled: ${oneShots.join(', ')}`);
  for (const id of ['sfx_cage_bars_rattle', 'sfx_amb_pipe_clank_far']) if (!oneShots.includes(id)) bad.push(`${id} not in the one-shot schedule`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);

  // ---- 6, 7. The storm.
  if (MODE === 'storm') {
    const st0 = D.region('storm');
    if (!st0 || st0.on !== true) throw new Error(`no storm: ${JSON.stringify(st0)}`);
    note(`storm: ${JSON.stringify(st0).slice(0, 400)}`);
    const steps = {};
    for (const [name, feet, yaw, pitch] of [['cage', [17.0, 0, 4.5], P / 2, 0.3], ['lab', [6.8, 0, 6.8], -P / 2 - 0.5, 0.3]]) {
      D.region('storm', { pin: 0 });
      if (!D.region('cameraPlace', { feet, yaw, pitch })) throw new Error('cameraPlace failed');
      await S.waitSim(0.7);
      D.region('visualClock', { at: 2.0 });
      await S.waitSim(0.1);
      const offF = await grab();
      const gemOff = D.state().player.light;
      D.region('storm', { pin: 1 });
      await S.waitSim(0.1);
      const peak = await grab();
      const gemPeak = D.state().player.light;
      D.hud(false);
      await S.shot(`kujo_storm_flash_${name}`);
      D.hud(true);
      D.region('storm', { pin: 0 });
      D.region('visualClock', { at: null });
      const step = peak.mean - offF.mean;
      steps[name] = { off: r3(offF.mean), peak: r3(peak.mean), step: r3(step), white: r3(peak.white), gemOff, gemPeak };
      note(`flash ${name}: ${JSON.stringify(steps[name])}`);
      if (!(Math.abs(step) < 0.15)) bad.push(`the flash's step ${name} ${r3(step)} (want under 0.15)`);
      if (!(step > 0.01)) bad.push(`the flash barely shows at ${name} (${r3(step)})`);
      if (peak.white > 0.01) bad.push(`the flash blows out ${name}: ${r3(peak.white)} near white`);
      if (Math.abs(gemOff - gemPeak) > 0.002) bad.push(`the flash moves the gem at ${name} (${gemOff} to ${gemPeak})`);
    }
    D.region('storm', { pin: null });
    // The schedule as played.
    D.audio('log');
    const t0 = S.clock().t;
    const flashes = [];
    let lit = false;
    await S.until('40 s of sim', () => {
      const l = D.region('storm').level;
      const on = l > 0.3;
      if (on && !lit) flashes.push(r3(S.clock().t));
      lit = on;
      return S.clock().t - t0 >= 40;
    }, 60);
    const events = D.audio('log').events.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_amb_thunder_far');
    const gaps = flashes.slice(1).map((x, i) => r3(x - flashes[i]));
    const si = D.region('storm');
    note(`schedule: flashes ${flashes.join(', ')} gaps ${gaps.join(', ')}; thunder ${events.length}, at ${JSON.stringify(si.lastRumble)}`);
    if (flashes.length < 2) bad.push(`${flashes.length} flashes in 40 s`);
    if (gaps.some((g2) => g2 < 7.5)) bad.push(`a flash gap under 8 s: ${gaps.join(', ')}`);
    if (!events.length) bad.push('no thunder');
    if (si.lastRumble && !(si.lastRumble.pos[2] > 18)) bad.push(`the thunder's place ${si.lastRumble.pos}`);
    // The no flashing setting: the level stays 0, the thunder still rolls.
    D.ui('setting', { path: 'access.lightning', value: false });
    const r0 = D.region('storm').rumbles;
    let maxLevel = 0;
    const t1 = S.clock().t;
    await S.until('15 s of sim, no flashing', () => {
      maxLevel = Math.max(maxLevel, D.region('storm').level);
      return S.clock().t - t1 >= 15;
    }, 25);
    D.ui('setting', { path: 'access.lightning', value: true });
    const r1 = D.region('storm').rumbles;
    note(`no flashing: level ${maxLevel}, thunder ${r1 - r0}`);
    if (maxLevel > 0) bad.push(`a flash with lightning off (${maxLevel})`);
    if (!(r1 > r0)) bad.push('no thunder with lightning off');
    if (bad.length) return fail(`storm: ${bad.join('; ')}`);
    D.region('storm', { pin: 0 });
    heard.flash = steps;
  }

  // ---- 5. Rat height shots.
  D.region('visualClock', { at: 2.0 });
  const views = [
    ['lab', { feet: [6.2, 0, 7.6], yaw: P + 0.7, pitch: 0.08 }],
    ['bench', { feet: [4.6, 0.92, 6.05], yaw: P / 2, pitch: 0.15 }],
    ['hood', { feet: [3.0, 0, 3.2], yaw: P - 0.6, pitch: 0.1 }],
    ['corridor', { feet: [8.2, 0, 4.5], yaw: P / 2, pitch: 0.1 }],
    ['chamber', { feet: [9.75, 0, 3.51], yaw: P / 2, pitch: 0.12 }],
    ['cage_aisle', { feet: [15.6, 0, 4.5], yaw: P / 2, pitch: 0.12 }],
    ['cross_aisle', { feet: [19.35, 1.2, 2.35], yaw: P / 2, pitch: 0.3 }],
    ['r3_top', { feet: [23.45, 1.2, 6.65], yaw: P / 2, pitch: 0.2 }],
    ['hose', { feet: [23.9, 1.2, 2.35], yaw: P / 2, pitch: 0.25 }],
    ['tetsu', { feet: [23.85, 0, 4.5], yaw: P / 2, pitch: 0.15 }],
    ['monitors', { feet: [17.0, 0, 8.4], yaw: -P / 2 + 0.2, pitch: -0.2 }],
    ['trunk', { feet: [6.0, 3.3, 4.5], yaw: P / 2, pitch: 0.2 }],
    ['prisoners', { feet: [20.0, 0, 5.15], yaw: 0.2, pitch: 0.08 }],
  ];
  for (const [n, v] of views) await shotAt(`${PREFIX}_${n}`, v);
  D.region('visualClock', { at: null });

  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { gems, heard, log } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
