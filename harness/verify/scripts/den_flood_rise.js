// Rising water in the den (P4-012, GAME.md "Chapter 3 systems": Rising water; M28 "the den floods"). Page-side: the body of
// an async function. Rules (VERIFY.md autopilot): staging only (a respawn on the dais, region('water') starts the rise and
// holds levels for the stills, debug cameras); the rat's own moves go through debug.input only.
// Region den, past era, storm, night (P4-026 builds the flashback variants; this is the den's past build in a storm).
//   A  The rise: region('water', {rise: {from 0, to 0.45, over 270}}) runs on the sim clock (time scale 12) while the rat
//      sits dry on the shrine dais (0.7 m). The level is read on held steps at 90 s, 180 s and 270 s (0.15, 0.30, 0.45, each
//      within 2 mm), and once more at 300 s (held at 0.45). The islands go under lowest first: the water:island events in
//      the order of their tops (Tetsu's tatami, the stove step, the stall, the stove, the bench), each when the level
//      passes its top (+5 mm). The rat on the dais stays dry (not swimming, no wading).
//   B  Stills at three levels (0.15, 0.30, 0.45, held): the rat swims in the east room among the islands (placed on the
//      floor between the nests and Tetsu's tatami: water that deep floats it), from two views: the room from over the drain
//      and low over the water toward the hatch wall.
//      Each still also quotes the rat (mode swim, the feet 5 cm under the surface) and the islands under.
//      P4-026: first the rat entering the water: walked off the past bench (0.30) into the room flooded to 0.15 (input
//      only), shot den_flood_rise_enter just after its first swimming step.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);
const fail = (reason, extra = {}) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, ...extra });
const player = () => D.state().player;
const W = (a) => D.region('water', a || {});
const summary = {};
const shots = [];

