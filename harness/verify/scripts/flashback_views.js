// P4-026 flashback era variants. Page-side script (async function body), lockstep. As young Tetsu (region('playAs')), the
// four past era builds M24 and M28 use, with the real follow camera (`cameraPlace`) at rat height:
//   ramen_kitchen past day rain (4): the window over the sink in the rain, the back door's grey daylight, the kitten basket
//     (young Shiro asleep in it), the old cook's counter from counter A;
//   back_alley past day rain (4): the kitchen's back door with the basket on the stoop, the whole vent over the ledge (no
//     Denki workshop), the trash corner with the old bin and the enamel sign where the junction box will be, the street end;
//   back_alley past night storm (3): the back door under the sodium lamp, the flooded alley, the AC stack by the arcade's warm passage;
//   den past night storm (3): the flood risen over the floor with the rat swimming in it, the shrine from the nest, the east
//     room.
// Checks: every load is the past era with the flashback look (sepia key, grain, vignette); the alley's eraInfo has no
// junction box, no Denki vent, no Thread-Line course and the kitten basket (quoted in the log); the past anchors exist; the
// bake and the probes are applied to every variant (a past slot file, fresh); no NaN pixel in any view (region('nanPixels')).
// Timing: sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const H = P / 2;
const grounded = () => D.state().player && D.state().player.grounded;

const load = async (region, variant) => {
  await D.loadRegion(region, { ...variant, era: 'past' });
  await S.until(`${region} loaded`, () => D.state().region === region && D.state().player, 20);
  await S.waitSim(1.2);
  const look = D.region('flashbackLook') || {};
  if (look.era !== 'past' || !look.flashback || look.grade !== 'flashback' || !(look.grain > 0) || !(look.vignette > 0)) bad.push(`${region} ${variant.time} ${variant.weather}: not the flashback look ${JSON.stringify(look)}`);
  const pl = D.region('playerLoadout') || {};
  if (pl.variant !== 'young_tetsu') bad.push(`${region}: the player is ${pl.variant}, not young_tetsu`);
  const bake = D.region('bake') || {};
  const probes = D.region('probes') || {};
  log.push(`${region} ${variant.time} ${variant.weather}: bake ${bake.time} ${bake.state}, probes ${probes.time} ${probes.state}, grade ${look.grade}, grain ${look.grain}`);
  if (bake.state !== 'applied') bad.push(`${region} ${variant.time}: bake ${bake.state} (${bake.reason || ''})`);
  if (probes.state !== 'applied') bad.push(`${region} ${variant.time}: probes ${probes.state} (${probes.reason || ''})`);
  if (!String(bake.time || '').startsWith('past_')) bad.push(`${region}: bake slot ${bake.time} is not a past slot`);
};

