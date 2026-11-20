// P7-273 environment polish audit: every story region walked at the game camera (cameraPlace: the real follow camera at
// rat height), day, night and storm where they exist, the HUD hidden, flying crows removed. Shots ea_<view>_<pose>.
// Page-side script (the body of an async function). Run with shoot.mjs --script; filters in the page URL:
//   ?eaviews=a,b      only these views (an id or its prefix)
//   &eamode=ab        the rooftops A/B instead: each pose shot as is, grade off, fog off, AO off, bake off, and grade plus
//                     fog off (shots rtab_<view>_<pose>_<factor>)
//   &eatag=flat       a suffix on every shot name (the flat roof texture run uses shoot.mjs --overlay with flat maps)
//   &eamode=census    P7-333: no shots (unless &eashot=1); each pose logs its floor materials' gloss setup
//                     (region('floorCensus'): roughness, env map, wet spec, env sheen at the view angle)
// The poses come from the regions' own view scripts (the player paths) plus a few wider looks along each route.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const q = new URLSearchParams(location.search);
const only = (q.get('eaviews') || '').split(',').filter(Boolean);
const mode = q.get('eamode') || 'walk';
const tag = q.get('eatag') ? `_${q.get('eatag')}` : '';
const want = (name) => !only.length || only.some((o) => name === o || name.startsWith(o));
const P = Math.PI;
const DBG = q.get('eadbg') === '1';
const grounded = () => D.state().player && D.state().player.grounded;

