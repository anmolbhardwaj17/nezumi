// P5-026: Gonzo's arena in the storm drains (arenaLayout.ts), stills and probes. Page side (async function body), lockstep.
// Night storm (M40's weather). Staging: the rat is put at each place with `cameraPlace` (the real follow camera); the water
// is held at a level with `region('water', {level})` (the runtime's rising water, the region's `risingWater`); the flood
// current's cue sheet is shown with `region('arena', {current: true})` and its zone added with `region('waterZone')`;
// Gonzo is spawned with `region('gonzo', {op: 'spawn'})` for the boss camera shots (`setCamera('arena_boss')`).
//   1. The water levels measured by the probe at a rat standing in the low ring: the dry sheet (drawn: 0.02), valve A's low
//      flood (P5-027: 0.06, a wade) and phase 3's full flood (0.3, swim depth): `region('water')` (level, depth at the rat,
//      swim) quoted.
//   2. Rat height views (dry): the start, valve A, valve B, a charge scuff, the platform ring from the walkway's east end,
//      the overhead pipe from the east stand (sd_arena_<name>). FAILS without a small prop within 2 m.
//   3. The boss camera (wide, high over the entry) with Gonzo in the low ring at dry, low and full flood (sd_arena_boss_<level>),
//      rat height at the low flood (wading by the current's lane) and the full flood (from the walkway, the current on).
//   4. drawStats of the boss view at full flood (the water sheet and the current's sheet drawn), every pass quoted.
// FAILS when a listed anchor is missing, a level reads wrong, the rat swims at the low flood or not at the full, the current is not
// felt by a swimmer in it, or a view has no small prop near.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const r3 = (n) => +Number(n).toFixed(3);
const small = () => D.region('drainSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const anchor = (name) => D.region('anchorPos', { name });
const info = () => D.region('arena');
const summary = { levels: {}, views: [] };
const place = async (feet, yaw, pitch, settle = 0.7) => {
  D.region('cameraPlace', { feet, yaw, pitch });
  await S.waitSim(settle);
  return D.region('cameraInfo');
};
const ptAt = (r, a, y) => {
  const c = info().center;
  return [c[0] + r * Math.sin(a), y, c[1] + r * Math.cos(a)];
};
const DEG = P / 180;
const setLevel = async (level, current) => {
  D.region('water', { level });
  D.region('arena', { current });
  if (current) D.region('waterZone', { zone: D.region('arena', { level }).currentZone });
  else D.region('waterZone', { remove: 'arena_current' });
  await S.waitSim(0.2);
};
const pressShot = async (name) => {
  await S.shot(name);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const names = new Set(D.region('anchors') || []);
  for (const a of ['arena', 'valve_a', 'valve_b', 'arena_low', 'arena_walk_e', 'arena_walk_w', 'arena_pole', 'arena_stand_e', 'arena_stand_w', 'arena_plat_1', 'arena_plat_3', 'arena_plat_5', 'arena_tunnel']) if (!names.has(a)) bad.push(`anchor ${a} missing`);
  D.region('rivals', { op: 'remove' });
  D.region('aiCones', { on: false });
  const I0 = info();
  summary.gaps = I0.gaps;
  log.push(`platform jumps ${JSON.stringify(I0.gaps)}`);

  // 1. The levels, measured at a rat standing in the low ring (inside the current's lane and outside it).
  const low = anchor('arena_low');
  await setLevel(0, false);
  await place(low, -P / 2, 0.2, 0.6);
  const dry = info().water;
  const wDry = D.region('water');
  summary.levels.dry = { sheet: dry.sheetY, level: wDry.rising?.level ?? null, depthAtRat: wDry.at?.depth ?? 0, swim: !!wDry.swim };
  if (Math.abs(dry.sheetY - 0.02) > 1e-3) bad.push(`dry sheet ${dry.sheetY}`);
  for (const [name, lv] of [['low', 0.06], ['full', 0.3]]) {
    await setLevel(lv, false);
    await place(low, -P / 2, 0.2, 1.0);
    const w = D.region('water');
    const st = D.state().player;
    summary.levels[name] = { level: w.rising?.level ?? null, surface: w.rising?.surface ?? null, depthAtRat: w.at ? r3(w.at.depth) : null, swim: st.mode === 'swim', feetY: r3(st.pos[1]), sheet: info().water.sheetY };
    if (Math.abs((w.rising?.level ?? 0) - lv) > 1e-3) bad.push(`${name}: level ${w.rising?.level}`);
    if ((st.mode === 'swim') !== (name === 'full')) bad.push(`${name}: the rat ${st.mode === 'swim' ? 'swims' : 'does not swim'} (${st.mode})`);
    if (Math.abs(info().water.sheetY - lv) > 1e-3) bad.push(`${name}: sheet ${info().water.sheetY}`);
  }
  // The current: a swimmer in its lane is carried east at the full flood (at the low flood's wade nobody swims).
  await setLevel(0.3, true);
  const lane = [info().center[0] - 2.0, 0, info().center[1]];
  await place(lane, P / 2, 0.2, 0.3);
  const x0 = D.state().player.pos[0];
  await S.waitSim(1.0);
  const fl = D.region('flows');
  const carried = D.state().player.pos[0] - x0;
  summary.current = { carried1s: r3(carried), zone: D.region('water').at?.zone ?? null, flow: fl?.atRat ?? null };
  if (!(carried > 0.3)) bad.push(`the current did not carry the swimmer (${r3(carried)} m in 1 s)`);
  log.push(`levels ${JSON.stringify(summary.levels)} current ${JSON.stringify(summary.current)}`);

  // 2. Rat height views (dry).
  await setLevel(0, false);
  const views = [
    ['start', anchor('arena'), -P / 2, 0.22],
    ['valve_a', anchor('valve_a'), 305 * DEG + 0.5, 0.18],
    ['valve_b', anchor('valve_b'), 240 * DEG - 0.5, 0.18],
    ['scuff', ptAt(4.6, 150 * DEG, 0), 150 * DEG + 0.25, 0.16],
    ['platforms', anchor('arena_walk_e'), -0.95, 0.24],
    ['pipe', anchor('arena_stand_e'), -P / 2, 0.2],
  ];
  for (const [name, feet, yaw, pitch] of views) {
    const ci = await place(feet, yaw, pitch);
    const n = near(feet);
    const st = D.state().player;
    summary.views.push({ name, feet: r2(feet), smallWithin2m: n, clear: ci?.clear, focus: st.focus });
    if (n === 0) bad.push(`${name}: no small prop within 2 m`);
    await pressShot(`sd_arena_${name}`);
  }

  // 3. The boss camera with Gonzo in the low ring, at each level: Haru on the low ring (swimming in the floods) facing him
  // across the grate's pool; rat height in the flood.
  const c = info().center;
  // Haru just out of the current's lane (z +-0.6: a swimmer in it is carried east), Gonzo in it.
  const haruAt = [c[0] + 1.0, 0, c[1] + 0.78];
  const gonzoAt = [c[0] + 0.3, 0, c[1] + 0.12];
  D.region('gonzo', { op: 'spawn', at: gonzoAt, yaw: 0.83 });
  for (const [name, lv, cur] of [['dry', 0, false], ['low', 0.06, true], ['full', 0.3, true]]) {
    await setLevel(lv, cur);
    D.region('gonzo', { op: 'place', at: gonzoAt, yaw: 0.83 });
    await place(haruAt, -P / 2 - 0.75, 0.25, 0.5);
    D.setCamera('arena_boss');
    await S.waitSim(0.3);
    const g = D.region('gonzo');
    summary[`boss_${name}`] = { gonzo: g ? r2(g.pos) : null, haru: r2(D.state().player.pos), mode: D.state().player.mode };
    await pressShot(`sd_arena_boss_${name}`);
  }
  D.region('gonzo', { op: 'remove' });
  // Rat height: wading the low flood by the current's lane (looking downstream at the outflow), and from the walkway at the full
  // flood over the water to the platforms.
  await setLevel(0.06, true);
  await place([info().center[0] + 1.2, 0, info().center[1] + 0.9], P / 2 - 0.2, 0.18, 0.6);
  await pressShot('sd_arena_rat_low');
  await setLevel(0.3, true);
  await place(ptAt(6.2, 75 * DEG, 0.6), -0.3, 0.2, 0.6);
  await pressShot('sd_arena_rat_full');

  // 4. drawStats of the boss view at the full flood (the water and the current's sheets drawn).
  await place(anchor('arena'), -P / 2, 0.25, 0.3);
  D.setCamera('arena_boss');
  await S.waitSim(0.3);
  const ds = await D.region('drawStats');
  const sum = (st) => Object.values(st.passes ?? {}).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
  summary.drawStats = { all: sum(ds ?? {}), passes: Object.fromEntries(Object.entries(ds?.passes ?? {}).map(([k, v]) => [k, { calls: v.calls, triangles: v.triangles }])), cull: info().cull };
  log.push(`boss view drawStats ${JSON.stringify(summary.drawStats)}`);
  await setLevel(0, false);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
