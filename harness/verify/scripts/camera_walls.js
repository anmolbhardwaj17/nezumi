// camera_walls (P2-059): the platformer follow camera (lookahead, pull back, auto follow, deadzone) stays clear of geometry
// next to walls while the rat runs and jumps. Six poses, four on move_course (west wall, south west corner, along the jump
// wall, inside the chimney) and two in the den (toward the south wall by the stove, toward the east wall by the hatch).
// Moves through debug.input only; the rat is put on each pose with cameraPlace (setup). region('simHold') steps the sim
// every 2 steps and `cameraInfo.clear` must hold on every check (the camera sphere free, the line to the rat free or
// dithered). One shot per pose at the top of the jump: camwall_<n>.png (camwallw_<n> on Weighty).
// Timing (P2-122): exact sim holds and sim time (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const hold = S.hold;
const holdAt = S.holdAt;
const release = S.release;
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const b of ['jump', 'sprint']) D.input(b, false);
};
const grounded = () => S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
const P = Math.PI;
// P2-105: `window.__camWalls = {prefix, preset}` runs the same poses on a movement preset (camera_walls_w: Weighty, shots camwallw_<n>).
const OPT = window.__camWalls || {};
const PREFIX = OPT.prefix || 'camwall';
const POSES = [
  { region: 'move_course', name: 'west_wall', feet: [-8.25, 0, 4.0], yaw: -0.5, move: [0, 1] },
  { region: 'move_course', name: 'corner', feet: [-7.6, 0, -6.2], yaw: -2.4, move: [0, 1] },
  { region: 'move_course', name: 'jump_wall', feet: [-6.4, 0, 0.85], yaw: P / 2, move: [0.3, 1] },
  { region: 'move_course', name: 'chimney', feet: [-1.275, 0, 4.15], yaw: 0, move: [0, 1] },
  { region: 'den', name: 'den_stove', feet: [-0.25, 0, -0.75], yaw: P, move: [0, 1] },
  { region: 'den', name: 'den_hatch', feet: [3.4, 0, -0.3], yaw: P / 2, move: [0.4, 1] },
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
      if (OPT.preset) D.region('movePreset', { name: OPT.preset });
    }
    release();
    clearInput();
    D.timeScale(1);
    D.region('cameraPlace', { feet: pose.feet, yaw: pose.yaw, pitch: 0.16 });
    await S.waitSim(0.2);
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
        await S.frames(2); // the held step drawn
        await window.__shot(`${PREFIX}_${n}`);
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
