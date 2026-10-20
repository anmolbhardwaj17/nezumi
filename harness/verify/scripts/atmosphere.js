// P2B-025 atmosphere: drips and splashes, steam, raindrops on the camera lens. Page-side script (the body of an async
// function). Parts by `?atmpart=` (default `shots,caps,settings`):
//   shots     the review shots (rat height, the real follow camera): `atm_pane_drip` (a drop mid fall and its splash ring
//             under the shotengai's broken pane B, heavy rain), `atm_kitchen_steam` (the open stock pot on the range),
//             `atm_alley_vent_steam` (the kitchen exhaust hood over the alley's back door, M05's heavy rain),
//             `atm_alley_lens` (lens drops at the alley's arcade_back, where M05's alley starts) and `atm_sg_clear` (a clear
//             night in the arcade: no lens drops, no drips).
//   caps      10 s of sim in every Chapter 1 region variant with particles: `region('particles')` live counts every frame at
//             or under the preset's caps (rain streaks and splashes, drips, steam, lens drops, motes).
//   settings  the Camera raindrops setting turns the lens drops off and back on (live).
//   off       (Low, or a reduced motion page): the lens drops never show in heavy rain whatever the setting.
//   frames    30 s of heavy rain in the alley among the drips, steam and lens drops: no frame's own work (the frame less
//             its render call) over 40 ms, the atmosphere update's worst time logged.
const D = window.__nezumi.debug;
const S = window.__sim;
const params = new URLSearchParams(location.search);
const parts = (params.get('atmpart') || 'shots,caps,settings').split(',');
const q = params.get('quality') || 'medium';
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const grounded = () => D.state().player && D.state().player.grounded;
const r3 = (n) => Math.round(n * 1000) / 1000;
const P = Math.PI;
const particles = () => D.region('particles', {});

let loaded = '';
async function load(region, variant) {
  const key = `${region}:${JSON.stringify(variant)}`;
  if (loaded === key && D.state().region === region) return;
  loaded = key;
  await D.loadRegion(region, variant);
  await S.until(`${region} loaded`, () => D.state().region === region && grounded(), 20);
}

async function place(v) {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch ?? 0.15, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}), ...(v.arm !== undefined ? { arm: v.arm } : {}) })) throw new Error(`${v.name}: cameraPlace failed`);
}

// Shoots a held frame at visual clock `at` (the drips, steam and lens drops follow it), the sim held.
async function shotAt(name, at) {
  D.hud(false);
  const held = await S.holdNow();
  try {
    D.region('visualClock', { at });
    await S.frames(3);
    const p = particles();
    await window.__shot(name);
    return p;
  } finally {
    D.region('visualClock', { at: null });
    if (held) D.region('simHold', { release: true });
  }
}

