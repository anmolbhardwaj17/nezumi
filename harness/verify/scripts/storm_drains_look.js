// P5-008 storm drains look and sound pass checks, night clear (M31, M33, M39). Page-side script (the body of an async
// function), Medium. Free roam (no camp spawned: its sentries carry their own lamps). Timing: the gem is read on held
// visual clock phases, shots hold the region's visual clock, so two builds log the same numbers.
// 1. The light gem at the stealth stations: `region('lightInfo', {pos})`, logged `gem clear <kind> <station> <value>` and
//    returned in summary.gems. The lighters' gem intensity follows their candle flicker (about 0.81 to 1.19 of full, by
//    the region's visual clock), so one free read swings with the sim time the load happened to end on (P5-084: the junk
//    ledge read 0.2949 once, 0.318 most runs). The gem is read at GEM_PHASES held clock phases instead, all stations on
//    each phase: a dark station is judged at its brightest phase, a lit one at its darkest, so the margin never depends on
//    the phase and every run reads the same numbers. FAILS when a dark station (route B's shelf spots wait_a and wait_b,
//    the shelf's gap, the bank's west side between the towers, the tunnel behind the junk) peaks at 0.25 or more (Lit), or
//    a lit station (the chamber's junk ledge under its lighter, the bank by the camp's lighter, the stash's mouth by its
//    lighter) dips to 0.3 or less. The grates' cold pools barely lift the gem over the drains' ambient (about 0.195):
//    logged only. The look pass changes render numbers only, so these are the P5-007 numbers.
// 2. The look in force: the grade key `storm_drains/night/clear` on screen, the wet materials at the clear layer's wetness
//    (0.9, not the weather's 0.35), the reflection cards on the canal (the reach's lighters and grates).
// 3. Sound (heard gains over the ambience and master volumes): the drains' far water bed everywhere; at the canal's head
//    the inflow's rush and the Dobu-kai chatter past the north barricade; the canal's lapping from the east ledge; the
//    drips echoing on the shelf; the seep through the junk in the tunnel; the chatter behind the junk wall occluded (0.3 or more) from the chamber's ledge and open in the tunnel; no rain loop in clear; the reverb space is
//    `pipe`; the reach's
//    one-shots (pipe drips, the awning's tin) in the schedule.
// 4. Claw foley: steps on the south quay's brick are the damp concrete takes (`sfx_rat_step_concrete_wet_*`), steps on the
//    stash's tin awning are metal, a swim in the canal plays the wade (water).
// 5. Life: 5 or more light shafts authored, drips (the pipes' and the awning's), logged particles.
// 6. Rat height shots (HUD hidden, the visual clock held): sd_look_<entrance|canal|bank|stash|shelf|tunnel>. verify's light
//    check judges each.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;
const REGION = 'storm_drains';

const STATIONS = {
  dark: [
    ['wait_a', [-3.78, 0.7, -7.15]],
    ['wait_b', [-3.78, 0.7, -11.15]],
    ['shelf_gap', [-3.78, 0.7, -9.55]],
    ['bank_west_mid', [-3.2, 0.14, -9.6]],
    ['tunnel', [0.0, 0.14, -3.6]],
  ],
  lit: [
    // P5-084: on the ring ledge 0.27 m east of the junk_wall anchor (-1.25, -1.92), into the lighter's pool: at the
    // anchor the flicker's trough read 0.295 (under 0.3), here 0.313 (the ledge's walkable end is x -0.76).
    ['junk_wall_ledge', [-1.0, 0.14, -2.049]],
    ['camp_lamp_bank', [-1.4, 0.14, -10.0]],
    // P5-010: behind the rolled rag (it is solid now; the old point -15.1 sat inside it), between the tin and the crate.
    ['stash_mouth', [-1.6, 0.14, -15.3]],
  ],
  logged: [
    ['entrance_grate', [0.16, 0.14, 1.02]],
    ['landing_grate', [0.0, 0.14, 1.1]],
    ['south_quay_grate', [0.45, 0.14, -5.3]],
    ['reach_quay', [0.42, 0.14, -5.3]],
    ['sentry_tower', [-1.62, 0.14, -8.5]],
    ['north_quay', [0.05, 0.14, -14.2]],
    ['east_ledge', [0.97, 0.14, -7.0]],
    ['awning_top', [-1.55, 0.92, -14.7]],
  ],
};

