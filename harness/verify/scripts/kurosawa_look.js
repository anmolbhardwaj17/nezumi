// P6-032: the Kurosawa roof's typhoon night under the red neon (M49). Page side (async function body), lockstep, the region loaded at night in the storm.
// window.__kuroLook.case:
//   look   the 8 poses of the task (door, tank, catwalk, antenna, Tetsu's corner, the edge, the slip strip, the letter lane) at rat height and at the
//          boss camera's arm, Shiro in the frame in the boss view, with 黒 up, then with 黒 down (the same poses; the lane's stand moves off the panel).
//          Shots kurosawa_look_<up|down>_<rat|boss>_<pose> (the light check reads them: no FAIL, no WARN). The gem at each pose, lightning off, no gust.
//   flash  the held frames with the lightning pinned off and at its peak (`frameGrab`): FAILS when the display luma steps 0.15 or more at any of the 8
//          poses (each with Shiro in frame) or 1% of the frame is near white, or the gem moves. Shots kurosawa_flash_<pose> at three poses, Shiro's wet fur
//          among them. Then 30 s of sim: a flash every 8 to 14 s and a thunder after each.
//   perf   drawStats with Shiro, then Shiro and Tetsu in the tail hold's shot, the rain on (no debris here: the roof has no upwind stock), and memory.
//   sound  the beds and the music: the region's loops, the sign's buzz by the sign and at the door, `audio('state').music` through the fight's phases
//          (the game events quoted), the stem on each.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__kuroLook || { case: 'look' };
const log = [];
const bad = [];
const summary = {};
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const H = (a) => D.region('kurosawa', a);
const G = (a) => D.region('shiroBoss', a);

/** feet, yaw at rat height; `boss`: where Shiro stands in the boss view (he stands in the follow camera's frame). `down`: another stand once 黒 lies there. */
const POSES = [
  { name: 'door', feet: [4.7, 0, 7.05], yaw: P / 2, pitch: 0.14, boss: { feet: [5.9, 0, 6.2] }, shiro: [7.4, 0, 6.2], syaw: -P / 2 },
  { name: 'tank', feet: [12.4, 0, 4.4], yaw: 2.0, pitch: 0.14, shiro: [13.9, 0, 3.8], syaw: -1.4 },
  { name: 'catwalk', feet: [16.38, 0.9, 7.1], yaw: P / 2, pitch: 0.2, side: 'catwalk', shiro: [15.0, 0, 7.1], syaw: P / 2 },
  { name: 'antenna', feet: [15.2, 0, 13.98], yaw: P / 2, pitch: 0.2, shiro: [14.0, 0, 12.6], syaw: 0.9 },
  { name: 'tetsu', feet: [12.3, 0, 14.95], yaw: P, pitch: 0.14, shiro: [12.3, 0, 13.3], syaw: 0 },
  { name: 'edge', feet: [18.9, 0, 2.2], yaw: P / 2, pitch: 0.12, shiro: [17.5, 0, 3.1], syaw: 1.2 },
  { name: 'slip', feet: [17.2, 0, 4.2], yaw: 2.4, pitch: 0.14, shiro: [18.4, 0, 3.0], syaw: -0.8 },
  { name: 'lane', feet: [11.0, 0, 7.1], yaw: P / 2, pitch: 0.16, down: { feet: [12.9, 0, 10.0], yaw: 2.3 }, shiro: [12.6, 0, 7.1], syaw: -P / 2 },
];
const BOSS = { arm: 1.6, pitch: 0.5 };

