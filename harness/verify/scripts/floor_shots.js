// Floor surface stills (P2-072, VERIFY.md rubric 16). Page-side: the body of an async function. For the loaded region it takes
// a rat height shot (the follow camera with the rat in frame, `cameraPlace`) and a 1.5 m standing height shot looking down at the
// same patch of floor. Shots: floor_<region>_<time>_rat, floor_<region>_<time>_high. Config: window.__floorShots = { prefix }.
// Timing (P2-122): waits are sim time, render frames or game conditions (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
await S.until('a region', () => D.state().region, 10).catch(() => null);
const region = D.state().region;
const den = region === 'den' ? D.region('denInfo') || {} : {};
const time = (D.state().time || den.time || 'night');
const cfg = Object.assign({ prefix: `floor_${region}_${time}` }, window.__floorShots || {});
// A patch of open floor per region (feet, rat yaw) and a high camera pose over it.
const SPOTS = {
  den: { feet: [-1.6, 0, 0.3], yaw: Math.PI / 2, high: [-2.3, 1.5, 0.3], look: [-1.3, 0, 0.3] },
  test_street: { feet: [0.5, 0, 0.4], yaw: Math.PI, high: [0.5, 1.6, 1.6], look: [0.5, 0, -1.6] },
  ramen_kitchen: { feet: [-1.4, 0, 1.0], yaw: Math.PI, high: [-1.4, 1.6, 1.9], look: [-1.4, 0, 0.5] },
};
const spot = SPOTS[region];
if (!spot) return { ok: false, reason: `no floor spot for ${region}` };
await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
D.region('cameraPlace', { feet: spot.feet, yaw: spot.yaw, pitch: 0.16 });
await S.waitSim(0.7);
await S.shot(`${cfg.prefix}_rat`);
D.setCamera({ pos: spot.high, target: spot.look });
await S.waitSim(0.7);
await S.shot(`${cfg.prefix}_high`);
return { ok: true, log: [`${region} ${time}`] };
