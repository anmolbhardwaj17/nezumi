// Raid stills (P6-011). Page-side: the body of an async function. The script reads state, events, region('raid'), region('bake'),
// region('lightInfo'), ui('state'), drawStats. Staging only: it loads each region, region('raid', {on}) lays the raid over it,
// region('visualClock', {at}) holds the siren turn, region('raid', {sirens}) hides the siren cards for the same page A/B,
// region('raid', {patchAt}) says where each beam's patch lies, cameraPlace puts the rat at a spot, aiRemove takes the raid
// men out for the gem check (their torches would move the light), debug cameras for the stills.
// For the den (night, heavy rain), the ramen kitchen (night, rain) and the arcade (night, heavy rain):
//   1. the bake is applied with the same hash with the raid on (no light added to the bake);
//   2. rat height stills with a siren beam's patch on or near the rat: raid_<region>_siren, and the same frame with the cards
//      hidden: raid_<region>_nosiren (the sweep reads on the walls and floor and washes nothing out: lightcheck on both);
//      extra views: raid_den_trap (the rat in the drain bed, the follow camera), raid_arcade_van, raid_kitchen_room;
//      P6-048 the floor dressing: raid_den_prints, raid_den_mid_prints, raid_kitchen_pot, raid_kitchen_prints,
//      raid_arcade_prints, raid_arcade_flyers (and the probe's dressing counts: prints everywhere, haze in the den and the
//      kitchen, the spill and the toppled pot in the kitchen, flyers in the arcade);
//   3. drawStats of the siren view (every pass), quoted;
//   4. the gem: the rat's light sample and the HUD gem with a beam's patch on the rat equal those at the same instant with no
//      sweep (cards hidden); the reading with every patch far away is logged too (the den's candles move it by their flutter).
// FAILS when the bake changes, no beam's patch comes within 0.7 m of the rat's spot, or the gem reading differs.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const shots = [];
const summary = {};
const P = Math.PI;

// Each region: the rat's spot and facing, the siren still's camera, the extra stills.
const REGIONS = [
  {
    id: 'den',
    tag: 'den',
    weather: 'heavy_rain',
    rat: [3.2, 0, -1.05],
    ratYaw: P / 2,
    cam: { pos: [2.75, 0.16, -0.25], target: [3.6, 0.35, -1.6] },
    extra: [
      ['raid_den_room', { pos: [2.8, 0.18, 0.9], target: [4.3, 0.6, -0.6] }],
      // P6-048: the floor dressing: man A's wet boot prints in from the hatch and the gas haze in the east room; man B's down
      // the middle room with the haze there.
      ['raid_den_prints', { pos: [3.3, 0.55, 0.25], target: [4.1, 0.0, -0.95] }],
      ['raid_den_mid_prints', { pos: [0.55, 0.5, 1.25], target: [-0.3, 0.0, 0.1] }],
      // P6-044: the trap as the player meets it: the rat in the drain bed (where Kobu hides) facing the culvert, the game's
      // own follow camera behind her (last: it moves the rat; a fixed lens 0.17 m up a metre from the dark culvert wall filled the frame with brick).
      ['raid_den_trap', { follow: { feet: [1.55, -0.1, 0.5], yaw: 0, pitch: 0.2 } }],
    ],
  },
  {
    id: 'ramen_kitchen',
    tag: 'kitchen',
    weather: 'rain',
    rat: [-1.05, 0, 1.15],
    ratYaw: -P / 2,
    cam: { pos: [-0.95, 0.17, -0.45], target: [-1.15, 0.35, 1.9] },
    extra: [
      ['raid_kitchen_room', { pos: [1.6, 0.17, 1.6], target: [-1.4, 0.7, -0.6] }],
      // P6-048: the stock pot knocked off the range and its spill; the men's prints in from the back door and the haze.
      ['raid_kitchen_pot', { pos: [-0.75, 0.42, 0.05], target: [0.3, 0.05, -0.85] }],
      ['raid_kitchen_prints', { pos: [-0.25, 0.55, 1.75], target: [1.0, 0.0, 0.55] }],
    ],
  },
  {
    id: 'shotengai',
    tag: 'arcade',
    weather: 'heavy_rain',
    rat: [30.0, 0, 2.0],
    ratYaw: P / 2,
    cam: { pos: [27.8, 0.17, 2.6], target: [32.0, 0.5, 0.6] },
    extra: [
      ['raid_arcade_van', { pos: [32.6, 0.17, -3.2], target: [36.2, 0.75, 1.3] }],
      // P6-048: the men's wet prints out of the van down the arcade and the trampled flyers.
      ['raid_arcade_prints', { pos: [32.0, 0.6, -1.7], target: [34.0, 0.0, 0.5] }],
      ['raid_arcade_flyers', { pos: [27.9, 0.45, -2.0], target: [29.2, 0.0, -3.0] }],
    ],
  },
];