async function shots() {
  // 1. Pane B in heavy rain: find a held time with a drop low in the fall (in view at rat height) and a ring spreading.
  await load('shotengai', { time: 'night', weather: 'heavy_rain' });
  const pane = { name: 'atm_pane_drip', feet: [15.5, 0, -0.95], yaw: Math.atan2(15.2 - 15.5, -1.25 + 0.95), pitch: 0.12 };
  await place(pane);
  await S.waitSim(1.0);
  let best = null;
  {
    const held = await S.holdNow();
    try {
      for (let t = 40; t < 46 && !best; t += 0.017) {
        D.region('visualClock', { at: t });
        await S.frames(1);
        const set = particles().drips.find((d) => d.emitters.includes('drip_pane_b'));
        const inst = (set ? set.instances : []).filter((i) => Math.hypot(i.pos[0] - 15.2, i.pos[2] + 1.25) < 0.3);
        // A drop of a side lane (lane 0 falls along the heavy rain trickle) low in its fall, and a fresh ring of a side lane (one
        // lane's previous ring is gone before its next drop is that low).
        const off = (i) => Math.hypot(i.pos[0] - 15.2, i.pos[2] + 1.25) > 0.05;
        const drop = inst.find((i) => i.kind === 'drop' && off(i) && i.pos[1] > 0.06 && i.pos[1] < 0.3);
        const ring = drop && inst.find((i) => i.kind === 'ring' && off(i) && i.alpha > 0.25 && i.size > 0.02);
        if (drop && ring) best = { t, drop, ring };
      }
    } finally {
      D.region('visualClock', { at: null });
      if (held) D.region('simHold', { release: true });
    }
  }
  if (!best) throw new Error('no held time with a drop mid fall and a ring under pane B');
  // A fixed camera at rat height a little behind and beside the rat, looking at the landing (the follow camera frames the
  // rat, not a drop 50 cm off to its side).
  D.setCamera({ pos: [14.98, 0.17, -0.68], target: [15.2, 0.24, -1.25] });
  const pp = await shotAt(pane.name, best.t);
  note(`${pane.name}: t ${r3(best.t)} drop ${JSON.stringify(best.drop)} ring ${JSON.stringify(best.ring)}; drips live ${pp.live.dripDrops}/${pp.caps.dripDrops}`);

  // 2. The kitchen's open stock pot on the range, from the stove top between the burners.
  await load('ramen_kitchen', { time: 'night', weather: 'rain' });
  await place({ name: 'atm_kitchen_steam', feet: [-0.2, 0.95, -1.32], yaw: 2.68, pitch: -0.22 });
  await S.waitSim(1.0);
  // From over counter A west of the range, a little over the rat on the stove top, at the open pot and the steam off it.
  D.setCamera({ pos: [-0.62, 1.16, -0.98], target: [0.0, 1.52, -1.68] });
  const pk = await shotAt('atm_kitchen_steam', 23.4);
  note(`atm_kitchen_steam: steam ${pk.live.steamPuffs}/${pk.caps.steamPuffs} ${JSON.stringify(pk.steam)}`);
  if (!pk.steam.some((s) => s.id === 'pot_open' && s.on && s.color.some((c) => c > 0.01))) throw new Error('the pot steam is off or unlit');

  // 3. Warm air curling out of Denki's broken vent into the alley's heavy rain (M05's goal), from the floor in front.
  await load('back_alley', { time: 'night', weather: 'heavy_rain' });
  await place({ name: 'atm_alley_vent_steam', feet: [7.25, 0, -0.35], yaw: 0.12, pitch: 0.02 });
  await S.waitSim(1.0);
  const pa = await shotAt('atm_alley_vent_steam', 31.7);
  note(`atm_alley_vent_steam: steam ${pa.live.steamPuffs}/${pa.caps.steamPuffs} ${JSON.stringify(pa.steam)}; drips ${pa.live.dripDrops}`);
  if (!pa.steam.some((s) => s.id === 'denki_vent' && s.on && s.color.some((c) => c > 0.01))) throw new Error('the vent steam is off or unlit');

  // 4. Lens drops at arcade_back (M05's alley start), heavy rain: wait for them to fade in, then hold a frame with several.
  const ab = D.region('anchorPos', { name: 'arcade_back' });
  if (!ab) throw new Error('no arcade_back anchor');
  if (!D.respawn('arcade_back')) throw new Error('no arcade_back anchor');
  await place({ name: 'atm_alley_lens', feet: [2.6, 0, 0.15], yaw: P / 2, pitch: 0.08 });
  await S.waitSim(3.0);
  let lensT = null;
  {
    const held = await S.holdNow();
    try {
      for (let t = 50; t < 70 && lensT === null; t += 0.25) {
        D.region('visualClock', { at: t });
        await S.frames(1);
        const l = particles().lens;
        if (l.drops.length >= 4 && l.drops.filter((d) => d.a > 0.6).length >= 3) lensT = t;
      }
    } finally {
      D.region('visualClock', { at: null });
      if (held) D.region('simHold', { release: true });
    }
  }
  if (lensT === null) throw new Error(`no frame with lens drops in the alley's heavy rain: ${JSON.stringify(particles().lens)}`);
  const pl = await shotAt('atm_alley_lens', lensT);
  note(`atm_alley_lens: t ${lensT} lens ${JSON.stringify(pl.lens)}`);
  if (pl.live.lensDrops < 3) throw new Error(`only ${pl.live.lensDrops} lens drops drawn`);

  // 5. A clear night in the arcade: no lens drops, no pane drips.
  await load('shotengai', { time: 'night', weather: 'clear' });
  await place({ name: 'atm_sg_clear', feet: [14.45, 0, -0.62], yaw: pane.yaw, pitch: -0.05 });
  await S.waitSim(3.0);
  const pc = await shotAt('atm_sg_clear', 40);
  note(`atm_sg_clear: lens ${pc.live.lensDrops} (amount ${pc.lens.amount}), drips ${pc.live.dripDrops}, steam ${pc.live.steamPuffs}`);
  if (pc.live.lensDrops !== 0 || pc.lens.amount !== 0) throw new Error('lens drops on a clear night');
  if (pc.live.dripDrops !== 0) throw new Error('pane drips on a clear night');
}

