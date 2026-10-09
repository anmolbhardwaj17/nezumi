// Teleport pose (P2-087). Page side: the body of an async function.
// The rat walks in the open, then is put into a low space (cameraPlace, the shot scripts' teleport) and shot 0.1 s, 0.3 s
// and 1.0 s of sim time later (simHold pauses the loop on the exact step; the follow camera steps on the sim clock too).
// A checkpoint restart (M02) is shot the same way right after the region arrives. Every frame is measured on the drawn
// mesh (`region('ratPose')`): the fur top must stay under the ceiling, nothing under the floor, the tail tip near the body
// (not dragged from the old spot), the mode right (a squeeze gap is a crawl at once) and the pose the same as at 1.0 s.
// Shots: <prefix>_<spot>_<ms>.png. Config: window.__teleport = { prefix: 'tp', spots: [names] | null, mission: true }.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cfg = Object.assign({ prefix: 'tp', spots: null, mission: true }, window.__teleport || {});
const log = [];
const problems = [];
const H = Math.PI / 2;
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);

const hold = () => D.region('simHold');
const waitFor = async (what, fn, ms = 20000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (fn()) return;
    await sleep(8);
  }
  throw new Error(`timeout waiting for ${what}`);
};
const holdAt = async (t) => {
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  await waitFor(`sim ${t.toFixed(3)}`, () => {
    const x = hold();
    return x.paused && x.t >= t - 1e-6;
  });
};
const release = () => D.region('simHold', { cancel: true, release: true });
const grounded = async () => {
  for (let i = 0; i < 100 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
};

// `from`: an open spot the rat walks from (feet, yaw); `feet`, `yaw`, `pitch`: the low space; `mode`: the mode it must be in.
const SPOTS = {
  // The 13 cm pocket under the kitchen fridge (M02 cheese), the spot of the P2-048 openings shot.
  fridge_pocket: { region: 'ramen_kitchen', time: 'night', from: { feet: [1.2, 0, 0.6], yaw: Math.PI }, feet: [2.15, 0, -1.05], yaw: H, pitch: 0.16, mode: 'ground' },
  // Inside the 9 cm matchbox drawer slot of the den (a squeeze gap: the crawl at once).
  den_drawers: { region: 'den', time: 'night', from: { feet: [-1.6, 0, 0.2], yaw: 0 }, feet: [-0.85, 0, 1.285], yaw: H, pitch: 0.16, mode: 'squeeze' },
  // Inside the move_course drain pipe (18 cm headroom over the silt).
  pipe: { region: 'move_course', time: 'night', from: { feet: [-3.2, 0, 2.6], yaw: H }, feet: [-6.0, 0, 2.6], yaw: H, pitch: 0.16, mode: 'ground' },
  // Under the move_course floor board (a 12 cm crawl gap).
  floor_gap: { region: 'move_course', time: 'night', from: { feet: [-3.2, 0, 3.4], yaw: H }, feet: [-6.2, 0, 3.4], yaw: H, pitch: 0.16, mode: 'ground' },
};
const TIMES = [0.1, 0.3, 1.0];

const measure = () => {
  const p = D.region('ratPose');
  const c = D.region('cameraInfo') || {};
  return { ...p, arm: c.length !== undefined ? r3(c.length) : null, clear: c.clear };
};

/** Checks one frame against the settled frame (1.0 s) and the space. */
const judge = (name, ms, m, last, spot) => {
  const tag = `${name} ${ms} ms`;
  if (spot.mode && m.mode !== spot.mode) problems.push(`${tag}: mode ${m.mode}, want ${spot.mode}`);
  if (m.ceiling !== null && m.top > m.ceiling - 0.002) problems.push(`${tag}: fur top ${r3(m.top)} m through the ceiling at ${r3(m.ceiling)} m`);
  if (m.bottom < -0.004) problems.push(`${tag}: fur ${r3(-m.bottom)} m under the floor`);
  if (m.tailReach > 0.32) problems.push(`${tag}: tail tip ${r3(m.tailReach)} m from the feet (dragged)`);
  if (m.furReach > 0.34) problems.push(`${tag}: fur ${r3(m.furReach)} m from the feet`);
  if (m.clear === false) problems.push(`${tag}: camera not clear`);
  if (last) {
    if (Math.abs(m.top - last.top) > 0.012) problems.push(`${tag}: fur top ${r3(m.top)} vs ${r3(last.top)} settled`);
    if (Math.abs(m.bodyTop - last.bodyTop) > 0.01) problems.push(`${tag}: back ${r3(m.bodyTop)} vs ${r3(last.bodyTop)} settled`);
    if (Math.abs(m.eyeY - last.eyeY) > 0.012) problems.push(`${tag}: eyes ${r3(m.eyeY)} vs ${r3(last.eyeY)} settled`);
  }
};

const shootSeries = async (name, t0, spot) => {
  const frames = [];
  for (const dt of TIMES) {
    await holdAt(t0 + dt);
    // A few rendered frames of the held step. The follow camera steps on the sim clock (P2-059), so the shot shows the
    // camera exactly as it is this long after the teleport.
    await sleep(350);
    const m = measure();
    const ms = Math.round(dt * 1000);
    frames.push({ ms, m });
    await window.__shot(`${cfg.prefix}_${name}_${ms}`);
    log.push(`${name} ${ms} ms: mode ${m.mode} ${m.ratState} ik ${m.ik} top ${r3(m.top)} back ${r3(m.bodyTop)} bottom ${r3(m.bottom)} eyes ${r3(m.eyeY)} ceiling ${m.ceiling === null ? '-' : r3(m.ceiling)} tail ${r3(m.tailReach)} arm ${m.arm}`);
  }
  const last = frames[frames.length - 1].m;
  for (const f of frames) judge(name, f.ms, f.m, f === frames[frames.length - 1] ? null : last, spot);
};

try {
  let region = null;
  for (const [name, spot] of Object.entries(SPOTS)) {
    if (cfg.spots && !cfg.spots.includes(name)) continue;
    if (region !== spot.region) {
      release();
      await D.loadRegion(spot.region, { time: spot.time, weather: 'clear' });
      await grounded();
      region = spot.region;
    }
    release();
    // Walk in the open for a moment (a moving gait, planted feet, a trailing tail), then teleport mid stride.
    D.region('cameraPlace', { feet: spot.from.feet, yaw: spot.from.yaw, pitch: 0.2 });
    await sleep(400);
    D.input('move', [0, 1]);
    const tw = hold().t;
    await holdAt(tw + 0.6);
    D.input('move', [0, 0]);
    D.region('cameraPlace', { feet: spot.feet, yaw: spot.yaw, pitch: spot.pitch });
    await shootSeries(name, hold().t, spot);
    release();
  }
  if (cfg.mission) {
    // M02 checkpoint restart: start at the second checkpoint, finish the hide beat (checkpoint cp_hid is saved), walk, then
    // restart from it (the kitchen is loaded again and the rat arrives on the floor drain).
    release();
    await D.startMission('M02', { checkpoint: 2 });
    await grounded();
    D.mission('complete', { id: 'm02_lid' });
    D.mission('complete', { id: 'm02_hide' });
    await sleep(200);
    if (D.mission('state').checkpoint !== 'cp_hid') throw new Error(`no checkpoint saved: ${D.mission('state').checkpoint}`);
    D.input('move', [0, 1]);
    await sleep(700);
    D.input('move', [0, 0]);
    // Arm the hold before the restart: the first steps after the arrival are the ones that matter.
    const before = hold().t;
    await D.mission('restart');
    const t0 = Math.max(before, hold().t);
    if (D.state().region !== 'ramen_kitchen') problems.push(`m02 restart arrived in ${D.state().region}`);
    await shootSeries('m02_restart', t0, { mode: 'ground' });
    release();
    D.mission('abandon');
  }
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  release();
  D.input('move', [0, 0]);
}