const shoot = async (prefix, views) => {
  for (const v of views) {
    if (v.before) await v.before();
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(v.settle ?? 0.8);
    if (v.after) await v.after();
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${prefix}_${v.name}: camera not clear`);
    const nan = D.region('nanPixels');
    const nanCount = nan ? (nan.count ?? nan.bad ?? 0) : 0;
    if (nanCount > 0) bad.push(`${prefix}_${v.name}: ${nanCount} NaN pixels ${JSON.stringify(nan).slice(0, 200)}`);
    log.push(`${prefix}_${v.name}: light ${D.state().player.light}, nan ${nanCount}, camera ${ci && ci.pos ? ci.pos.map((x) => +x.toFixed(2)).join(',') : '-'}`);
    await S.shot(`${prefix}_${v.name}`);
  }
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('playAs', { variant: 'young_tetsu' });

  // ---- M24: the kitchen thirty years ago, a rainy day.
  await load('ramen_kitchen', { time: 'day', weather: 'rain' });
  D.region('aiCones', { on: false });
  const ka = new Set(D.region('anchors') || []);
  for (const a of ['kitten_basket', 'kitten_entry', 'back_door_gap', 'kit_start']) if (!ka.has(a)) bad.push(`kitchen anchor ${a} missing`);
  const ki = D.region('kitchenInfo') || {};
  log.push(`kitchen eraInfo ${JSON.stringify({ era: ki.era, kitten_basket: ki.kitten_basket, rice_cooker: ki.rice_cooker, fridge: ki.fridge, step_board: ki.step_board })}`);
  if (!ki.kitten_basket || ki.rice_cooker || ki.fridge !== 'kit_fridge_old') bad.push(`kitchen past props: ${JSON.stringify(ki)}`);
  const kb = D.region('anchorPos', { name: 'kitten_basket' });
  await shoot('fb_kitchen', [
    { name: 'window', feet: [-1.55, 0, 0.35], yaw: P - 0.25, pitch: 0.12 },
    { name: 'back_door', feet: [1.1, 0, 1.05], yaw: -0.25, pitch: 0.12 },
    { name: 'basket', feet: [1.4, 0, 1.2], yaw: 0, pitch: 0.15, before: async () => { D.region('kitten', { op: 'spawn', at: kb, yaw: P, asleep: true }); } },
    { name: 'counter', feet: [1.45, 0.9, -1.85], yaw: -H, pitch: 0.12, before: async () => { D.region('kitten', { op: 'remove' }); } },
  ]);

  // ---- M24's way out and M28's alley: the back alley thirty years ago, a rainy day.
  await load('back_alley', { time: 'day', weather: 'rain' });
  const era = D.region('eraInfo') || {};
  log.push(`back_alley eraInfo ${JSON.stringify(era)}`);
  if (era.era !== 'past' || era.junctionBox !== false || era.denkiVent !== false || era.kittenBasket !== true || era.hooks !== 0 || era.zipLines !== 0) bad.push(`back_alley eraInfo wrong: ${JSON.stringify(era)}`);
  const aa = new Set(D.region('anchors') || []);
  for (const a of ['kitten_basket', 'dogcatcher_van', 'kitchen_back_door', 'drain_entrance', 'street_end']) if (!aa.has(a)) bad.push(`alley anchor ${a} missing`);
  const ab = D.region('anchorPos', { name: 'kitten_basket' });
  await shoot('fb_alley_day', [
    { name: 'back_door', feet: [5.95, 0, -0.7], yaw: -2.45, pitch: 0.22, before: async () => { D.region('kitten', { op: 'spawn', at: ab, yaw: -H, asleep: true }); } },
    { name: 'vent', feet: [7.45, 0.64, 1.3], yaw: 0, pitch: 0.12, before: async () => { D.region('kitten', { op: 'remove' }); } },
    { name: 'trash', feet: [9.6, 0, -0.15], yaw: P - 0.1, pitch: 0.12 },
    { name: 'street', feet: [23.6, 0, 0.3], yaw: H, pitch: 0.35 },
  ]);

  // ---- M28: the alley on the flood night (night, storm).
  await load('back_alley', { time: 'night', weather: 'storm' });
  await shoot('fb_alley_storm', [
    { name: 'back_door', feet: [5.2, 0, -0.35], yaw: P + 0.15, pitch: 0.18 },
    { name: 'flood', feet: [3.2, 0, 0.2], yaw: H, pitch: 0.2 },
    { name: 'ac_stack', feet: [2.0, 0, -0.35], yaw: P, pitch: 0.25 },
  ]);

  // ---- M28: the den on the flood night: the water risen over the floor, the rat swimming in it.
  await load('den', { time: 'night', weather: 'storm' });
  const di = D.region('denInfo') || {};
  log.push(`den denInfo ${JSON.stringify({ era: di.era, bench: di.bench, ledBeads: di.ledBeads })}`);
  if (di.era !== 'past' || di.bench !== 'den_bench_past') bad.push(`den past props: ${JSON.stringify(di)}`);
  await shoot('fb_den_storm', [
    {
      name: 'flood',
      feet: [3.35, 0, 0.0],
      yaw: H,
      pitch: 0.3,
      before: async () => { D.region('water', { level: 0.2 }); },
      settle: 1.4,
      after: async () => {
        const w = D.region('water') || {};
        const p = D.state().player;
        log.push(`den flood: level ${w.rising && w.rising.level}, mode ${p.mode}, feet ${p.pos[1].toFixed(3)}`);
        if (p.mode !== 'swim') bad.push(`den flood: the rat is not swimming at level 0.2 (${p.mode})`);
      },
    },
    { name: 'shrine', feet: [-2.1, 0, 1.01], yaw: 5.0, camYaw: 2.4, pitch: 0.44, before: async () => { D.region('water', { level: 0 }); } },
    { name: 'east', feet: [3.0, 0, -0.9], yaw: 0.33, pitch: 0.2 },
  ]);
  D.region('playAs', { variant: null });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { bad, log } };
} catch (e) {
  try { D.region('playAs', { variant: null }); } catch (_) { /* ignore */ }
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary: { bad, log } };
}
