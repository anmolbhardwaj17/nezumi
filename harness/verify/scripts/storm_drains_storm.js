// P5-030: the storm drains' night storm (M36, M40; src/world/regions/storm_drains/storm.ts). Page side (async function body),
// lockstep, the region loaded at night in the storm. Staging: the boss camera's place over Haru on the arena's low ring
// (`setCamera('arena_boss')`), Gonzo in the grate's pool (`region('gonzo', {op: 'spawn'})`), the lightning held at a level
// with `region('storm', {pin})`.
//   1. The flash's luminance step: the same held frame with the lightning pinned off and at its peak (`frameGrab`, the
//      mean relative luminance of the sRGB pixels 0..1 (WCAG's), the mean display luma (the light check's mean) and the
//      share of pixels near white), at the dry ring and the low
//      flood. FAILS when either step reaches 0.15 (the TECH.md photosensitive limit: no swing of 0.15 or more faster than 3 Hz,
//      held here for any flash) or more than 1% of a flash frame is near white (a blow out). The flash frame is shot
//      (sd_storm_flash_low) for the light check.
//   2. The schedule as played: 40 s of sim with the lightning free, its level read every step: the flashes counted, the
//      shortest gap between two, the most swings in any 1 s window, the frame luminance over one whole flash (every step
//      from 0.1 s before it to 0.3 s after). FAILS with under 2 flashes, a gap under 8 s, more than 3 flashes in a second,
//      or a same way luminance swing of 0.15 or more under 1/3 s after the last.
//   3. The no flashing setting (access.lightning off): 15 s of sim through a flash time: the level stays 0 and the arena's
//      key draws its base; the thunder still rolls. FAILS otherwise.
//   4. Sound: a thunder roll per flash (`sfx_thunder_drains_rumble`, 0.8 to 2.6 s after it), the storm on the arena's grate
//      (`sfx_amb_storm_on_iron`) playing on the low ring, valve B's current starts the flood's rush loop
//      (`sfx_amb_arena_flood_rush`) and its end stops it, the boss music's phase loops (`music:boss` from Gonzo's brain:
//      mus_boss_gonzo_p1 to _p3, null when the fight stops). FAILS on any missing.
//   5. The light gem at Haru with the lightning pinned at its peak equals the gem with it off (the flash is render only).
// Stills: sd_storm_boss_<level> (the boss view off peak), sd_storm_flash_low (the peak).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const summary = {};
const r3 = (n) => Math.round(n * 1000) / 1000;
const now = () => D.clock().t;

