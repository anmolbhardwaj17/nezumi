// camera_walls (P2-059): the platformer follow camera (lookahead, pull back, auto follow, deadzone) stays clear of geometry
// next to walls while the rat runs and jumps. Six poses, four on move_course (west wall, south west corner, along the jump
// wall, inside the chimney) and two in the den (toward the south wall by the stove, toward the east wall by the hatch).
// Moves through debug.input only; the rat is put on each pose with cameraPlace (setup). region('simHold') steps the sim
// every 2 steps and `cameraInfo.clear` must hold on every check (the camera sphere free, the line to the rat free or
// dithered). One shot per pose at the top of the jump: camwall_<n>.png.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const problems = [];
const hold = () => D.region('simHold');
const waitFor = async (what, fn, ms = 20000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    if (fn()) return;
    await sleep(4);
  }
  throw new Error(`timeout waiting for ${what}`);
};
const holdAt = async (t) => {
  const h = hold();
  if (h.paused && t <= h.t + 1e-6) return;
  D.region('simHold', { at: t });
  D.region('simHold', { release: true });
  await waitFor(`sim ${t.toFixed(3)}`, () => {
    const x = hold();
    return x.paused && x.t >= t - 1e-6;
  });
};
const release = () => D.region('simHold', { cancel: true, release: true });
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const b of ['jump', 'sprint']) D.input(b, false);
};
const grounded = async () => {
  for (let i = 0; i < 160 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
};
const P = Math.PI;
const POSES = [
  { region: 'move_course', name: 'west_wall', feet: [-8.25, 0, 4.0], yaw: -0.5, move: [0, 1] },
  { region: 'move_course', name: 'corner', feet: [-7.6, 0, -6.2], yaw: -2.4, move: [0, 1] },
  { region: 'move_course', name: 'jump_wall', feet: [-6.4, 0, 0.85], yaw: P / 2, move: [0.3, 1] },
  { region: 'move_course', name: 'chimney', feet: [-1.275, 0, 4.15], yaw: 0, move: [0, 1] },
  { region: 'den', name: 'den_stove', feet: [-0.25, 0, -0.75], yaw: P, move: [0, 1] },
  { region: 'den', name: 'den_hatch', feet: [1.6, 0, -0.3], yaw: P / 2, move: [0.4, 1] },
];
try {
  let region = null;
  let n = 0;
  for (const pose of POSES) {
    n++;
    if (region !== pose.region) {
      release();
      await D.loadRegion(pose.region, { time: 'night', weather: pose.region === 'den' ? 'rain' : 'clear' });
      await grounded();
      region = pose.region;
      D.hud(false);
    }
    release();
    clearInput();
    D.timeScale(1);
    D.region('cameraPlace', { feet: pose.feet, yaw: pose.yaw, pitch: 0.16 });
    await sleep(200);
    const t0 = hold().t;
    let checks = 0;
    let bad = 0;
    let shot = false;
    const step = 2 / 60;
    for (let t = step; t <= 1.8 + 1e-6; t += step) {
      await holdAt(t0 + t);
      if (Math.abs(t - step) < 1e-6) {
        D.input('sprint', true);
        D.input('move', pose.move);
      }
      if (Math.abs(t - 0.5) < step / 2) D.input('jump', true);
      if (Math.abs(t - 0.8) < step / 2) D.input('jump', false);
      if (Math.abs(t - 1.3) < step / 2) clearInput();
      const c = D.region('cameraInfo');
      checks++;
      if (!c || c.clear !== true) {
        bad++;
        if (bad <= 3) problems.push(`${pose.name} at ${t.toFixed(2)} s: camera not clear (inside ${c && c.inside}, line ${c && c.lineBlocked}, through ${c && c.through})`);
      }
      if (!shot && t >= 0.8 - 1e-6) {
        shot = true;
        await sleep(60);
        await window.__shot(`camwall_${n}`);
      }
    }
    const p = D.state().player;
    log.push(`${pose.name}: ${checks} checks, ${bad} not clear, rat ended at ${p.pos.map((v) => v.toFixed(2)).join(',')}`);
    clearInput();
    release();
  }
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  release();
  clearInput();
  D.timeScale(1);
}
