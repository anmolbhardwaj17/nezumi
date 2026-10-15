// Openings at rat height (P2-048, VERIFY.md rubric 9): every hole, gap, slot, grate and doorway in the den, test_street,
// ramen_kitchen and the stealth lab, shot twice: the real follow camera behind the rat (`cameraPlace`) and a close up of the
// opening itself (`setCamera`). Page-side script (async function body).
// Config: window.__openings = { prefix: 'open', regions: ['den', ...], only: [view names], time: 'night' }.
// Timing (P2-122): waits are sim time, render frames or game conditions (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
// shoot.mjs runs a script before any --eval, so ad hoc runs pass config in the URL hash: #prefix=x&regions=den,test_street&time=day&only=a,b
const hash = new URLSearchParams(location.hash.slice(1));
const fromHash = {};
if (hash.get('prefix')) fromHash.prefix = hash.get('prefix');
if (hash.get('regions')) fromHash.regions = hash.get('regions').split(',');
if (hash.get('only')) fromHash.only = hash.get('only').split(',');
if (hash.get('time')) fromHash.time = hash.get('time');
const cfg = Object.assign({ prefix: 'open', regions: ['den', 'ramen_kitchen', 'test_street', 'stealth_lab'], only: null, time: 'night' }, window.__openings || {}, fromHash);
const P = Math.PI;
const H = P / 2;
// view: rat feet, yaw (0 faces +z, the camera sits behind), pitch; close: camera pos and target for the close up, and
// optional close feet where the rat waits for the close up when its view spot is in the lens (same yaw).
const REGIONS = {
  den: [
    { name: 'culvert', feet: [1.55, -0.1, 1.45], yaw: 0, pitch: 0.22, close: { pos: [1.65, 0.04, 1.55], target: [1.52, 0.08, 2.05] } },
    { name: 'kitchen_pipe', feet: [0.02, 0, -1.45], yaw: P, pitch: 0.2, close: { pos: [0.1, 0.12, -1.6], target: [0, 0.08, -2.0] } },
    { name: 'hatch', feet: [4.35, 0, -0.3], yaw: H, pitch: 0.2, close: { pos: [4.42, 0.16, -0.18], target: [4.8, 0.13, -0.32] } },
    // The slot close ups sit 10 cm from the rat's head: the rat steps back 20 cm behind the lens for them (closeFeet).
    { name: 'chest_slot', feet: [-0.5, 0, 1.285], yaw: -H, pitch: 0.16, close: { pos: [-0.5, 0.07, 1.18], target: [-0.7, 0.045, 1.29], feet: [-0.3, 0, 1.15] } },
    { name: 'chest_slot_west', feet: [-1.2, 0, 1.285], yaw: H, pitch: 0.16, close: { pos: [-1.2, 0.07, 1.39], target: [-1.0, 0.045, 1.28], feet: [-1.4, 0, 1.42] } },
    { name: 'mouse_hole', feet: [-2.66, 0, 0.02], yaw: -H + 0.1, pitch: 0.18, close: { pos: [-2.72, 0.07, 0.38], target: [-3.0, 0.06, 0.3] } },
    { name: 'pier_arch', feet: [-0.3, 0, 1.0], yaw: -H - 0.3, pitch: 0.5, close: { pos: [0.45, 0.28, 0.55], target: [-0.85, 0.85, 1.4] } },
  ],
  ramen_kitchen: [
    { name: 'fridge_slot', feet: [1.5, 0, -1.05], yaw: H, pitch: 0.16, close: { pos: [1.62, 0.07, -0.98], target: [1.85, 0.045, -1.05] } },
    { name: 'fridge_pocket', feet: [2.15, 0, -1.05], yaw: H, pitch: 0.16, close: { pos: [1.72, 0.05, -1.12], target: [2.3, 0.05, -1.0] } },
    { name: 'back_door_gap', feet: [0.1, 0, 1.5], yaw: 0, pitch: 0.18, close: { pos: [0.22, 0.032, 1.9], target: [0.05, 0.004, 2.2] } },
    { name: 'noren_doorway', feet: [-2.0, 0, 0.55], yaw: -H, pitch: 0.25, close: { pos: [-1.7, 0.35, 0.4], target: [-2.6, 0.5, 0.55] } },
    { name: 'mouse_hole', feet: [2.22, 0, 0.62], yaw: H + 0.5, pitch: 0.18, close: { pos: [2.22, 0.07, 0.78], target: [2.5, 0.06, 0.86] } },
    { name: 'drain', feet: [-1.2, 0, 1.25], yaw: P, pitch: 0.3, close: { pos: [-1.15, 0.26, 1.12], target: [-1.2, 0, 0.85] } },
  ],
  test_street: [
    { name: 'gutter_grate', feet: [-1.35, 0, -1.65], yaw: P, pitch: 0.25, close: { pos: [-1.3, 0.22, -1.8], target: [-1.35, 0, -2.12] } },
    { name: 'dispenser', feet: [0.9, 0.14, -2.4], yaw: P, pitch: 0.25, close: { pos: [0.95, 0.6, -2.35], target: [0.9, 0.5, -2.65] } },
  ],
  stealth_lab: [
    { name: 'pocket_slot', feet: [2.2, 0, -1.6], yaw: P, pitch: 0.16, close: { pos: [2.3, 0.08, -1.75], target: [2.2, 0.045, -2.0] } },
  ],
};
const log = [];
const problems = [];
// P2B-105: the region visuals (the kitchen's failing tube, the den's candles) run on a held clock, so no shot lands in a
// flicker dip by chance (a close up read a third darker in one run of five). 1 s is a steady part of the tube's cycle.
const VISUAL_T = 1;
try {
  for (const region of cfg.regions) {
    const views = (REGIONS[region] || []).filter((v) => !cfg.only || cfg.only.includes(v.name));
    if (!views.length) continue;
    await D.loadRegion(region, { time: cfg.time, weather: region === 'test_street' ? 'rain' : 'clear' });
    D.region('visualClock', { at: VISUAL_T });
    await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
    for (const v of views) {
      D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
      // About 1.2 s for the rat's pose, the follow camera, the probe fill and any fade to settle after the teleport (P2-086).
      await S.waitSim(1.2);
      const ci = D.region('cameraInfo') || {};
      log.push(`${region}/${v.name}: arm ${ci.arm != null ? Number(ci.arm).toFixed(2) : '?'} clear ${ci.clear}`);
      if (ci.clear === false) problems.push(`${region}/${v.name}: camera not clear`);
      await S.shot(`${cfg.prefix}_${region}_${v.name}`);
      if (!v.close) continue;
      // P2B-105: the close up comes right after its own follow view, so the rat (and the follow fill and probe sample that
      // go with it) stands at this opening, never at the region's last view. The fill moves to the new camera in a frame.
      if (v.close.feet) {
        D.region('cameraPlace', { feet: v.close.feet, yaw: v.yaw, pitch: v.pitch });
        await S.waitSim(1.2);
      }
      D.setCamera({ pos: v.close.pos, target: v.close.target });
      await S.waitSim(0.5);
      await S.shot(`${cfg.prefix}_${region}_${v.name}_close`);
    }
  }
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.region('visualClock', { at: null });
}
