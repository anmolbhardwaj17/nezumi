// Floor surface stills (P2-072, VERIFY.md rubric 16). Page-side: the body of an async function. For the loaded region it takes
// a rat height shot (the follow camera with the rat in frame, `cameraPlace`) and a 1.5 m standing height shot looking down at the
// same patch of floor. Shots: floor_<region>_<time>_rat, floor_<region>_<time>_high. Config: window.__floorShots = { prefix }.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 200 && !D.state().region; i++) await sleep(50);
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
for (let i = 0; i < 80 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
D.region('cameraPlace', { feet: spot.feet, yaw: spot.yaw, pitch: 0.16 });
await sleep(700);
await window.__shot(`${cfg.prefix}_rat`);
D.setCamera({ pos: spot.high, target: spot.look });
await sleep(700);
await window.__shot(`${cfg.prefix}_high`);
return { ok: true, log: [`${region} ${time}`] };
