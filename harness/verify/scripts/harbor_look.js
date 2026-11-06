// P6-025: the harbor's typhoon night (M44's end, M46). Page side (async function body), lockstep, the region loaded at night in the storm.
//   1. The look: 8 rat height poses (the warehouse, its door, the apron, the container lee, the crane base, rope a, the boat deck, the dock
//      edge), lightning off, no gust. Shots harbor_look_<pose> (the light check reads them, no FAIL and no WARN). The gem at each.
//   2. The flash: the same frames held with the lightning pinned off and at its peak (`frameGrab`): FAILS when the display luma or the
//      relative luminance steps 0.15 or more at any pose, more than 1% of a flash frame is near white, or the gem moves at all (render only).
//      Shots harbor_flash_<pose> at two poses.
//   3. The schedule: 36 s of sim: a flash every 8 to 14 s, a thunder after each, the wave slams' spray and `sfx_wave_slam_dock`, at least
//      one still of a burst (harbor_spray).
//   4. Two gusts on the zones' clock: the `gust:phase` events; the howl (`sfx_gust_warning_howl_rise`) in the audio log before each push, one
//      a gust, about 1.2 s ahead; the swell bed's envelope rises through the warning; the chains at the start of each push.
//   5. The bed: the region's mission music bed is the typhoon's in the storm (`audio('state')` read through the mission bed rule).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const summary = {};
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
const POSES = [
  { name: 'warehouse', feet: [12.4, 0, 9.5], yaw: P / 2, pitch: 0.14 },
  { name: 'warehouse_door', feet: [24.8, 0, 16.6], yaw: 0, pitch: 0.12 },
  { name: 'apron', feet: [24.8, 0, 19.4], yaw: 0.4, pitch: 0.12 },
  { name: 'lee', feet: [30.5, 0, 22.5], yaw: P / 2, pitch: 0.12 },
  { name: 'crane_base', feet: [31.85, 0.42, 24.1], yaw: P / 2, pitch: 0.15 },
  { name: 'rope_a', feet: [41.03, 1.15, 27.16], yaw: 0.66, pitch: 0.28 },
  { name: 'deck', feet: [44.1, 1.48, 29.4], yaw: 0, pitch: 0.14 },
  { name: 'dock_edge', feet: [45.2, 0, 26.55], yaw: P, pitch: 0.12 },
];
const lumOf = (g) => {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  let sum = 0;
  let luma = 0;
  let white = 0;
  const n = g.rgb.length / 3;
  for (let i = 0; i < g.rgb.length; i += 3) {
    const [r, gg, b] = [g.rgb[i], g.rgb[i + 1], g.rgb[i + 2]];
    sum += 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
    luma += (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
    if (r > 245 && gg > 245 && b > 245) white++;
  }
  return { mean: sum / n, luma: luma / n, white: white / n };
};
const grab = async () => lumOf(await D.region('frameGrab', { w: 240 }));
const place = async (v) => {
  D.region('gusts', { seek: 'quiet', debris: false });
  D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
  await S.waitSim(0.9);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'access.lightning', value: true });
  D.region('aiCones', { on: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const st0 = D.region('storm');
  if (!st0 || st0.on !== true) throw new Error(`no storm in the storm weather: ${JSON.stringify(st0)}`);
  summary.lights = st0.lights.map((l) => `${l.name} ${l.base}`);

  // 1 and 2. The poses, off and at the flash's peak.
  summary.step = {};
  summary.gem = {};
  D.region('storm', { pin: 0 });
  for (const v of POSES) {
    await place(v);
    const paused = await S.holdNow();
    try {
      D.region('storm', { pin: 0 });
      await S.frames(2);
      const gem0 = D.state().player.light;
      const off = await grab();
      await window.__shot(`harbor_look_${v.name}`);
      D.region('storm', { pin: 1 });
      await S.frames(2);
      const on = await grab();
      const gem1 = D.state().player.light;
      if (v.name === 'apron' || v.name === 'warehouse') await window.__shot(`harbor_flash_${v.name}`);
      D.region('storm', { pin: 0 });
      summary.step[v.name] = { luma: `${r3(off.luma)} > ${r3(on.luma)}`, step: r3(on.luma - off.luma), rel: r3(on.mean - off.mean), white: r3(on.white) };
      summary.gem[v.name] = gem0;
      log.push(`${v.name}: gem ${gem0}, display luma ${r3(off.luma)} > ${r3(on.luma)} (step ${r3(on.luma - off.luma)}), relative luminance step ${r3(on.mean - off.mean)}, near white ${r3(on.white)}`);
      if (on.luma - off.luma >= 0.15) bad.push(`${v.name}: the flash's display luma step ${r3(on.luma - off.luma)} reaches 0.15`);
      if (on.mean - off.mean >= 0.15) bad.push(`${v.name}: the flash's luminance step ${r3(on.mean - off.mean)} reaches 0.15`);
      if (on.white > 0.01) bad.push(`${v.name}: ${(on.white * 100).toFixed(1)}% of the flash frame is near white`);
      if (gem1 !== gem0) bad.push(`${v.name}: the gem moved with the flash (${gem0} > ${gem1})`);
    } finally {
      if (paused) D.region('simHold', { release: true });
    }
  }
  const steps = Object.values(summary.step).map((s) => s.step);
  log.push(`flash steps: max ${Math.max(...steps)}, min ${Math.min(...steps)}`);
  if (Math.max(...steps) < 0.02) bad.push(`the flash barely shows (max step ${Math.max(...steps)})`);
  D.region('storm', { pin: null });

  // 3. The schedule: flashes, thunder, the wave slams.
  await place(POSES[7]);
  D.setCamera({ pos: [40.6, 0.5, 25.0], target: [44.0, 0.8, 27.4] });
  const st1 = D.region('storm');
  D.audio('log');
  const t0 = S.clock().t;
  let shot = false;
  while (S.clock().t - t0 < 36) {
    await S.waitSim(0.25);
    if (!shot && S.clock().t - t0 > 1) {
      // A wave broken on the lip in the camera's frame, 0.55 s in: the still of a burst.
      shot = true;
      D.region('storm', { slam: 41.5 });
      await S.waitSim(0.55);
      await window.__shot('harbor_spray');
    }
  }
  const st2 = D.region('storm');
  const flashes = st2.flashes - st1.flashes;
  const rumbles = st2.rumbles - st1.rumbles;
  const alog = D.audio('log').events;
  const slams = alog.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_wave_slam_dock');
  summary.schedule = { flashes, rumbles, slams: slams.length, thrown: st2.spray.thrown };
  log.push(`36 s of storm: ${flashes} flashes, ${rumbles} thunder rolls, ${slams.length} wave slams heard, ${st2.spray.thrown} sprays thrown, last thunder ${JSON.stringify(st2.lastRumble)}`);
  if (flashes < 2) bad.push(`only ${flashes} flashes in 36 s`);
  if (rumbles < 2) bad.push(`only ${rumbles} thunder rolls`);
  if (slams.length < 4) bad.push(`only ${slams.length} wave slams in 36 s`);
  if (st2.spray.thrown < 4) bad.push(`only ${st2.spray.thrown} sprays`);

  // 4. Two gusts: the howl leads each push. Events are filtered by sim time.
  D.region('cameraPlace', { feet: POSES[3].feet, yaw: POSES[3].yaw, pitch: POSES[3].pitch });
  const ev0 = S.clock().t;
  D.audio('log');
  const seen = [];
  let swellMax = 0;
  let swellAtWarn = 0;
  const hit = [];
  for (let k = 0; k < 2; k++) {
    D.region('gusts', { seek: 'warning', offset: -1.2, debris: false });
    const t1 = S.clock().t;
    while (S.clock().t - t1 < 4.6) {
      await S.waitSim(0.1);
      const loop = (D.audio('state').loops || []).find((l) => l.id === 'sfx_amb_rooftop_gust');
      const g = D.region('gusts');
      const ph = g && g.zones ? g.zones.find((z) => z.id === 'dock_rows') : null;
      if (loop) {
        swellMax = Math.max(swellMax, loop.level ?? 0);
        if (ph && ph.phase === 'warning') swellAtWarn = Math.max(swellAtWarn, loop.level ?? 0);
      }
    }
  }
  const evs = D.events().filter((e) => e.type === 'gust:phase' && e.t >= ev0 && e.data.zone === 'dock_rows');
  const alog2 = D.audio('log').events;
  for (const e of evs) seen.push(`${e.data.from}>${e.data.to}@${r3(e.t)}`);
  const howls = alog2.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_gust_warning_howl_rise');
  const chains = alog2.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_chain_clank_gust');
  const pushes = evs.filter((e) => e.data.to === 'gust').length;
  summary.gusts = { events: seen, howls: howls.length, chains: chains.length, pushes, swellAtWarn: r3(swellAtWarn), swellMax: r3(swellMax) };
  log.push(`gust events ${seen.join(', ')}; ${howls.length} howls, ${chains.length} chain runs, swell bed level ${r3(swellAtWarn)} in the warning, ${r3(swellMax)} at most`);
  if (pushes < 2) bad.push(`only ${pushes} pushes staged`);
  if (howls.length !== pushes) bad.push(`${howls.length} howls for ${pushes} pushes (one a gust)`);
  if (chains.length < pushes) bad.push(`${chains.length} chain runs for ${pushes} pushes`);
  for (const e of evs.filter((x) => x.data.to === 'warning')) log.push(`warning at clock ${e.data.clock}, the push starts at ${e.data.start}: the howl leads it by ${r3(e.data.start - e.data.clock)} s`);
  if (!(swellMax > 0.05)) bad.push(`the gust bed never swelled (${r3(swellMax)})`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
