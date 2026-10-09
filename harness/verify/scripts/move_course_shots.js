// move_course_views (P2-049): rat height stills of move_course stations with the rat standing on each station and the
// normal follow camera behind it (debug.region('cameraPlace'), review shots, not a proof). Page side. The rat stands at
// least 0.8 m from the wall it faces: the rig's rim light sits 0.45 m beyond the rat and makes a hot spot on a closer wall.
const D = window.__nezumi.debug;
// Timing (P2-122): waits are sim time; shots hold the sim (window.__sim). No sleeps.
const S = window.__sim;
const log = [];
const shots = [
  // name, feet, yaw (0 faces +z), pitch (optional)
  ['run_lane', [-7.6, 0, 0.4], 0],
  ['jump_wall', [-5.2, 0, 0.6], 0],
  ['step_boxes', [-1.35, 0, 0.25], 1.0],
  ['drop_tower', [6.9, 0, 1.0], -0.5, 0.45],
  ['landing_pads', [2.5, 0, 10.75], Math.PI],
  ['towel', [-1.0, 0, 11.35], 0],
  ['wire', [-5.72, 0.6, 6.2], Math.PI / 2],
  ['ledges', [-3.6, 0, 3.05], 0],
  ['gap_set', [2.2, 0.3, 2.3], 0],
  ['cord', [2.45, 0.6, 12.7], Math.PI / 2],
];
D.timeScale(1);
for (const [name, feet, yaw, pitch] of shots) {
  const info = D.region('cameraPlace', pitch === undefined ? { feet, yaw } : { feet, yaw, pitch });
  await S.waitSim(0.7);
  const cam = D.region('cameraInfo');
  log.push(`${name}: camera clear ${cam && cam.clear}, arm ${cam && cam.length.toFixed(2)}`);
  if (!info) return { ok: false, reason: `cameraPlace failed at ${name}`, log };
  await S.shot(`move_course_${name}`);
}
D.setCamera('overview');
await S.waitSim(0.4);
await S.shot('move_course_overview');
return { ok: true, log };