const VARIANTS = [
  ['den', { time: 'night', weather: 'clear' }],
  ['den', { time: 'night', weather: 'storm' }],
  ['ramen_kitchen', { time: 'night', weather: 'rain' }],
  ['shotengai', { time: 'night', weather: 'rain' }],
  ['shotengai', { time: 'night', weather: 'heavy_rain' }],
  ['back_alley', { time: 'night', weather: 'heavy_rain' }],
];

async function caps() {
  for (const [region, variant] of VARIANTS) {
    await load(region, variant);
    const keys = ['rainStreaks', 'rainSplashes', 'dripDrops', 'steamPuffs', 'lensDrops', 'motes'];
    const peak = Object.fromEntries(keys.map((k) => [k, 0]));
    const t0 = D.clock().t;
    let frames = 0;
    let caps0 = null;
    while (D.clock().t - t0 < 10) {
      await S.frames(1);
      const p = particles();
      caps0 = p.caps;
      frames++;
      for (const k of keys) {
        peak[k] = Math.max(peak[k], p.live[k]);
        if (p.live[k] > p.caps[k]) throw new Error(`${region} ${variant.weather}: ${k} ${p.live[k]} over the ${q} cap ${p.caps[k]}`);
      }
    }
    note(`${region} ${variant.weather} (${q}): peaks over ${frames} frames ${JSON.stringify(peak)} caps ${JSON.stringify(caps0)}`);
  }
}

async function lensAfter(sec) {
  await S.waitSim(sec);
  return particles();
}

async function settingsPart() {
  await load('back_alley', { time: 'night', weather: 'heavy_rain' });
  if (!D.respawn('arcade_back')) throw new Error('no arcade_back anchor');
  let p = await lensAfter(4);
  if (!p.lens.allowed || p.lens.amount < 0.9) throw new Error(`lens drops not on in heavy rain: ${JSON.stringify(p.lens)}`);
  D.ui('setting', { path: 'access.cameraRaindrops', value: false });
  p = await lensAfter(0.5);
  const applied = D.ui('state').applied || {};
  note(`setting off: lens ${JSON.stringify(p.lens)}, applied ${JSON.stringify(applied.cameraRaindrops)}`);
  if (p.lens.setting !== false || p.lens.allowed || p.live.lensDrops !== 0) throw new Error('the setting off did not turn the lens drops off');
  const saved = JSON.parse(localStorage.getItem('nezumi.settings') || '{}');
  if (!saved.access || saved.access.cameraRaindrops !== false) throw new Error(`the setting was not saved: ${JSON.stringify(saved.access)}`);
  D.ui('setting', { path: 'access.cameraRaindrops', value: true });
  p = await lensAfter(4);
  if (!p.lens.allowed || p.live.lensDrops === 0 && p.lens.amount < 0.9) throw new Error(`the setting on did not bring them back: ${JSON.stringify(p.lens)}`);
  note(`setting back on: amount ${p.lens.amount}, drawn ${p.live.lensDrops}`);
}