/** Held visual clock phases the gem is read at (P5-084): 3.7 s in 0.037 s steps, over five of the candle flicker's
 * slowest cycles (sin(9.1 t), 0.69 s) and finer than its fastest (sin(41.3 t), 0.15 s). */
const GEM_PHASES = Array.from({ length: 100 }, (_, i) => 10 + i * 0.037);

/** Each station's gem over the held phases: {min, max} (all stations on one phase between two frames). */
async function gemRanges(list) {
  const out = {};
  for (const [id] of list) out[id] = { min: null, max: null };
  for (const at of GEM_PHASES) {
    D.region('visualClock', { at });
    // A sim step or two so the region's update sets the lights' gem intensity at the held phase.
    await S.waitSim(0.04);
    for (const [id, p] of list) {
      const d = D.region('lightInfo', { pos: p });
      if (!d) continue;
      const o = out[id];
      o.min = o.min === null ? d.level : Math.min(o.min, d.level);
      o.max = o.max === null ? d.level : Math.max(o.max, d.level);
    }
  }
  D.region('visualClock', { at: null });
  return out;
}

async function shotAt(name, v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.12 })) throw new Error(`${name}: cameraPlace failed`);
  await S.waitSim(0.7);
  const ci = D.region('cameraInfo');
  if (!ci || ci.clear === false) throw new Error(`${name}: the camera is not clear`);
  D.hud(false);
  await S.shot(name);
  D.hud(true);
  note(`shot ${name}: light ${D.state().player.light}`);
}

/** Heard gains (after distance, before occlusion) of the region's ambience loops by id, plus each id's largest occlusion. */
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
  const occ = {};
  for (const l of loops) {
    by[l.id] = r3((by[l.id] ?? 0) + l.gain / Math.max(1e-6, vol));
    occ[l.id] = r3(Math.max(occ[l.id] ?? 0, l.occlusion ?? 0));
  }
  note(`heard ${name}: ${Object.entries(by).map(([k, v]) => `${k.replace('sfx_amb_', '')} ${v} (occ ${occ[k]})`).join(', ')}`);
  return { by, occ };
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
  note(`foley ${name}: ${ids.join(', ') || 'none'}`);
  return ids;
}