const DEN = [
  { id: 'spawn', feet: [-2.3, 0, 0.95], yaw: P / 2, pitch: 0.2 },
  { id: 'chest', feet: [-1.45, 0, 1.285], yaw: P / 2, pitch: 0.2 },
  { id: 'stove', feet: [-0.25, 0, -0.75], yaw: P, pitch: 0.3 },
  { id: 'bridge', feet: [-0.1, 0, -0.1], yaw: 1.19, pitch: 0.22 },
  { id: 'tetsu', feet: [2.95, 0, 0.85], yaw: 1.08, pitch: 0.28 },
  { id: 'bench', feet: [3.65, 0, -0.85], yaw: P, pitch: 0.34 },
  { id: 'drain', feet: [0.2, 0, -0.75], yaw: 1.85, pitch: 0.3 },
];
const KITCHEN = [
  { id: 'drain', feet: [-1.2, 0, 0.85], yaw: P, pitch: 0.3 },
  { id: 'under_fridge', feet: [1.5, 0, -0.78], yaw: 2.2, pitch: 0.16 },
  { id: 'counter_edge', feet: [-1.1, 0.9, -1.5], yaw: P, pitch: 0.12 },
  { id: 'stove_top', feet: [0.25, 0.95, -1.4], yaw: P, pitch: 0.22 },
  { id: 'mop_bucket', feet: [-1.65, 0, 1.4], yaw: -P / 2, pitch: 0.25 },
  { id: 'back_door_gap', feet: [0.1, 0, 1.5], yaw: 0, pitch: 0.2 },
];
const SG = [
  { id: 'noren', feet: [6.0, 0, -1.25], yaw: P, pitch: 0.06 },
  { id: 'vending_row', feet: [6.15, 0, 2.2], yaw: 0, pitch: 0.2 },
  { id: 'bicycle_rack', feet: [13.6, 0, 1.55], yaw: 0.25, pitch: 0.24 },
  { id: 'alley_mouth', feet: [18.2, 0, 2.7], yaw: 0, pitch: 0.18 },
  { id: 'street_west', feet: [12.0, 0, 0.3], yaw: -P / 2, pitch: 0.12 },
  { id: 'pachinko_entrance', feet: [26.0, 0, -2.75], yaw: P, pitch: 0.18 },
  { id: 'koban_corner', feet: [34.0, 0, 1.75], yaw: 0.12, pitch: 0.2 },
  { id: 'street_east', feet: [24.0, 0, 0.3], yaw: P / 2, pitch: 0.12 },
  { id: 'roof_walkway', feet: [31.0, 4.9, -2.6], yaw: P / 2, pitch: 0.3 },
];
const ALLEY = [
  { id: 'arcade_back', feet: [1.05, 0.2, 0.4], yaw: P / 2 + 0.12, pitch: 0.2 },
  { id: 'ac_units', feet: [0.95, 0.2, -0.45], yaw: 2.4, pitch: 0.12 },
  { id: 'kitchen_back_door', feet: [5.0, 0.18, -1.2], yaw: P - 0.15, pitch: 0.2 },
  { id: 'denki_vent', feet: [7.42, 0.64, 1.36], yaw: 0.1, pitch: 0.22 },
  { id: 'stairs', feet: [10.12, 0.54, 1.12], yaw: P / 2 + 0.25, pitch: 0.2 },
  // P7-329: the moulded beer crate stack (ba_crates) face on from the alley floor.
  { id: 'crates', feet: [6.5, 0, 0.15], yaw: 0.25, pitch: 0.12 },
];
const PACHINKO = [
  { id: 'entrance', feet: [3.8, 0, 0.75], yaw: 0.45, pitch: 0.12 },
  { id: 'rows', feet: [1.3, 0, 6.0], yaw: P / 2, pitch: 0.1 },
  { id: 'service_gap', feet: [2.5, 0, 8.0], yaw: P / 2, pitch: 0.12 },
  { id: 'prize_counter', feet: [11.3, 0, 2.35], yaw: 0.95, pitch: 0.12 },
  { id: 'staff_corridor', feet: [14.9, 0, 6.9], yaw: 0, pitch: 0.1 },
  { id: 'staff_desk', feet: [18.3, 0.72, 9.02], yaw: P / 2 - 0.5, pitch: 0.22 },
];
const GADO = [
  { id: 'west_arch', feet: [1.2, 0, 2.6], yaw: P / 2 - 0.35, pitch: 0.12 },
  { id: 'charcoal_box', feet: [5.4, 0, 3.75], yaw: 0.35, pitch: 0.16 },
  { id: 'crates', feet: [8.0, 0, 2.3], yaw: 0.35, pitch: 0.05 },
  { id: 'girder', feet: [5.6, 2.3, 5.2], yaw: P / 2, pitch: 0.2 },
  { id: 'izakaya_counter', feet: [14.6, 0.95, 5.1], yaw: P / 2 + 0.3, pitch: 0.2 },
  { id: 'east_arch', feet: [21.6, 0, 2.6], yaw: P / 2 + 0.2, pitch: 0.12 },
];
const KOBAN = [
  { id: 'office', feet: [3.2, 0, 3.4], yaw: P - 0.4, pitch: 0.1 },
  { id: 'lobby', feet: [9.6, 0, 4.7], yaw: P - 0.25, pitch: 0.05 },
  { id: 'hall', feet: [4.6, 0, 6.4], yaw: P / 2, pitch: 0.08 },
  { id: 'hall_end', feet: [10.85, 0, 6.85], yaw: 0.6, pitch: 0.05 },
  { id: 'interrogation', feet: [2.6, 0, 7.4], yaw: -0.5, pitch: 0.08 },
  { id: 'camera_room', feet: [5.0, 0, 9.4], yaw: 0.5, pitch: 0.05 },
];
const SHRINE = [
  { id: 'steps', feet: [1.9, -1.2, 5.25], yaw: P / 2 - 0.15, pitch: 0.22 },
  { id: 'fox_statue', feet: [5.05, 0.015, 4.5], yaw: P - 0.25, pitch: 0.0 },
  { id: 'torii_tunnel', feet: [8.2, 0.015, 5.0], yaw: P / 2, pitch: 0.12 },
  { id: 'priest_house', feet: [16.9, 0.02, 8.85], yaw: 0.6, pitch: 0.18 },
  { id: 'offering_table', feet: [19.6, 0.9, 6.0], yaw: P / 2 - 0.3, pitch: 0.2 },
];
const SENTO = [
  { id: 'entrance', feet: [1.4, 0, 1.4], yaw: -0.35 - P / 2, pitch: 0.12 },
  { id: 'changing_room', feet: [3.6, 0, 2.2], yaw: P / 2 + 0.25, pitch: 0.12 },
  { id: 'lockers', feet: [6.2, 0, 0.95], yaw: P, pitch: 0.05 },
  { id: 'buckets', feet: [8.4, 0, 8.45], yaw: 0.15, pitch: 0.1 },
  { id: 'bath_edge', feet: [8.4, 0.5, 9.85], yaw: -0.4, pitch: 0.2 },
];
const DRAINS = [
  { id: 'shelf_south', feet: [-3.78, 0.7, -6.6], yaw: P, pitch: 0.15 },
  { id: 'east_ledge', feet: [0.98, 0.14, -7.6], yaw: P, pitch: 0.15 },
  { id: 'alcove', feet: [-1.55, 0.14, -15.3], yaw: P, pitch: 0.2 },
  { id: 'pipe_straight', feet: [-1.7, 0.5, -20.2], yaw: P, pitch: 0.1 },
  { id: 'ledger_corner', feet: [-0.3, 0.5, -21.3], yaw: P, pitch: 0.15 },
  // P7-329: the fort's watch post (three crates and the deck) from lane E, the yard's crate stacks beside it; the reach camp's
  // umbrella by the bank wall.
  { id: 'watch_post', feet: [-1.25, 0.5, -17.75], yaw: 1.6, pitch: 0.04 },
  { id: 'camp_umbrella', feet: [-2.4, 0.14, -9.9], yaw: P + 0.7, pitch: 0.18 },
];
const KUJO = [
  { id: 'office', feet: [13.6, 0, 7.2], yaw: -P / 2 - 0.5, pitch: 0.1 },
  { id: 'hall', feet: [13.2, 0, 13.4], yaw: P / 2 + 0.2, pitch: 0.1 },
  { id: 'cages', feet: [19.0, 0, 4.5], yaw: P / 2 - 0.3, pitch: 0.1 },
  { id: 'service', feet: [14.3, 0, 1.9], yaw: -P / 2 - 0.4, pitch: 0.08 },
  { id: 'belt_head', feet: [17.2, 0, 9.42], yaw: 0, pitch: 0.12 },
];
const HARBOR = [
  { id: 'facility_gate', feet: [2.4, 0, 9.5], yaw: P / 2, pitch: 0.12 },
  { id: 'warehouse_floor', feet: [12.4, 0, 9.5], yaw: P / 2, pitch: 0.14 },
  { id: 'floor_east', feet: [13.0, 0, 11.4], yaw: 0.95, pitch: 0.1 },
  { id: 'load_w', feet: [20.8, 2.0, 6.5], yaw: P / 2, pitch: 0.25 },
  { id: 'warehouse_door', feet: [24.8, 0, 16.6], yaw: 0, pitch: 0.12 },
  { id: 'crane_base', feet: [31.85, 0.42, 24.1], yaw: P / 2, pitch: 0.15 },
  { id: 'dock_edge', feet: [45.2, 0, 26.55], yaw: P, pitch: 0.12 },
];
const KUROSAWA = [
  { id: 'roof_door', feet: [4.7, 0, 7.05], yaw: P / 2, pitch: 0.14 },
  { id: 'a_south', feet: [7.3, 0, 5.5], yaw: 1.75, pitch: 0.12 },
  { id: 'mid', feet: [11.4, 0, 8.9], yaw: P / 2, pitch: 0.14 },
  { id: 'roof_tank', feet: [13.7, 0, 4.0], yaw: P, pitch: 0.2 },
  { id: 'b_north', feet: [7.3, 0, 9.1], yaw: 1.4, pitch: 0.12 },
  { id: 'roof_edge', feet: [18.9, 0, 2.2], yaw: P / 2, pitch: 0.12 },
  // P7-329: the whole water tank (legs, gallery, drum, cone) from mid roof, the follow camera tipped up.
  { id: 'tank_whole', feet: [9.4, 0, 3.2], yaw: P / 2, pitch: -0.1 },
];
// The rooftops: the M22 route's key places (rooftops_dress.js) plus two high looks over roof A and roof C.
const ROOF = [
  { id: 'start', feet: [2.0, 0, 0.75], yaw: 0.3, pitch: 0.1 },
  { id: 'west', feet: [3.2, 0, 3.4], yaw: -1.25, pitch: 0.02 },
  { id: 'laundry', feet: [3.0, 0, 9.6], yaw: 0.35, pitch: 0.14 },
  { id: 'crates', feet: [1.9, 0, 9.3], yaw: -0.2, pitch: 0.2 },
  { id: 'roof_b', feet: [10.4, -1.4, 1.6], yaw: 0.55, pitch: 0.1 },
  { id: 'cable', feet: [15.2, 0.9, 10.0], yaw: P / 2, pitch: 0.05 },
  { id: 'roof_c', feet: [19.6, 0, 3.6], yaw: 0.9, pitch: 0.06 },
  { id: 'over_a', feet: [3.2, 0, 3.4], yaw: 0.6, pitch: 0.1, camera: { pos: [-0.6, 3.6, -0.8], target: [5.0, 0, 6.0] } },
  { id: 'over_c', feet: [19.6, 0, 3.6], yaw: 0.9, pitch: 0.1, camera: { pos: [14.5, 3.4, 0.2], target: [20.0, 0, 6.0] } },
];
const ROOF_AB = ROOF.filter((p) => ['start', 'west', 'laundry', 'roof_b', 'roof_c', 'over_a'].includes(p.id));

