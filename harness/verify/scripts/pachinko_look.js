// P3-025 pachinko look and sound pass checks. Page-side script (the body of an async function), Medium, night clear (the
// only variant the parlour plays). Timing (P2-122): the gem is read on one held step at a fixed absolute sim time, shots
// hold the region's visual clock, so two builds log the same numbers.
// 1. The light gem at the parlour's stealth stations: `region('lightAt', {pos})`, logged `gem <kind> <station> <value>`
//    and returned in summary.gems. FAILS when a dark spot (the service gaps, under the stools, behind the counter, the
//    corridor, the staff room floor, the duct, the cabinet top, the back exit) reads 0.15 or more, or a lit lane (the
//    aisles under the downlights, the prize stands, the bagman's desk under his lamp) 0.35 or less. Route points (the
//    ball tray, the counter, the cable line, the rack, the island tops) are logged only.
// 2. The roar matches the masking: at hall stations (masked) and staff stations (not masked) the heard gain of the roar
//    loops (sfx_amb_pachinko and the jingles, after distance and occlusion: `audio('state').loops`). FAILS unless every
//    hall station is masked and hears the roar at 0.25 or more, every staff station is unmasked and hears at most a third
//    of the quietest hall station, and the staff side's own bed and the AC hum play there.
// 3. Rat height shots (HUD hidden, the visual clock held): pk_look_entrance, pk_look_aisle (the smoke in the downlights),
//    pk_look_glare (a row end's crown), pk_look_gap (the softened end caps), pk_look_cable (route A), pk_look_top
//    (route B's island top), pk_look_duct (the tamed tunnel fill), pk_look_corridor (its dressing), pk_look_exit (moths at
//    the back exit), pk_look_desk. verify's light check judges each.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const grounded = () => D.state().player && D.state().player.grounded;