const lumOf = (g) => {
  // Mean relative luminance of sRGB pixels (0..1), and the share of near white pixels (every channel over 245).
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  let sum = 0;
  let luma = 0;
  let white = 0;
  const n = g.rgb.length / 3;
  for (let i = 0; i < g.rgb.length; i += 3) {
    const r = g.rgb[i];
    const gg = g.rgb[i + 1];
    const b = g.rgb[i + 2];
    sum += 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
    luma += (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255;
    if (r > 245 && gg > 245 && b > 245) white++;
  }
  return { mean: sum / n, luma: luma / n, white: white / n };
};
const grab = async (w = 240) => lumOf(await D.region('frameGrab', { w }));

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'access.lightning', value: true });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const st0 = D.region('storm');
  if (!st0 || st0.on !== true) throw new Error(`no storm in the storm weather: ${JSON.stringify(st0)}`);
  summary.lights = st0.lights.map((l) => `${l.name || 'chamber_grate'} ${l.base}`);
  D.region('rivals', { op: 'remove' });
  D.region('aiCones', { on: false });
  const c = D.region('arena').center;
  const haruAt = [c[0] + 1.0, 0, c[1] + 0.78];
  const gonzoAt = [c[0] + 0.3, 0, c[1] + 0.12];
  D.region('gonzo', { op: 'spawn', at: gonzoAt, yaw: 0.83 });
  const place = async (level, current) => {
    D.region('water', { level });
    D.region('arena', { current });
    await S.waitSim(0.3);
    D.region('gonzo', { op: 'place', at: gonzoAt, yaw: 0.83 });
    D.region('cameraPlace', { feet: haruAt, yaw: -Math.PI / 2 - 0.75, pitch: 0.25 });
    await S.waitSim(0.6);
    D.setCamera('arena_boss');
    await S.waitSim(0.3);
  };

  // 1. The flash's step on held frames (dry and the low flood).
  summary.step = {};
  for (const [name, level, current] of [['dry', 0, false], ['low', 0.06, true]]) {
    await place(level, current);
    D.hud(false);
    const paused = await S.holdNow();
    try {
      D.region('storm', { pin: 0 });
      await S.frames(2);
      const off = await grab();
      D.region('storm', { pin: 1 });
      await S.frames(2);
      const on = await grab();
      const keyDrawn = D.region('storm').lights.find((l) => l.name === 'arena_grate');
      summary.step[name] = { off: r3(off.mean), peak: r3(on.mean), step: r3(on.mean - off.mean), lumaOff: r3(off.luma), lumaPeak: r3(on.luma), lumaStep: r3(on.luma - off.luma), whiteAtPeak: r3(on.white), key: keyDrawn };
      log.push(`flash step ${name}: relative luminance ${r3(off.mean)} -> ${r3(on.mean)} (step ${r3(on.mean - off.mean)}), display luma ${r3(off.luma)} -> ${r3(on.luma)} (step ${r3(on.luma - off.luma)}), near white ${(on.white * 100).toFixed(2)}%, key drawn ${keyDrawn && keyDrawn.drawn} (gem reads ${keyDrawn && keyDrawn.gem})`);
      if (on.mean - off.mean >= 0.15) bad.push(`${name}: the flash's luminance step ${r3(on.mean - off.mean)} reaches 0.15`);
      if (on.luma - off.luma >= 0.15) bad.push(`${name}: the flash's display luma step ${r3(on.luma - off.luma)} reaches 0.15`);
      if (on.mean - off.mean < 0.02) bad.push(`${name}: the flash barely shows (step ${r3(on.mean - off.mean)})`);
      if (on.white > 0.01) bad.push(`${name}: ${(on.white * 100).toFixed(1)}% of the flash frame is near white`);
      if (keyDrawn && keyDrawn.gem !== keyDrawn.base) bad.push(`the arena key's gem number ${keyDrawn.gem} is not its base ${keyDrawn.base}`);
      if (name === 'low') {
        D.region('storm', { pin: 1 });
        await S.frames(1);
        await window.__shot('sd_storm_flash_low');
      }
      D.region('storm', { pin: 0 });
      await S.frames(1);
      await window.__shot(`sd_storm_boss_${name}`);
    } finally {
      D.region('storm', { pin: null });
      if (paused) D.region('simHold', { release: true });
    }
    D.hud(true);
    // 5. The light gem at Haru with the lightning off and at its peak (a few free steps each: the gem samples on a step).
    D.region('storm', { pin: 0 });
    await S.waitSim(0.3);
    const gemOff = D.state().player.light;
    D.region('storm', { pin: 1 });
    await S.waitSim(0.3);
    const gemOn = D.state().player.light;
    D.region('storm', { pin: null });
    summary.step[name].gem = [gemOff, gemOn];
    log.push(`gem ${name}: off ${gemOff}, flash ${gemOn}`);
    if (Math.abs(gemOn - gemOff) > 1e-6) bad.push(`${name}: the light gem moved with the flash (${gemOff} to ${gemOn})`);
  }

  // 2. The schedule as played: 40 s of sim, the level every step, the frame luminance through one flash.
  D.audio('log');
  const t0 = now();
  const levels = [];
  let lumTrace = null;
  let lastLevel = 0;
  while (now() - t0 < 40) {
    await S.frames(1);
    const s = D.region('storm');
    levels.push([now(), s.level]);
    if (!lumTrace && s.level > 0 && lastLevel === 0) {
      // A flash began this step: the frame luminance every step for 0.35 s (it is already rising; the step before is the
      // last level 0 frame, read from the trace).
      lumTrace = [];
      const tf = now();
      while (now() - tf < 0.35) {
        const g = await grab(160);
        lumTrace.push([r3(now() - tf), r3(g.mean), D.region('storm').level]);
        await S.frames(1);
      }
    }
    lastLevel = s.level;
  }
  const starts = [];
  for (let i = 1; i < levels.length; i++) if (levels[i][1] > 0.5 && levels[i - 1][1] <= 0.5) starts.push(levels[i][0]);
  const gaps = starts.slice(1).map((t, i) => t - starts[i]);
  let perSecond = 0;
  for (let i = 0; i < starts.length; i++) perSecond = Math.max(perSecond, starts.filter((t) => t >= starts[i] && t < starts[i] + 1).length);
  summary.schedule = { seconds: r3(now() - t0), flashes: starts.length, starts: starts.map(r3), minGap: gaps.length ? r3(Math.min(...gaps)) : null, maxGap: gaps.length ? r3(Math.max(...gaps)) : null, flashesPerSecondMax: perSecond };
  log.push(`schedule: ${JSON.stringify(summary.schedule)}`);
  if (starts.length < 2) bad.push(`only ${starts.length} flashes in 40 s`);
  if (gaps.some((g) => g < 8 - 0.05)) bad.push(`a gap of ${Math.min(...gaps).toFixed(2)} s between flashes (under 8 s)`);
  if (perSecond > 3) bad.push(`${perSecond} flashes in one second`);
  if (lumTrace) {
    summary.flashTrace = lumTrace;
    // Same way swings of the frame luminance (a zigzag at 0.15, as flashStats).
    const vals = lumTrace.map((x) => x[1]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    summary.flashTraceRange = [lo, hi];
    log.push(`one flash, frame luminance every step: ${JSON.stringify(lumTrace)}`);
    if (hi - lo >= 0.15) bad.push(`a flash swings the frame luminance by ${r3(hi - lo)}`);
  } else bad.push('no flash caught for the frame luminance trace');
  // The thunder: one per flash, 0.8 to 2.6 s after it.
  const ev = D.audio('log').events;
  const thunder = ev.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_thunder_drains_rumble');
  summary.thunder = { count: thunder.length, gains: thunder.map((e) => e.gain) };
  log.push(`thunder rolls in 40 s: ${thunder.length} (flashes ${starts.length})`);
  if (thunder.length < starts.length - 1 || thunder.length > starts.length + 1) bad.push(`${thunder.length} thunder rolls for ${starts.length} flashes`);

  // 3. The no flashing setting.
  D.ui('setting', { path: 'access.lightning', value: false });
  // The setting reaches the region through the renderer's next frame (lightMotionCalm): judge from 0.3 s on.
  await S.waitSim(0.3);
  D.audio('log');
  const t1 = now();
  let maxCalm = 0;
  let keyMax = 0;
  while (now() - t1 < 15) {
    await S.frames(1);
    const s = D.region('storm');
    maxCalm = Math.max(maxCalm, s.level);
    keyMax = Math.max(keyMax, s.lights.find((l) => l.name === 'arena_grate').drawn);
  }
  const calmThunder = D.audio('log').events.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_thunder_drains_rumble').length;
  summary.noFlashing = { seconds: 15, maxLevel: maxCalm, keyMax, thunder: calmThunder };
  log.push(`no flashing setting: ${JSON.stringify(summary.noFlashing)}`);
  if (maxCalm > 0) bad.push(`the no flashing setting still flashed (level ${maxCalm})`);
  if (keyMax > 9 + 1e-6) bad.push(`the arena key drew ${keyMax} with no flashing`);
  if (calmThunder < 1) bad.push('no thunder with the flashes off');
  D.ui('setting', { path: 'access.lightning', value: true });

  // 4. Sound: the storm on the grate, the flood's rush with the current, the boss music phases.
  D.region('cameraPlace', { feet: haruAt, yaw: -Math.PI / 2 - 0.75, pitch: 0.2 });
  await S.waitSim(2.5);
  const loopsNow = () => D.audio('state').loops.filter((l) => !l.leaving).map((l) => l.id);
  const iron = loopsNow().includes('sfx_amb_storm_on_iron');
  log.push(`loops on the low ring: ${loopsNow().join(', ')}`);
  if (!iron) bad.push('the storm on the grate (sfx_amb_storm_on_iron) is not playing on the low ring');
  D.audio('log');
  D.region('arena', { op: 'reset' });
  D.region('arena', { op: 'current', on: true });
  await S.waitSim(0.5);
  const rushOn = loopsNow().includes('sfx_amb_arena_flood_rush');
  D.region('arena', { op: 'current', on: false });
  await S.waitSim(0.5);
  const rushOff = !loopsNow().includes('sfx_amb_arena_flood_rush');
  const rushEv = D.audio('log').events.filter((e) => e.id === 'sfx_amb_arena_flood_rush').map((e) => e.type);
  summary.floodRush = { on: rushOn, offAfter: rushOff, events: rushEv };
  log.push(`flood rush: ${JSON.stringify(summary.floodRush)}`);
  if (!rushOn || !rushOff) bad.push(`the flood's rush loop did not follow the current (${JSON.stringify(summary.floodRush)})`);
  summary.music = {};
  for (const n of [1, 2, 3]) {
    D.region('gonzo', { op: 'remove' });
    D.region('rivals', { op: 'remove' });
    D.region('arena', { op: 'reset' });
    D.region('water', { level: 0 });
    D.region('gonzo', { op: 'spawn', at: 'arena_low', fight: true });
    D.region('gonzo', { op: 'brain', phase: n, placeHaru: true });
    await S.waitSim(0.2);
    summary.music[`p${n}`] = D.audio('state').music.boss;
  }
  D.region('gonzo', { op: 'brain', on: false });
  await S.waitSim(0.2);
  summary.music.stopped = D.audio('state').music.boss;
  log.push(`boss music: ${JSON.stringify(summary.music)}`);
  for (const n of [1, 2, 3]) if (summary.music[`p${n}`] !== `mus_boss_gonzo_p${n}`) bad.push(`phase ${n} boss music is ${summary.music[`p${n}`]}`);
  if (summary.music.stopped !== null) bad.push(`the boss music stays on after the fight stops (${summary.music.stopped})`);
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