const VIEWS = [
  { id: 'den_night', region: 'den', variant: { time: 'night', weather: 'rain' }, poses: DEN },
  { id: 'den_day', region: 'den', variant: { time: 'day', weather: 'clear' }, poses: DEN.slice(0, 4) },
  { id: 'kitchen_night', region: 'ramen_kitchen', variant: { time: 'night', weather: 'rain' }, poses: KITCHEN },
  { id: 'kitchen_day', region: 'ramen_kitchen', variant: { time: 'day', weather: 'rain' }, poses: KITCHEN.slice(0, 4) },
  { id: 'sg_night', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, poses: SG },
  { id: 'sg_day', region: 'shotengai', variant: { time: 'day', weather: 'clear' }, poses: SG.slice(0, 8) },
  { id: 'alley_night', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, poses: ALLEY },
  { id: 'alley_dusk', region: 'back_alley', variant: { time: 'dusk', weather: 'clear' }, poses: ALLEY },
  { id: 'alley_day', region: 'back_alley', variant: { time: 'day', weather: 'clear' }, poses: ALLEY.slice(0, 3) },
  { id: 'pachinko', region: 'pachinko', variant: { time: 'night', weather: 'clear' }, poses: PACHINKO },
  { id: 'gado', region: 'gadoshita', variant: { time: 'night', weather: 'clear' }, poses: GADO },
  { id: 'koban', region: 'koban', variant: { time: 'night', weather: 'rain' }, poses: KOBAN },
  { id: 'roof_day', region: 'rooftops', variant: { time: 'day', weather: 'clear' }, poses: ROOF },
  { id: 'roof_dusk', region: 'rooftops', variant: { time: 'dusk', weather: 'clear' }, poses: ROOF.slice(0, 7) },
  { id: 'roof_fog', region: 'rooftops', variant: { time: 'night', weather: 'fog' }, poses: ROOF.slice(0, 7) },
  { id: 'roof_rain', region: 'rooftops', variant: { time: 'night', weather: 'heavy_rain' }, poses: ROOF.slice(0, 7) },
  { id: 'shrine', region: 'inari_shrine', variant: { time: 'night', weather: 'fog' }, poses: SHRINE },
  { id: 'sento', region: 'sento', variant: { time: 'night', weather: 'clear' }, poses: SENTO },
  { id: 'drains', region: 'storm_drains', variant: { time: 'night', weather: 'clear' }, poses: DRAINS },
  { id: 'kujo', region: 'kujo_facility', variant: { time: 'night', weather: 'clear' }, poses: KUJO },
  { id: 'harbor_storm', region: 'harbor', variant: { time: 'night', weather: 'storm' }, poses: HARBOR },
  { id: 'harbor_day', region: 'harbor', variant: { time: 'day', weather: 'clear' }, poses: HARBOR.slice(1, 6) },
  { id: 'kurosawa', region: 'kurosawa_hq', variant: { time: 'night', weather: 'storm' }, poses: KUROSAWA },
];
const AB_VIEWS = [
  { id: 'day', region: 'rooftops', variant: { time: 'day', weather: 'clear' }, poses: ROOF_AB },
  { id: 'dusk', region: 'rooftops', variant: { time: 'dusk', weather: 'clear' }, poses: ROOF_AB.slice(0, 3) },
  { id: 'fog', region: 'rooftops', variant: { time: 'night', weather: 'fog' }, poses: ROOF_AB.slice(0, 3) },
  { id: 'rain', region: 'rooftops', variant: { time: 'night', weather: 'heavy_rain' }, poses: ROOF_AB.slice(0, 3) },
];