const DARK = [
  ['gap_a', [6.0, 0, 4.0]],
  ['gap_b', [6.0, 0, 8.0]],
  ['gap_b_chimney', [2.4, 0, 8.0]],
  ['stools_row_a', [6.5, 0, 2.9]],
  ['stools_row_b_south', [6.5, 0, 6.88]],
  ['stools_row_b_north', [3.2, 0, 9.12]],
  ['behind_counter', [12.8, 0, 1.4]],
  ['corridor', [14.9, 0, 6.8]],
  ['corridor_north', [14.9, 0, 10.5]],
  ['back_exit', [14.9, 0, 11.55]],
  ['office_floor', [17.2, 0, 8.95]],
  ['under_desk', [18.6, 0, 9.0]],
  ['cabinet_top', [19.4, 1.8, 8.3]],
  ['duct_hall', [12.0, 2.65, 8.3]],
  ['duct_corridor', [14.9, 2.65, 8.3]],
  ['duct_office', [17.5, 2.65, 8.3]],
];
const LIT = [
  ['front_aisle_w', [4.0, 0, 2.2]],
  ['front_aisle_e', [9.0, 0, 2.2]],
  ['middle_aisle_w', [4.0, 0, 6.0]],
  ['middle_aisle_e', [9.0, 0, 6.0]],
  ['back_aisle', [6.5, 0, 10.2]],
  ['plush_stand', [12.7, 1.33, 3.3]],
  ['prize_shelf', [12.7, 1.71, 4.15]],
  ['desk_lamp', [18.9, 0.72, 9.1]],
];
const ROUTE = [
  ['ball_tray', [5.55, 0, 9.85]],
  ['counter_top', [12.7, 0.95, 2.72]],
  ['entrance', [3.8, 0, 0.35]],
  ['west_aisle', [1.0, 0, 6.0]],
  ['prize_front', [11.9, 0, 1.9]],
  ['cartons', [12.2, 0.35, 2.72]],
  ['stock_shelf', [12.7, 2.09, 5.0]],
  ['cable_mid', [13.6, 2.09, 5.35]],
  ['rack', [15.37, 1.72, 5.4]],
  ['carton_stack', [15.37, 0.9, 6.0]],
  ['ledge_a', [6.0, 0.74, 3.22]],
  ['top_b', [6.0, 1.6, 8.45]],
  ['top_b_east', [10.6, 1.6, 8.2]],
  ['staff_door', [13.55, 0, 5.45]],
  ['desk_drop', [18.3, 0.72, 9.02]],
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

try {
  await D.loadRegion('pachinko', { time: 'night', weather: 'clear' });
  await S.until('the parlour', () => D.state().region === 'pachinko' && grounded(), 20);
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

  // ---- 2. The roar matches the masking (heard gains after distance and occlusion, fades in on the wall clock).
  const ROAR = new Set(['sfx_amb_pachinko', 'sfx_amb_pachinko_jingle_loop']);
  const roarAt = async (name, feet, yaw) => {
    if (!D.region('cameraPlace', { feet, yaw, pitch: 0.12 })) throw new Error(`${name}: cameraPlace failed`);
    await S.waitSim(0.3);
    // Every loop in range fully faded in, then the occlusion's 0.25 s re-test and its 0.15 s smoothing settled.
    await S.until(`${name}: the ambience in range faded in`, () => {
      const st = D.audio('state');
      const a = st.ambience;
      if (!a || a.region !== 'pachinko') return false;
      const want = a.active.filter((s) => s.inRange);
      const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'pachinko');
      return want.every((s) => loops.some((l) => l.key === s.key && l.fade >= 0.999));
    }, 10);
    await S.waitSim(0.9);
    const st = D.audio('state');
    const loops = st.loops.filter((l) => l.channel === 'ambience' && !l.leaving && l.region === 'pachinko');
    const roar = loops.filter((l) => ROAR.has(l.id)).reduce((n, l) => n + l.gain, 0);
    const m = D.region('masking');
    const ids = loops.map((l) => `${l.id.replace('sfx_amb_', '')} ${r3(l.gain)}${l.occlusion > 0.05 ? ` occ ${r3(l.occlusion)}` : ''}`);
    note(`roar ${name}: heard ${r3(roar)}, masking ${m && m.atRat}; ${ids.join(', ')}`);
    return { roar, masked: m ? m.atRat : null, ids: loops.map((l) => l.id) };
  };
  const hall = [
    ['front_aisle', [6.5, 0, 2.35], 0],
    ['middle_aisle', [6.5, 0, 6.3], 0],
    ['back_aisle', [5.55, 0, 9.85], P],
    ['island_top', [6.0, 1.6, 8.45], P / 2],
    ['prize_counter', [11.9, 0, 1.9], P / 2],
  ];
  const staff = [
    ['staff_room', [17.2, 0, 8.95], P / 2],
    ['desk', [18.3, 0.72, 9.02], P / 2 - 0.5],
  ];
  const heard = {};
  for (const [n, f, y] of hall) heard[n] = await roarAt(n, f, y);
  for (const [n, f, y] of staff) heard[n] = await roarAt(n, f, y);
  const quietHall = Math.min(...hall.map(([n]) => heard[n].roar));
  for (const [n] of hall) {
    if (!(heard[n].masked !== null && heard[n].masked < 0.5)) bad.push(`${n}: not masked (${heard[n].masked})`);
    if (!(heard[n].roar >= 0.25)) bad.push(`${n}: the roar heard at ${r3(heard[n].roar)} (want 0.25 or more where it masks)`);
  }
  for (const [n] of staff) {
    if (heard[n].masked !== 1) bad.push(`${n}: masked (${heard[n].masked})`);
    if (!(heard[n].roar <= quietHall / 3)) bad.push(`${n}: the roar heard at ${r3(heard[n].roar)} (want at most a third of the hall's quietest, ${r3(quietHall)})`);
    for (const id of ['sfx_amb_backroom_tone', 'sfx_amb_office_ac_hum']) if (!heard[n].ids.includes(id)) bad.push(`${n}: ${id} not playing`);
  }
  if (bad.length) return fail(`sound: ${bad.join('; ')}`);

  // ---- 3. Shots, the visual clock held.
  D.region('visualClock', { at: 14.2 });
  try {
    await shotAt('pk_look_entrance', { feet: [3.8, 0, 0.6], yaw: 0.6, pitch: 0.1 });
    await shotAt('pk_look_aisle', { feet: [1.3, 0, 6.0], yaw: P / 2, pitch: 0.04 });
    await shotAt('pk_look_glare', { feet: [8.9, 0, 2.0], yaw: 0.95, pitch: -0.12 });
    await shotAt('pk_look_gap', { feet: [2.5, 0, 8.0], yaw: P / 2, pitch: 0.12 });
    await shotAt('pk_look_cable', { feet: [13.35, 2.09, 5.35], yaw: P / 2, pitch: 0.16 });
    await shotAt('pk_look_top', { feet: [4.2, 1.6, 8.4], yaw: P / 2 + 0.12, pitch: 0.14 });
    await shotAt('pk_look_duct', { feet: [13.6, 2.65, 8.3], yaw: P / 2, pitch: 0.08 });
    await shotAt('pk_look_corridor', { feet: [14.95, 0, 6.2], yaw: -0.12, pitch: 0.06 });
    await shotAt('pk_look_exit', { feet: [14.9, 0, 10.4], yaw: 0, pitch: -0.08 });
    await shotAt('pk_look_desk', { feet: [18.3, 0.72, 9.02], yaw: P / 2 - 0.5, pitch: 0.22 });
    const vol = D.region('volumes', {});
    const gl = D.region('glare', {});
    const cr = D.region('creatures', {});
    note(`volumes ${vol && vol.active}/${vol && vol.candidates}, glare candidates ${gl && gl.candidates}, moths ${cr && cr.moths ? cr.moths.length ?? cr.moths : JSON.stringify(cr && cr.counts)}`);
  } finally {
    D.region('visualClock', { at: null });
  }
  return { ok: true, log, summary: { ambient, gems, roar: Object.fromEntries(Object.entries(heard).map(([k, v]) => [k, { roar: r3(v.roar), masked: v.masked }])) } };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