const lumOf = (g) => {
  let luma = 0;
  let white = 0;
  const n = g.rgb.length / 3;
  for (let i = 0; i < g.rgb.length; i += 3) {
    const [r, gg, b] = [g.rgb[i], g.rgb[i + 1], g.rgb[i + 2]];
    luma += (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
    if (r > 245 && gg > 245 && b > 245) white++;
  }
  return { luma: luma / n, white: white / n };
};
const grab = async () => lumOf(await D.region('frameGrab', { w: 240 }));
const place = async (v, o = {}) => {
  D.region('gusts', { seek: 'quiet', debris: false });
  const feet = o.feet ?? v.feet;
  const yaw = o.yaw ?? v.yaw;
  D.region('cameraPlace', { feet, yaw, pitch: o.pitch ?? v.pitch, ...(o.arm ? { arm: o.arm } : {}) });
  await S.waitSim(0.7);
};
const stageShiro = async (v) => {
  G({ op: 'remove' });
  G({ op: 'spawn', at: v.shiro, yaw: v.syaw, id: 'shiro_boss' });
  await S.waitSim(0.3);
};

async function shootAll(tag) {
  const gems = {};
  for (const v of POSES) {
    const o = tag === 'down' && v.down ? v.down : {};
    await place(v, o);
    gems[v.name] = D.state().player.light;
    await window.__shot(`kurosawa_look_${tag}_rat_${v.name}`);
    await stageShiro(v);
    await place(v, { ...o, ...(v.boss ?? {}), ...BOSS });
    await window.__shot(`kurosawa_look_${tag}_boss_${v.name}`);
    G({ op: 'remove' });
    log.push(`${tag} ${v.name}: gem ${gems[v.name]}`);
  }
  summary[`gem_${tag}`] = gems;
}

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'access.lightning', value: true });
  D.region('aiCones', { on: false });
  D.hud(false);
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const st0 = D.region('storm');
  if (!st0 || st0.on !== true) throw new Error(`no storm in the storm weather: ${JSON.stringify(st0)}`);

  if (C.case === 'look') {
    D.region('storm', { pin: 0 });
    await shootAll('up');
    // The pounce ring, the spray and the bell up at once, on the red floor by the sign (P6-031: the ring's colour is this pass's call).
    await stageShiro(POSES[7]);
    await place(POSES[7], BOSS);
    G({ op: 'fxAll' });
    await S.waitSim(0.1);
    await window.__shot('kurosawa_look_ring');
    G({ op: 'fxAll', on: false });
    G({ op: 'remove' });
    H({ op: 'fall' });
    await S.until('the landing', () => H({}).letter === 'down' && H({}).letterT > 0.7, 8);
    await shootAll('down');
    D.region('storm', { pin: null });
    H({ op: 'reset' });
  }

  if (C.case === 'flash') {
    summary.lights = st0.lights.map((l) => `${l.name} ${l.base}`);
    summary.step = {};
    D.region('storm', { pin: 0 });
    for (const v of POSES) {
      await stageShiro(v);
      await place(v, { ...(v.boss ?? {}), ...BOSS });
      const paused = await S.holdNow();
      try {
        D.region('storm', { pin: 0 });
        await S.frames(2);
        const gem0 = D.state().player.light;
        const off = await grab();
        D.region('storm', { pin: 1 });
        await S.frames(2);
        const on = await grab();
        const gem1 = D.state().player.light;
        if (['door', 'lane', 'edge'].includes(v.name)) await window.__shot(`kurosawa_flash_${v.name}`);
        D.region('storm', { pin: 0 });
        const step = r3(on.luma - off.luma);
        summary.step[v.name] = { luma: `${r3(off.luma)} > ${r3(on.luma)}`, step, white: r3(on.white) };
        log.push(`${v.name}: gem ${gem0}, display luma ${r3(off.luma)} > ${r3(on.luma)} (step ${step}), near white ${r3(on.white)}`);
        if (step >= 0.15) bad.push(`${v.name}: the flash's display luma step ${step} reaches 0.15`);
        if (on.white > 0.01) bad.push(`${v.name}: ${(on.white * 100).toFixed(1)}% of the flash frame is near white`);
        if (gem1 !== gem0) bad.push(`${v.name}: the gem moved with the flash (${gem0} > ${gem1})`);
      } finally {
        if (paused) D.region('simHold', { release: true });
      }
      G({ op: 'remove' });
    }
    const steps = Object.values(summary.step).map((s) => s.step);
    log.push(`flash steps: max ${Math.max(...steps)}, min ${Math.min(...steps)}`);
    if (Math.max(...steps) < 0.02) bad.push(`the flash barely shows (max step ${Math.max(...steps)})`);
    D.region('storm', { pin: null });
    await place(POSES[0]);
    const st1 = D.region('storm');
    const t0 = S.clock().t;
    while (S.clock().t - t0 < 30) await S.waitSim(0.5);
    const st2 = D.region('storm');
    summary.schedule = { flashes: st2.flashes - st1.flashes, rumbles: st2.rumbles - st1.rumbles };
    log.push(`30 s of storm: ${summary.schedule.flashes} flashes, ${summary.schedule.rumbles} thunder rolls`);
    if (summary.schedule.flashes < 2) bad.push(`only ${summary.schedule.flashes} flashes in 30 s`);
    if (summary.schedule.rumbles < 2) bad.push(`only ${summary.schedule.rumbles} thunder rolls`);
  }
  if (C.case === 'sound') {
    // The beds at the door and by the sign.
    await place(POSES[0]);
    await S.waitSim(1);
    const loops = (at) => (D.audio('state').loops || []).filter((l) => !l.leaving).map((l) => `${l.id} ${r3(l.gain ?? 0)}`);
    const door = loops('door');
    const buzzAt = (list) => list.find((l) => l.startsWith('sfx_amb_neon_sign_buzz_storm'));
    await place(POSES[2]);
    await S.waitSim(1);
    const sign = loops('sign');
    summary.beds = { door, sign };
    log.push(`at the door: ${door.join(', ')}`);
    log.push(`on the catwalk: ${sign.join(', ')}`);
    for (const id of ['sfx_amb_typhoon_rooftop_wind', 'sfx_amb_typhoon_rain_harbor']) if (!sign.some((l) => l.startsWith(id))) bad.push(`no ${id} on the roof`);
    const g = (l) => (l ? Number(l.split(' ')[1]) : 0);
    if (!(g(buzzAt(sign)) > g(buzzAt(door)) + 0.1)) bad.push(`the sign's buzz does not rise toward the sign: door ${buzzAt(door)}, catwalk ${buzzAt(sign)}`);
    // The music on each phase. The events come from the fight's brain.
    const t0 = S.clock().t;
    summary.music = {};
    G({ op: 'spawn', at: [10.0, 0, 8.0], yaw: 0, fight: true, id: 'shiro_boss' });
    for (const n of [1, 2, 3]) {
      G({ op: 'brain', phase: n, placeHaru: true });
      await S.waitSim(0.25);
      const m = D.audio('state').music;
      summary.music[`p${n}`] = { boss: m.boss, phase: m.bossPhase, mix: m.bossMix };
    }
    const evs = D.events().filter((e) => e.t >= t0 && e.type === 'boss:phase').map((e) => `boss:phase n ${e.data.n} id ${e.data.id} at ${r3(e.t)}`);
    summary.events = evs;
    log.push(`game events: ${evs.join('; ')}`);
    log.push(`music: ${JSON.stringify(summary.music)}`);
    const want = { p1: ['mus_boss_shiro_p1', null], p2: ['mus_boss_shiro_p1', 'mus_boss_shiro_p2_layer'], p3: ['mus_boss_shiro_p3_rescue', null] };
    for (const [k, [bed, layer]] of Object.entries(want)) {
      const mix = summary.music[k].mix;
      if (!mix || mix.bed !== bed || mix.layer !== layer) bad.push(`${k} plays ${JSON.stringify(mix)}`);
    }
    if (evs.length < 3) bad.push(`only ${evs.length} boss:phase events`);
    G({ op: 'brain', on: false });
    await S.waitSim(0.2);
    summary.stopped = D.audio('state').music.boss;
    if (summary.stopped !== null) bad.push(`the boss music stays on after the fight stops (${summary.stopped})`);
    G({ op: 'remove' });
  }
  if (C.case === 'perf') {
    // drawStats and memory at the arena's widest view: the roof alone, then Shiro with his fx up, then the tail hold's shot with Shiro and Tetsu in. The budget is TECH's: under 250 calls, 600k triangles.
    const sum = (ds) => ({ calls: Object.values(ds.passes).reduce((x, p) => x + p.calls, 0), triangles: Object.values(ds.passes).reduce((x, p) => x + p.triangles, 0) });
    const memOf = () => {
      const m = D.region('memory');
      return m && { textures: m.textures, textureMB: m.textureMB, geometries: m.geometries, programs: m.programs };
    };
    const rain = () => D.region('particles');
    await place({ feet: [4.7, 0, 7.05], yaw: 1.57, pitch: 0.14 });
    summary.roof = sum(await D.region('drawStats'));
    G({ op: 'spawn', at: [9.0, 0, 8.6], yaw: -1.2, id: 'shiro_boss' });
    await S.waitSim(0.4);
    G({ op: 'fxAll' });
    await S.waitSim(0.1);
    summary.shiro = sum(await D.region('drawStats'));
    G({ op: 'fxAll', on: false });
    G({ op: 'remove' });
    G({ op: 'spawn', at: [18.0, 0, 2.2], yaw: 1.57, fight: true, id: 'shiro_boss' });
    const b = G({ op: 'brain', phase: 3, placeHaru: true });
    log.push(`phase 3: ${JSON.stringify(b && b.brain && b.brain.mode)}`);
    await S.until('the window', () => D.region('tailHold')?.phase === 'window', 8);
    await S.waitSim(0.4);
    D.input('gadget', true);
    await S.until('the hold', () => D.region('tailHold')?.phase === 'hold', 3);
    D.input('gadget', false);
    D.region('tailHold', { op: 'stage', held: 8.6 });
    await S.waitSim(0.6);
    const ti = D.region('tailHold');
    summary.tail = sum(await D.region('drawStats'));
    summary.tetsu = ti && ti.tetsuBody;
    await window.__shot('kurosawa_look_tail_stats');
    D.region('tailHold', { op: 'stop' });
    G({ op: 'brain', on: false });
    G({ op: 'remove' });
    summary.memory = memOf();
    log.push(`rain ${JSON.stringify(rain())}`);
    log.push(`drawStats ${JSON.stringify({ roof: summary.roof, shiro: summary.shiro, tail: summary.tail })}, tetsu ${JSON.stringify(summary.tetsu)}, memory ${JSON.stringify(summary.memory)}`);
    for (const k of ['roof', 'shiro', 'tail']) {
      if (summary[k].calls >= 250) bad.push(`${k}: ${summary[k].calls} calls`);
      if (summary[k].triangles >= 600000) bad.push(`${k}: ${summary[k].triangles} triangles`);
    }
  }
  D.hud(true);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e), log, summary };
}