async function load(region, variant) {
  await D.loadRegion(region, variant);
  await S.until(`region ${region}`, () => D.state().region === region && (!D.state().player || grounded()), 25);
  if (region === 'rooftops') for (const id of ['crow_a', 'crow_b', 'crow_c', 'crow_d']) D.region('crows', { op: 'remove', id });
  D.region('aiCones', { on: false });
  if (region === 'harbor' || region === 'kurosawa_hq') D.region('gusts', { seek: 'quiet', debris: false });
  if (region === 'kurosawa_hq') D.region('storm', { pin: 0 });
  await S.waitSim(1.0);
}

async function place(p) {
  if (!D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch })) return false;
  if (DBG) camNote(`${p.id}@0`);
  // P7-332: the first cameraPlace settles from the camera the last pose left, and a wall hugging arm picks its side from
  // that start (denki_vent came out east or west of the rat with the frames since the last pose). A second one settles
  // from the first one's end, which is the same every run.
  D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch });
  await S.waitSim(0.8);
  if (p.camera) {
    D.setCamera(p.camera);
    await S.waitSim(0.3);
  }
  D.hud(false);
  await S.frames(3);
  return true;
}

// The camera now (position, rig yaw, visible yaw, wall pull, watcher nudge) in the log: the sameness check between runs.
function camNote(name) {
  const c = D.region('cameraInfo', {});
  if (!c) return;
  const r = (v) => (Array.isArray(v) ? v.map((x) => +x.toFixed(3)) : typeof v === 'number' ? +v.toFixed(3) : v);
  const pl = D.state().player;
  note(`cam ${name} rat ${JSON.stringify(pl && pl.pos && pl.pos.map((x) => +x.toFixed(3)))} grounded ${pl && pl.grounded} pos ${JSON.stringify(r(c.pos))} yaw ${r(c.yaw)} camYaw ${r(c.camYaw)} wall ${JSON.stringify(c.wallPull)} attend ${JSON.stringify(c.attend)}`);
}

