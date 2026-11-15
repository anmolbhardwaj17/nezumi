// P7-282 the gadoshita arch floors and the east end wall, close: the real follow camera at rat height (cameraPlace), plus two
// higher looks. Shots gd_dress_<weather>_<pose>. Page-side script (an async function body) for shoot.mjs --script.
//   ?gdw=clear|rain   the weather (default clear; the lane is night only)
//   &gdviews=a,b      only these poses (an id or its prefix)
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const q = new URLSearchParams(location.search);
const weather = q.get('gdw') || 'clear';
const only = (q.get('gdviews') || '').split(',').filter(Boolean);
const want = (name) => !only.length || only.some((o) => name === o || name.startsWith(o));
const P = Math.PI;
const grounded = () => D.state().player && D.state().player.grounded;

const POSES = [
  { id: 'east_wide', feet: [19.6, 0, 2.6], yaw: P / 2 + 0.12, pitch: 0.1 },
  { id: 'east_bike', feet: [22.35, 0, 3.7], yaw: 0.63, pitch: 0.16 },
  { id: 'east_bed', feet: [21.4, 0, 2.15], yaw: 2.85, pitch: 0.2 },
  { id: 'east_crates', feet: [22.0, 0, 2.1], yaw: 2.16, pitch: 0.12 },
  { id: 'east_bags', feet: [20.2, 0, 3.6], yaw: 0.55, pitch: 0.18 },
  { id: 'west_nw', feet: [1.8, 0, 3.6], yaw: -0.44, pitch: 0.16 },
  { id: 'west_sw', feet: [1.4, 0, 2.6], yaw: 2.75, pitch: 0.2 },
  { id: 'east_over', feet: [20.0, 0, 3.0], yaw: P / 2, pitch: 0.1, camera: { pos: [17.6, 2.3, 3.0], target: [23.4, 0.5, 3.0] } },
  { id: 'west_over', feet: [3.0, 0, 3.0], yaw: -P / 2, pitch: 0.1, camera: { pos: [5.2, 2.2, 3.0], target: [0.6, 0.4, 3.2] } },
];

try {
  await D.loadRegion('gadoshita', { time: 'night', weather });
  await S.until('region gadoshita', () => D.state().region === 'gadoshita' && grounded(), 25);
  D.region('aiCones', { on: false });
  await S.waitSim(1.0);
  let n = 0;
  for (const p of POSES.filter((x) => want(x.id))) {
    if (!D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch })) { note(`${p.id}: cameraPlace failed`); continue; }
    await S.waitSim(0.8);
    if (p.camera) {
      D.setCamera(p.camera);
      await S.waitSim(0.3);
    }
    D.hud(false);
    await S.frames(3);
    await window.__shot(`gd_dress_${weather}_${p.id}`);
    n++;
  }
  note(`${n} shots`);
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