const gemNow = () => {
  const hud = D.ui('state')?.hud ?? {};
  return { sampled: D.region('lightInfo').sampled, light: player().light, gem: hud.gem ?? hud.light ?? null };
};
const sumStats = (st) => Object.values(st?.passes ?? {}).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
const still = async (name, cam) => {
  if (cam.follow) {
    // The rat placed and the game's follow camera settled behind her (`cameraPlace` hands the camera back to the rig).
    D.region('cameraPlace', cam.follow);
    await S.frames(30);
  } else {
    D.setCamera(cam);
    await S.frames(3);
  }
  await S.shot(name);
  shots.push(name);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const R of REGIONS) {
    D.timeScale(1);
    await D.loadRegion(R.id, { time: 'night', weather: R.weather });
    await S.until(`${R.id} loaded`, () => D.state().region === R.id && player() && player().grounded, 20);
    D.region('aiCones', { on: false });
    const bake0 = D.region('bake');
    const raid = D.region('raid', { on: true });
    if (!raid?.on) return fail(`${R.id}: the raid did not start`);
    await S.frames(20);
    const bake1 = D.region('bake');
    note(`${R.id}: bake ${bake0.state} ${bake0.hash} -> with the raid ${bake1.state} ${bake1.hash}; raid men ${raid.humans.join(', ')}; sirens ${raid.sirens.length} cards${raid.trap ? ', trap' : ''}${raid.van ? ', van' : ''}; dressing ${JSON.stringify(raid.dressing)}`);
    // P6-048: the floor dressing (delivered decal art) is laid in every raided region.
    const dz = raid.dressing?.decals ?? {};
    if (!dz.decal_boot_prints_wet_heavy) return fail(`${R.id}: no boot prints in the raid's dressing ${JSON.stringify(raid.dressing)}`);
    if ((R.id === 'den' || R.id === 'ramen_kitchen') && !dz.decal_gas_haze_floor) return fail(`${R.id}: no gas haze in the raid's dressing`);
    if (R.id === 'ramen_kitchen' && (!dz.decal_spilled_stock_pot || !raid.dressing.pot)) return fail(`${R.id}: no stock pot spill or toppled pot`);
    if (R.id === 'shotengai' && !dz.decal_trampled_flyers) return fail(`${R.id}: no trampled flyers`);
    if (bake1.state !== 'applied' || bake1.hash !== bake0.hash) return fail(`${R.id}: the raid changed the bake (${bake0.hash} -> ${bake1.hash} ${bake1.state})`);
    // Where the beams fall over one turn: the time a red or blue patch is nearest the rat's spot, and the time every patch is farthest.
    let tin = 0;
    let din = Infinity;
    let tout = 0;
    let dout = -1;
    for (let t = 0; t < 2; t += 0.01) {
      const ps = D.region('raid', { patchAt: t }).patches.filter((p) => p.at);
      const ds = ps.map((p) => Math.hypot(p.at[0] - R.rat[0], p.at[2] - R.rat[2]));
      const near = Math.min(...ds);
      if (near < din) {
        din = near;
        tin = t;
      }
      if (near > dout) {
        dout = near;
        tout = t;
      }
    }
    note(`${R.id}: a beam's patch passes ${r3(din)} m from the rat's spot at t ${r3(tin)}; all patches are at least ${r3(dout)} m off at t ${r3(tout)}`);
    if (din > 0.7) return fail(`${R.id}: no siren patch comes near the rat's spot (${din} m)`);
    D.region('cameraPlace', { feet: R.rat, yaw: R.ratYaw, pitch: 0.2 });
    D.region('visualClock', { at: tin });
    await S.frames(30);
    await still(`raid_${R.tag}_siren`, R.cam);
    D.region('raid', { sirens: false });
    await still(`raid_${R.tag}_nosiren`, R.cam);
    D.region('raid', { sirens: true });
    await S.frames(2);
    const ds = await D.region('drawStats');
    summary[R.id] = { drawStats: { all: sumStats(ds), passes: Object.fromEntries(Object.entries(ds?.passes ?? {}).map(([k, v]) => [k, { calls: v.calls, triangles: v.triangles }])) } };
    note(`${R.id}: drawStats of the siren view ${JSON.stringify(summary[R.id].drawStats)}`);
    for (const [name, cam] of R.extra) await still(name, cam);
    // The gem: the men out (their torches move the light), the rat still at its spot, the beam on it, then every beam away.
    for (const id of raid.humans) D.region('aiRemove', { id });
    D.region('cameraPlace', { feet: R.rat, yaw: R.ratYaw, pitch: 0.2 });
    D.region('visualClock', { at: tin });
    await S.frames(40);
    const gin = gemNow();
    // Out of the sweep at the same instant (the cards hidden: no patch anywhere), so nothing else that moves with the visual
    // clock (the den's candles feed the gem with their flutter) can differ.
    D.region('raid', { sirens: false });
    await S.frames(40);
    const gout = gemNow();
    D.region('raid', { sirens: true });
    // And at the time every patch is farthest from the rat (logged: there a candle's flutter may move the sample).
    D.region('visualClock', { at: tout });
    await S.frames(40);
    const gfar = gemNow();
    note(`${R.id}: the gem with a beam's patch on the rat ${JSON.stringify(gin)}, the same instant with no sweep ${JSON.stringify(gout)}, every patch far (t ${r3(tout)}) ${JSON.stringify(gfar)}`);
    summary[R.id].gem = { in: gin, out: gout, far: gfar };
    if (Math.abs(gin.sampled - gout.sampled) > 1e-4 || gin.light !== gout.light || JSON.stringify(gin.gem) !== JSON.stringify(gout.gem)) return fail(`${R.id}: the siren moved the gem: in ${JSON.stringify(gin)}, out ${JSON.stringify(gout)}`);
    D.region('visualClock', { at: null });
    D.region('raid', { on: false });
    await S.frames(2);
  }
  return { ok: true, log, shots, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