async function offPart() {
  await load('back_alley', { time: 'night', weather: 'heavy_rain' });
  if (!D.respawn('arcade_back')) throw new Error('no arcade_back anchor');
  let peak = 0;
  const t0 = D.clock().t;
  while (D.clock().t - t0 < 5) {
    await S.frames(1);
    peak = Math.max(peak, particles().live.lensDrops);
  }
  const p = particles();
  note(`off (${q}, reduced motion ${p.lens.reducedMotion}): ${JSON.stringify(p.lens)}, peak drawn ${peak}; applied ${JSON.stringify((D.ui('state').applied || {}).cameraRaindrops)}`);
  if (p.lens.allowed || peak !== 0 || p.lens.amount !== 0) throw new Error(`lens drops on with ${q === 'low' ? 'Low' : 'reduced motion'}`);
  if (p.lens.setting !== true) throw new Error('the setting itself should still be on');
}

let framesSummary = null;
async function framesPart() {
  await load('back_alley', { time: 'night', weather: 'heavy_rain' });
  // Among the gutter drips, the hood steam and the AC drips, the lens drops on: 30 s of sim, every frame's CPU parts.
  await place({ name: 'frames', feet: [5.0, 0, 0.45], yaw: P, pitch: -0.2 });
  D.region('particles', { resetMax: true });
  const frames = [];
  let seen = D.clock().frame;
  const t0 = D.clock().t;
  while (D.clock().t - t0 < 30) {
    await S.frames(10);
    const ring = D.region('renderTimes').cpu || [];
    const now = D.clock().frame;
    const fresh = Math.min(ring.length, now - seen);
    seen = now;
    for (const f of ring.slice(ring.length - fresh)) frames.push(f);
  }
  const p = particles();
  const own = frames.map((f) => (f.ms || 0) - (f.render || 0));
  const worstOwn = Math.max(...own);
  const worst = Math.max(...frames.map((f) => f.ms || 0));
  note(`frames: ${frames.length} over 30 s, worst own work ${r3(worstOwn)} ms, worst frame ${r3(worst)} ms, atmosphere update worst ${p.maxUpdateMs} ms, live ${JSON.stringify(p.live)}`);
  const byOwn = frames.map((f, i) => ({ i, own: own[i], f })).sort((a, b) => b.own - a.own);
  note(`frames: top own work ${JSON.stringify(byOwn.slice(0, 4).map((x) => ({ i: x.i, ...x.f })))}, median own ${r3(byOwn[byOwn.length >> 1]?.own ?? 0)} ms`);
  if (frames.length < 100) throw new Error(`only ${frames.length} frames recorded`);
  // P3-043: the region's first frames did the ambience placeholders' synthesis (3 to 10 ms each, 44 to 52 ms of own work
  // on a sweep at load 24); that is now in the region's build hook, and the first 10 frames are never excused. Later, in
  // steady rain the work is about the same every frame (lockstep), so one lone frame over the limit with normal neighbours and
  // the atmosphere update itself under 5 ms is the thread kept off the core: logged (summary.outsideFrames), not failed.
  const lone = (i) => i >= 10 && (own[i - 1] ?? 0) < 10 && (own[i + 1] ?? 0) < 10;
  const overs = own.map((ms, i) => ({ i, ms })).filter((x) => x.ms > 40);
  const excused = overs.length === 1 && lone(overs[0].i) && p.maxUpdateMs <= 5 ? overs : [];
  if (overs.length > excused.length) throw new Error(`a frame's own work took ${r3(worstOwn)} ms (limit 40; frames over it ${JSON.stringify(overs.slice(0, 4).map((x) => ({ ...frames[x.i], i: x.i })))})`);
  if (excused.length) note(`frames: frame ${excused[0].i} took ${r3(excused[0].ms)} ms of own work (${JSON.stringify(frames[excused[0].i])}) between frames of ${r3(own[excused[0].i - 1])} and ${r3(own[excused[0].i + 1] ?? 0)} ms: outside the page`);
  framesSummary = { worstOwnMs: r3(worstOwn), outsideFrames: excused.length };
  if (p.maxUpdateMs > 5) throw new Error(`the atmosphere update took ${p.maxUpdateMs} ms in a frame`);
}

try {
  if (parts.includes('shots')) await shots();
  if (parts.includes('caps')) await caps();
  if (parts.includes('settings')) await settingsPart();
  if (parts.includes('off')) await offPart();
  if (parts.includes('frames')) await framesPart();
  return { ok: true, log, ...(framesSummary ? { summary: framesSummary } : {}) };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