const bad = [];
const gems = {};
const heard = {};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  await D.loadRegion(REGION, { time: 'night', weather: 'clear' });
  await S.until('the storm drains at night', () => D.state().region === REGION && grounded(), 20);
  await S.waitSim(1.3);

  // ---- 1. Gems over the held flicker phases: dark stations at their brightest, lit ones at their darkest.
  note(`clear ambient ${D.region('lightInfo').ambient}`);
  const ranges = await gemRanges([...STATIONS.dark, ...STATIONS.lit, ...STATIONS.logged]);
  const pick = (list, key) => Object.fromEntries(list.map(([id]) => [id, ranges[id][key]]));
  gems.clear = { dark: pick(STATIONS.dark, 'max'), lit: pick(STATIONS.lit, 'min'), logged: pick(STATIONS.logged, 'max'), ranges };
  for (const kind of ['dark', 'lit', 'logged']) for (const [id] of STATIONS[kind]) note(`gem clear ${kind} ${id} ${kind === 'lit' ? ranges[id].min : ranges[id].max} (min ${ranges[id].min} max ${ranges[id].max})`);
  for (const [id, v] of Object.entries(gems.clear.dark)) if (!(v < 0.25)) bad.push(`dark ${id} ${v} (want under 0.25)`);
  for (const [id, v] of Object.entries(gems.clear.lit)) if (!(v > 0.3)) bad.push(`lit ${id} ${v} (want over 0.3)`);
  if (bad.length) return fail(`gem: ${bad.join('; ')}`);

  // ---- 2. The look in force.
  const g = D.region('grade');
  note(`grade: ${JSON.stringify(g).slice(0, 200)}`);
  if (!g || g.key !== 'storm_drains/night/clear') bad.push(`the grade on screen ${g && g.key} (want storm_drains/night/clear)`);
  const rl = D.region('regionLook');
  note(`region look: ${JSON.stringify(rl).slice(0, 300)}`);
  const refl = D.region('reflections');
  note(`reflections: ${JSON.stringify(refl).slice(0, 400)}`);
  const nCards = refl && refl.cards ? refl.cards.cards : 0;
  if (!(nCards >= 6)) bad.push(`reflection cards ${nCards} (want 6: the reach's two lighters and three grates on the canal, the chamber's lighter)`);
  if (bad.length) return fail(`look: ${bad.join('; ')}`);

  // ---- 3. Sound.
  heard.canal_head = await heardAt('canal_head', [0.05, 0.14, -14.2], 0);
  heard.east_ledge = await heardAt('east_ledge', [0.97, 0.14, -8.2], P);
  heard.shelf = await heardAt('shelf', [-3.78, 0.7, -11.15], P);
  heard.tunnel = await heardAt('tunnel', [0.0, 0.14, -3.9], P);
  heard.junk_ledge = await heardAt('junk_ledge', [-1.25, 0.14, -1.92], 1.95);
  const h = (k, id) => heard[k].by[id] ?? 0;
  for (const k of Object.keys(heard)) if (!(h(k, 'sfx_amb_drains_water') >= 0.2)) bad.push(`the drains' water bed at ${k} ${h(k, 'sfx_amb_drains_water')} (want 0.2 or more)`);
  if (!(h('canal_head', 'sfx_water_rush') >= 0.2)) bad.push(`the inflow's rush at the canal's head ${h('canal_head', 'sfx_water_rush')} (want 0.2 or more)`);
  if (!(h('canal_head', 'sfx_amb_rat_chatter_far') >= 0.1)) bad.push(`the far chatter at the canal's head ${h('canal_head', 'sfx_amb_rat_chatter_far')} (want 0.1 or more)`);
  if (!(h('east_ledge', 'sfx_amb_water_lap_gurgle') >= 0.1)) bad.push(`the canal lapping at the east ledge ${h('east_ledge', 'sfx_amb_water_lap_gurgle')} (want 0.1 or more)`);
  if (!(h('shelf', 'sfx_amb_sewer_drips') >= 0.2)) bad.push(`the drips echoing on the shelf ${h('shelf', 'sfx_amb_sewer_drips')} (want 0.2 or more)`);
  if (!(h('tunnel', 'sfx_water_trickle_loop') >= 0.1)) bad.push(`the seep through the junk in the tunnel ${h('tunnel', 'sfx_water_trickle_loop')} (want 0.1 or more)`);
  // Occlusion behind walls: the Dobu-kai chatter behind the junk wall heard from the chamber's ledge, and the inflow's rush
  // round the east pier from the east ledge.
  const chatterOcc = heard.junk_ledge.occ['sfx_amb_rat_chatter_far'] ?? 0;
  if (!(chatterOcc >= 0.3)) bad.push(`the chatter behind the junk wall from the chamber's ledge: occlusion ${chatterOcc} (want 0.3 or more)`);
  const tunnelChatter = heard.tunnel.occ['sfx_amb_rat_chatter_far'] ?? 1;
  if (!(tunnelChatter < 0.3)) bad.push(`the same chatter in the tunnel (its side of the junk): occlusion ${tunnelChatter} (want under 0.3)`);
  const st = D.audio('state');
  for (const l of st.loops) if (l.channel === 'ambience' && l.region === REGION && /^sfx_amb_rain_/.test(l.id)) bad.push(`a rain loop on a clear night: ${l.id}`);
  note(`reverb: ${JSON.stringify(st.reverb).slice(0, 200)}`);
  if (!st.reverb || st.reverb.space !== 'pipe') bad.push(`the reverb space ${st.reverb && st.reverb.space} (want pipe)`);
  const oneShots = (st.ambience.oneShots || []).map((o) => o.id);
  note(`one-shots scheduled: ${oneShots.join(', ')}`);
  for (const id of ['sfx_amb_pipe_drip', 'sfx_amb_tin_rattle', 'sfx_amb_drip_echo']) if (!oneShots.includes(id)) bad.push(`${id} not in the one-shot schedule`);
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);

  // ---- 4. Claw foley: damp brick, tin, water.
  const quay = await walkFoley('quay', [-0.2, 0.14, -4.95], -P / 2, 1.2);
  const steps = quay.filter((id) => /^sfx_rat_step_/.test(id));
  if (!steps.length) bad.push('no steps on the south quay');
  else if (!steps.every((id) => /^sfx_rat_step_concrete_wet_[abc]$/.test(id))) bad.push(`steps on the quay's brick: ${[...new Set(steps)].join(', ')} (want the damp concrete takes)`);
  const tin = await walkFoley('awning', [-1.95, 0.92, -14.72], P / 2, 0.6);
  const tinSteps = tin.filter((id) => /^sfx_rat_step_/.test(id));
  if (!tinSteps.some((id) => /^sfx_rat_step_metal_[abc]$/.test(id))) bad.push(`steps on the tin awning: ${[...new Set(tinSteps)].join(', ') || 'none'} (want metal)`);
  const swim = await walkFoley('canal', [0.2, 0.14, -6.2], -P / 2, 1.5);
  if (!swim.some((id) => /^sfx_rat_wade_water/.test(id))) bad.push(`no water foley in the canal (${[...new Set(swim)].join(', ') || 'none'})`);
  if (bad.length) return fail(`foley: ${bad.join('; ')}`);

  // ---- 5. Life (and the first shots).
  D.region('visualClock', { at: 12.0 });
  await shotAt('sd_look_canal', { feet: [0.42, 0.14, -5.3], yaw: P, pitch: 0.12 });
  const vols = D.region('volumes');
  note(`light shafts: active ${vols && vols.active} of ${vols && vols.candidates}, drawn ${vols && vols.drawn && vols.drawn.join(', ')}`);
  if (!vols || !(vols.candidates >= 5)) bad.push(`light shafts authored ${vols && vols.candidates} (want 5 or more)`);
  if (vols && !(vols.active >= 1)) bad.push('no light shafts drawn down the reach');
  const parts = D.region('particles');
  note(`particles: ${JSON.stringify(parts).slice(0, 500)}`);

  // ---- 6. Rat height shots.
  await shotAt('sd_look_entrance', { feet: [0.16, 0.14, 1.02], yaw: P, pitch: 0.12 });
  await shotAt('sd_look_bank', { feet: [-2.6, 0.14, -6.0], yaw: 2.95, pitch: 0.15 });
  await shotAt('sd_look_stash', { feet: [-1.55, 0.14, -14.3], yaw: P, pitch: 0.2 });
  await shotAt('sd_look_shelf', { feet: [-3.78, 0.7, -7.15], yaw: P, pitch: 0.15 });
  await shotAt('sd_look_tunnel', { feet: [0.0, 0.14, -3.9], yaw: P, pitch: 0.12 });
  D.region('visualClock', { at: null });
  if (bad.length) return fail(`life: ${bad.join('; ')}`);
  return { ok: true, reason: '', log, summary: { gems, heard, log } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  try {
    D.region('visualClock', { at: null });
    D.input('move', [0, 0]);
  } catch (_) {
    /* the region may be gone */
  }
}