// Fog off on the layers a variant reads (the base, its time, its weather): applyRegionLook lays them in that order.
function fogOff(look, variant) {
  const t = { ...(look.times || {}) };
  const w = { ...(look.weathers || {}) };
  t[variant.time] = { ...(t[variant.time] || {}), fogScale: 0 };
  w[variant.weather] = { ...(w[variant.weather] || {}), fogScale: 0 };
  return { ...look, fogScale: 0, times: t, weathers: w };
}

try {
  let n = 0;
  if (mode === 'ab') {
    for (const v of AB_VIEWS.filter((x) => want(x.id))) {
      await load(v.region, v.variant);
      const orig = D.region('regionLook');
      const look0 = orig && orig.look ? JSON.parse(JSON.stringify(orig.look)) : {};
      note(`${v.id} look ${JSON.stringify(orig).slice(0, 300)}`);
      const FACTORS = [
        ['base', () => {}, () => {}],
        ['gradeoff', () => D.region('grade', { on: false }), () => D.region('grade', { on: true })],
        ['fogoff', () => D.region('regionLook', { look: fogOff(look0, v.variant) }), () => D.region('regionLook', { look: look0 })],
        ['aooff', () => D.region('ao', { on: false }), () => D.region('ao', { on: null })],
        ['bakeoff', () => D.region('bake', { on: false }), () => D.region('bake', { on: true })],
        ['gradefogoff', () => { D.region('grade', { on: false }); D.region('regionLook', { look: fogOff(look0, v.variant) }); }, () => { D.region('grade', { on: true }); D.region('regionLook', { look: look0 }); }],
      ];
      for (const p of v.poses) {
        if (!(await place(p))) { note(`${v.id}_${p.id}: cameraPlace failed`); continue; }
        D.region('visualClock', { at: 12.4 });
        for (const [f, on, off] of tag ? FACTORS.slice(0, 1) : FACTORS) {
          on();
          await S.waitSim(0.4);
          await S.frames(4);
          await window.__shot(`rtab_${v.id}_${p.id}_${f}${tag}`);
          off();
          await S.frames(2);
          n++;
        }
        D.region('visualClock', { at: null });
      }
    }
  } else if (mode === 'census') {
    const shoot = q.get('eashot') === '1';
    for (const v of VIEWS.filter((x) => want(x.id))) {
      await load(v.region, v.variant);
      let head = true;
      for (const p of v.poses) {
        if (!(await place(p))) { note(`${v.id}_${p.id}: cameraPlace failed`); continue; }
        const c = await D.region('floorCensus', {});
        if (!c) { note(`${v.id}_${p.id}: no census`); continue; }
        if (head) note(`${v.id}: env ${c.env} wetness ${c.wetness} envIntensity ${+c.envIntensity.toFixed(3)}`);
        head = false;
        for (const r of c.rows.filter((x) => x.share >= 0.08).slice(0, 3)) {
          note(`  ${v.id}_${p.id} ${Math.round(r.share * 100)}% ${r.map || r.color} [${r.meshes.slice(0, 2).join(', ')}] rough ${r.roughness} dry ${r.roughDry} mirror ${r.roughMirror} metal ${r.metalness} env ${r.envMap ? r.envMapIntensity : '-'} cos ${r.meanCosV} sheen ${r.sheenDry}/${r.sheenMirror}${r.wet ? ` wet ${JSON.stringify(r.wet)}` : ''}${r.packed ? ` packed ${JSON.stringify(r.packed)}` : ''}`);
        }
        if (shoot) await window.__shot(`ea_${v.id}_${p.id}${tag}`);
        n++;
      }
    }
  } else {
    for (const v of VIEWS.filter((x) => want(x.id))) {
      await load(v.region, v.variant);
      for (const p of v.poses) {
        if (!(await place(p))) { note(`${v.id}_${p.id}: cameraPlace failed`); continue; }
        camNote(`${v.id}_${p.id}`);
        await window.__shot(`ea_${v.id}_${p.id}${tag}`);
        n++;
      }
      const tex = D.region('gpuTextures');
      const draws = await D.region('drawStats');
      note(`${v.id}: textures ${JSON.stringify(tex).slice(0, 120)} draws ${JSON.stringify(draws).slice(0, 160)}`);
    }
  }
  note(`${n} shots`);
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