try {
  if (D.state().region !== 'den') return fail(`region is ${D.state().region}, not den`);
  const info = D.region('denInfo');
  note(`den ${JSON.stringify(info && { era: info.era, weather: info.weather, time: info.time })}, rat ${(D.region('playerLoadout') || {}).variant}`);
  if (!info || info.era !== 'past' || info.weather !== 'storm') return fail(`not the past storm den: ${JSON.stringify(info)}`);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  const w0 = W();
  if (!w0.rising) return fail('the den has no rising water');
  if (w0.rising.level !== 0 || w0.zones.some((z) => z.id === 'rising_water')) return fail(`the den is not dry at the load: ${JSON.stringify(w0.rising)}`);
  const tops = w0.rising.islands.map((i) => [i.id, i.top]);
  note(`islands ${JSON.stringify(tops)}`);

  // ---- A. The rise, with the rat dry on the dais.
  D.respawn('shrine');
  await S.frames(12);
  const onDais = player().pos;
  note(`rat on the dais at ${JSON.stringify(onDais.map(r4))}`);
  const t0 = S.clock().t;
  W({ rise: { from: 0, to: 0.45, over: 270 } });
  D.timeScale(12);
  const samples = [];
  for (const at of [90, 180, 270, 300]) {
    await S.holdAt(t0 + at);
    const w = W();
    const p = player();
    samples.push({ t: r4(w.rising.t), level: w.rising.level, surface: w.rising.surface, under: w.rising.islands.filter((i) => i.under).map((i) => i.id), rat: { mode: p.mode, y: r4(p.pos[1]), wading: p.wading } });
    note(`at ${at} s: ${JSON.stringify(samples[samples.length - 1])}`);
  }
  S.release();
  D.timeScale(1);
  const want = [0.15, 0.3, 0.45, 0.45];
  for (let i = 0; i < want.length; i++) {
    const s = samples[i];
    if (Math.abs(s.level - want[i]) > 0.002) return fail(`level at ${s.t} s is ${s.level}, want ${want[i]} (+-0.002)`, { samples });
  }
  if (samples.some((s) => s.rat.mode !== 'ground' || s.rat.wading)) return fail(`the rat on the dais got wet: ${JSON.stringify(samples.map((s) => s.rat))}`);
  const islandEv = D.events()
    .filter((e) => e.type === 'water:island' && e.t >= t0 - 1e-6)
    .map((e) => ({ t: r4(e.t - t0), ...e.data }));
  note(`islands went under: ${JSON.stringify(islandEv)}`);
  const order = islandEv.filter((e) => e.under).map((e) => e.id);
  const byTop = [...tops].sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  if (JSON.stringify(order) !== JSON.stringify(byTop)) return fail(`islands went under as ${JSON.stringify(order)}, want ${JSON.stringify(byTop)}`);
  for (const e of islandEv) {
    // The level when each went under is just over its top (the clock moves 12 steps a frame: 0.2 s, 0.33 mm of rise).
    if (e.level < e.top + 0.005 - 1e-6 || e.level > e.top + 0.0065) return fail(`${e.id} (top ${e.top}) went under at level ${e.level}`);
  }
  summary.rise = { samples, islands: islandEv };

  // ---- B. Stills at three levels: the rat swims in the middle room among the islands.
  // The east room from over the drain: Tetsu's tatami (south), the pups' nests, the bench (north), the hatch wall; and low
  // over the water behind the rat toward the hatch wall's scum line.
  const views = (level) => ({
    room: { pos: [2.05, 0.95, 1.15], target: [3.85, 0.12, -0.45] },
    low: { pos: [2.6, level + 0.22, 0.75], target: [4.3, level - 0.02, -0.25] },
  });
  D.hud(false);
  // P4-026: the rat entering the water. On the past bench's top (an island at 0.30) facing the flooded room at 0.15, walked
  // off its south edge with the stick (input only); the still is taken a moment after the first swimming step (the splash
  // and the ring on the surface), from the room toward the bench. It must swim, its feet 5 cm under the surface.
  {
    W({ level: 0.15 });
    D.region('cameraPlace', { feet: [3.8, 0.33, -1.68], yaw: 0, pitch: 0.3 });
    await S.frames(20);
    const t0e = S.clock().t;
    D.input('move', [0, 1]);
    await S.until('the rat to swim off the bench', () => player().mode === 'swim', 4);
    const tIn = S.clock().t;
    await S.waitSim(0.12);
    D.input('move', [0, 0]);
    D.setCamera({ pos: [3.05, 0.5, -0.55], target: [3.8, 0.12, -1.35] });
    await S.frames(4);
    const p = player();
    const w = W();
    const enter = { level: w.rising.level, mode: p.mode, feetY: r4(p.pos[1]), float: r4(w.rising.surface - p.pos[1]), offBench: r4(tIn - t0e) };
    note(`enter: ${JSON.stringify(enter)}`);
    if (p.mode !== 'swim' || Math.abs(enter.float - 0.05) > 0.02) return fail(`the rat did not enter the water: ${JSON.stringify(enter)}`);
    summary.enter = enter;
    await S.shot('den_flood_rise_enter');
    shots.push('den_flood_rise_enter');
  }
  for (const level of [0.15, 0.3, 0.45]) {
    W({ level });
    D.region('cameraPlace', { feet: [3.35, 0, 0.0], yaw: Math.PI * 0.5 });
    await S.frames(30);
    const p = player();
    const w = W();
    const row = { level: w.rising.level, mode: p.mode, feetY: r4(p.pos[1]), float: r4(w.rising.surface - p.pos[1]), under: w.rising.islands.filter((i) => i.under).map((i) => i.id) };
    note(`still at ${level}: ${JSON.stringify(row)}`);
    if (p.mode !== 'swim' || Math.abs(w.rising.surface - p.pos[1] - 0.05) > 0.004) return fail(`at level ${level} the rat is not floating: ${JSON.stringify(row)}`);
    summary[`still_${level}`] = row;
    for (const [name, v] of Object.entries(views(level))) {
      D.setCamera(v);
      await S.frames(8);
      const shot = `den_flood_rise_${String(Math.round(level * 100)).padStart(3, '0')}_${name}`;
      await S.shot(shot);
      shots.push(shot);
    }
  }
  W({ level: 0 });
  D.hud(true);
  return { ok: true, summary, shots, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.timeScale(1);
}
