// P2B-022 back alley look pass checks. Page-side script (the body of an async function), run on Medium (scenario
// back_alley_look) and on High (back_alley_look_high, the SSR shot only). Timing (P2-122): sim holds at fixed absolute sim
// times only, so two builds (HEAD and the look pass) log the same steps.
// 1. Medium: the light gem at the alley's stealth stations in the variants its missions use (night heavy rain M05 M20, night
//    rain M08 M29, night clear M18, dusk clear M16 M27): `region('lightAt', {pos})` at each station on one held step per
//    variant, logged `gem <variant> <station> <value>` and returned in summary.gems (a look pass keeps them within 0.02).
// 2. Medium shots in heavy rain at rat height: the sodium lamp mirrored in the flood (ba_look_reflect_medium), the tall
//    vertical space up to the roofs (ba_look_upper), the junction box's blue tag by the stairs (ba_look_junction), the TV window over the stairs (ba_look_tv), the AC
//    stack's green LEDs (ba_look_ac); then the alley down its length in rain, clear and at dusk (ba_look_rain,
//    ba_look_clear, ba_look_dusk).
// 3. High: the same reflection view (ba_look_reflect_high): the SSR mirrors the lamp, the card adds its streak.
const D = window.__nezumi.debug;
const S = window.__sim;
const q = new URLSearchParams(location.search).get('quality') || 'medium';
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const P = Math.PI;
const grounded = () => D.state().player && D.state().player.grounded;
// Rat height, east of the kitchen door, looking west across the flood at the sodium lamp (5.05, 2.41, -1.08): the lamp sits
// high in the frame and its mirror in the water low, the rat beside that line.
const REFLECT = { feet: [8.6, 0, 0.35], yaw: -P / 2 - 0.2, cam: { pos: [9.9, 0.17, 0.1], target: [5.0, 0.5, -0.85] } };

async function shotAt(name, v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.15, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) })) throw new Error(`${name}: cameraPlace failed`);
  if (v.cam) D.setCamera({ pos: v.cam.pos, target: v.cam.target });
  await S.waitSim(0.6);
  D.hud(false);
  await S.shot(name);
}

try {
  if (q === 'high') {
    await D.loadRegion('back_alley', { time: 'night', weather: 'heavy_rain' });
    await S.until('back_alley heavy rain', () => D.state().region === 'back_alley' && grounded(), 15);
    await shotAt('ba_look_reflect_high', REFLECT);
    const r = D.region('reflections', {});
    note(`reflections ${JSON.stringify({ mode: r.mode, ssr: r.ssr && r.ssr.active, cards: r.cards && r.cards.visible })}`);
    if (!r.ssr || !r.ssr.active) return fail('High: the SSR is not tracing in heavy rain');
    return { ok: true, log };
  }

  const VARIANTS = [
    ['heavy_rain', { time: 'night', weather: 'heavy_rain' }],
    ['night_rain', { time: 'night', weather: 'rain' }],
    ['night_clear', { time: 'night', weather: 'clear' }],
    ['dusk_clear', { time: 'dusk', weather: 'clear' }],
  ];
  const STATIONS = [
    ['arcade_landing', [0.62, 0.2, 0.05]],
    ['ac1_top', [1.65, 0.7, -1.3]],
    ['ac2_top', [2.15, 1.4, -1.3]],
    ['ac_floor', [2.0, 0, -0.55]],
    ['sodium_stoop', [5.05, 0.18, -1.22]],
    ['sodium_floor', [5.05, 0, -0.5]],
    ['meter_box', [5.43, 0.3, 1.33]],
    ['ac4_top', [6.15, 1.4, 1.33]],
    ['crates_top', [6.52, 0.726, 1.32]],
    ['vent_ledge', [7.45, 0.64, 1.37]],
    ['junction_box', [8.25, 0, -0.85]],
    ['stair_foot', [9.25, 0, 1.12]],
    ['stair_landing', [12.2, 1.44, 1.1]],
    ['culvert', [12.5, 0, -1.08]],
    ['mid_alley', [15.0, 0, 0.0]],
    ['tv_below', [17.0, 0, 0.9]],
    ['east', [21.5, 0, -1.12]],
    ['street_end', [24.55, -0.12, 0.1]],
  ];
  // One slot per variant: a load takes a few frames more or less of sim, the slot absorbs it.
  const START = 6;
  const SLOT = 8;
  const gems = {};
  for (const [vi, [label, variant]] of VARIANTS.entries()) {
    await D.loadRegion('back_alley', variant);
    await S.until(`back_alley ${label}`, () => D.state().region === 'back_alley' && grounded(), 15);
    if (vi === 0) for (const h of D.region('hideSpots') || []) STATIONS.push([h.id, h.pos]);
    const t = START + SLOT * vi;
    if (S.hold().t > t - 0.5) return fail(`${label}: loaded at sim ${S.hold().t.toFixed(2)}, past its hold at ${t} s`);
    S.release();
    await S.holdAt(t);
    await S.frames(1);
    gems[label] = {};
    for (const [id, p] of STATIONS) gems[label][id] = D.region('lightAt', { pos: p });
    S.release();
    for (const [id] of STATIONS) note(`gem ${label} ${id} ${gems[label][id]}`);
  }

  // ---- Shots. Heavy rain (M05): the look's main variant.
  await D.loadRegion('back_alley', { time: 'night', weather: 'heavy_rain' });
  await S.until('back_alley heavy rain shots', () => D.state().region === 'back_alley' && grounded(), 15);
  await shotAt('ba_look_reflect_medium', REFLECT);
  const r = D.region('reflections', {});
  note(`reflections ${JSON.stringify({ mode: r.mode, cards: r.cards && r.cards.cards, lit: r.cards && r.cards.visible, names: r.cards && r.cards.names })}`);
  // Up the vertical space from the floor: the arcade backs and the apartments fade into the dark, the warm window, the TV.
  await shotAt('ba_look_upper', { feet: [4.2, 0, 0.3], yaw: P / 2, cam: { pos: [3.6, 0.3, 0.45], target: [11.0, 4.6, -0.1] } });
  // The police junction box with its blue tag, from the floor by the trash bags.
  await shotAt('ba_look_junction', { feet: [9.3, 0, -0.55], yaw: -P / 2, cam: { pos: [9.55, 0.24, -0.35], target: [8.2, 1.05, -1.5] } });
  // The TV's cold window over the stairs (static here: its flicker is the living world's) and the bulkhead, from the floor.
  await shotAt('ba_look_tv', { feet: [18.4, 0, 0.1], yaw: -P / 2, cam: { pos: [20.2, 0.3, -1.1], target: [16.2, 2.1, 1.4] } });
  // The AC stack's green status LEDs from the floor.
  await shotAt('ba_look_ac', { feet: [2.9, 0, 0.2], yaw: P, cam: { pos: [3.3, 0.3, 0.55], target: [2.1, 1.1, -1.5] } });
  // Down the alley at rat height in the other variants.
  const LONG = { feet: [2.6, 0, 0.1], yaw: P / 2, pitch: 0.1 };
  for (const [name, variant] of [['ba_look_rain', { time: 'night', weather: 'rain' }], ['ba_look_clear', { time: 'night', weather: 'clear' }], ['ba_look_dusk', { time: 'dusk', weather: 'clear' }]]) {
    await D.loadRegion('back_alley', variant);
    await S.until(`back_alley ${name}`, () => D.state().region === 'back_alley' && grounded(), 15);
    await shotAt(name, LONG);
  }
  return { ok: true, log, summary: { gems } };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
