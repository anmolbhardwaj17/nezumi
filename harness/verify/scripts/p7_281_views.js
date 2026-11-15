// P7-281 den dressing close ups: each floor piece at the game camera (cameraPlace, the rat beside it) and close at rat eye
// (a fixed camera), the wall pieces from the floor and from the shelf run. Page-side script for shoot.mjs --script after
// --region den --time night. Shots p7281_<id>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const P = Math.PI;
const POSES = [
  { id: 'patch_game', feet: [3.66, 0, -0.7], yaw: P, pitch: 0.3 },
  { id: 'patch_close', feet: [3.3, 0, -0.55], yaw: P, pitch: 0.2, camera: { pos: [3.62, 0.12, -0.82], target: [3.66, 0.0, -1.02] } },
  { id: 'seed_bench_close', feet: [3.3, 0, -0.55], yaw: P, pitch: 0.2, camera: { pos: [3.08, 0.1, -1.0], target: [3.02, 0.0, -1.2] } },
  { id: 'bank_game', feet: [0.0, 0, -0.1], yaw: 0.5, pitch: 0.3 },
  { id: 'scraps_close', feet: [-0.3, 0, -0.3], yaw: 0.5, pitch: 0.2, camera: { pos: [0.1, 0.11, 0.12], target: [0.22, 0.0, 0.3] } },
  { id: 'seed_bank_close', feet: [-0.3, 0, -0.3], yaw: 0.5, pitch: 0.2, camera: { pos: [0.15, 0.1, 0.65], target: [0.27, 0.0, 0.82] } },
  { id: 'corner_close', feet: [3.3, 0, -0.55], yaw: P, pitch: 0.2, camera: { pos: [4.35, 0.12, 1.3], target: [4.52, 0.0, 1.52] } },
  { id: 'wall_floor', feet: [1.3, 0, -0.9], yaw: P, pitch: 0.5 },
  { id: 'wall_close', feet: [-0.3, 0, -0.3], yaw: 0.5, pitch: 0.2, camera: { pos: [1.3, 0.75, -1.45], target: [1.5, 0.9, -2.0] } },
  { id: 'wall_close_east', feet: [-0.3, 0, -0.3], yaw: 0.5, pitch: 0.2, camera: { pos: [2.9, 0.75, -1.45], target: [3.1, 0.85, -2.0] } },
  { id: 'wall_side', feet: [-0.3, 0, -0.3], yaw: 0.5, pitch: 0.2, camera: { pos: [0.45, 0.95, -1.75], target: [1.2, 0.9, -1.99] } },
  { id: 'rag_close', feet: [-0.3, 0, -0.3], yaw: 0.5, pitch: 0.2, camera: { pos: [2.6, 0.9, -1.55], target: [2.72, 0.9, -2.0] } },
  { id: 'shelf_run', feet: [1.0, 0.58, -1.89], yaw: P / 2, pitch: 0.2 },
];
const only = (new URLSearchParams(location.search).get('pv') || '').split(',').filter(Boolean);
try {
  await S.until('den', () => D.state().region === 'den', 25);
  D.region('aiCones', { on: false });
  await S.waitSim(1.0);
  for (const p of POSES.filter((q) => !only.length || only.includes(q.id))) {
    if (!D.region('cameraPlace', { feet: p.feet, yaw: p.yaw, pitch: p.pitch })) { log.push(`${p.id}: cameraPlace failed`); continue; }
    await S.waitSim(0.8);
    if (p.camera) { D.setCamera(p.camera); await S.waitSim(0.3); }
    D.hud(false);
    await S.frames(4);
    await window.__shot(`p7281_${p.id}`);
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e), log };
}
