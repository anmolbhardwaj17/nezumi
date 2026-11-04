// camera_channel (P2-142): the follow camera keeps the rat in view in the den drain trench (10 cm deep, 40 cm wide, 4 cm
// of water). The den hub's straight walk from its spawn (lane 2 DEN_HUB.spawn, x 1.5 z -0.3) to Miso (x -0.5 z -1.1)
// drops Haru into the trench; pressed against its west wall the camera used to sink in behind the east bank, or collapse
// into the rat (arm 0.006 m) as the drop framing took the 10 cm step for a ledge drop. Per preset (Weighty, Snappy):
// (a) the hub walk toward Miso for 3.3 s (into the trench, then pressed against the channel's west wall);
// (b) along the channel wall north and up the ramp out of the trench;
// (c) placed in the trench, south along the wall toward the wet pipe (stops short of it), then still;
// (d) P2-144: in the trench, into the wet pipe from the north and from the south, each with the camera ahead of the rat
//     (the pipe between them) and behind it. The rat used to walk under the pipe (the collider stopped at the floor) and the
//     arm collapsed to 0 in that slot; now the pipe blocks the trench. There the arm must stay at 0.3 m or more.
// Every rendered frame (lockstep, one sim step each): the drawn rat (`ratDrawn`) on screen at 4 to 45% of the frame
// height, the camera clear of geometry (`cameraInfo.clear`), the rat seen (`cameraSees` to its head or back) or the
// see-through dither on, and the camera arm at 0.25 m or more. Moves only through debug.input (steered to a point every
// frame); cameraPlace and movePreset are setup. Shots camchan_<preset>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const problems = [];
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r3) : v);
const clearInput = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const camYaw = () => D.region('cameraYaw');
/** Stick toward a world direction (dx, dz), relative to the move reference. */
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const toward = (x, z) => () => {
  const p = D.state().player.pos;
  move(x - p[0], z - p[2]);
};
// The hub spawn before P2-144 (it moved north to cross on the hub's crate lid; the den here has no lid): the walk that drops in.
const HUB_SPAWN = [3.3, 0, -0.3]; // P2-066: the east room moved 1.8 m east
const MISO = [-0.5, 0, -1.1];
const MIN_ARM = 0.25;
/** Under the wet pipe (P2-144): the full tight space minimum (CAMERA.minArm). */
const PIPE_MIN_ARM = 0.3;
let minArm = MIN_ARM;

function check(tag) {
  const d = D.region('ratDrawn');
  const c = D.region('cameraInfo') || {};
  const pts = D.region('ratPoints');
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const frac = d ? d.frac : 0;
  const onScreen = !!d && d.visible && d.x1 > 0 && d.x0 < d.w && d.y1 > 0 && d.y0 < d.h;
  const hidden = head.blocked && back.blocked;
  if (!onScreen) problems.push(`${tag}: the rat is off screen (${JSON.stringify(d)})`);
  else if (frac < 0.04 || frac > 0.45) problems.push(`${tag}: the drawn rat is ${(frac * 100).toFixed(1)}% of the frame height (want 4 to 45%)`);
  if (c.clear !== true) problems.push(`${tag}: camera not clear (inside ${c.inside}, line ${c.lineBlocked})`);
  if (hidden && !c.ditherOn) problems.push(`${tag}: the rat is hidden behind ${head.by} and the dither is off`);
  if (typeof c.length === 'number' && c.length < minArm) problems.push(`${tag}: camera arm ${c.length.toFixed(3)} m (want ${minArm} m or more)`);
  return { rat: r3(D.state().player.pos), frac: r3(frac), arm: r3(c.length), lift: r3(c.lift), cam: r3(c.pos), hidden, dither: c.ditherOn };
}

/** `frames` sim steps, steering with `steer` before each, checking every frame; a shot every `shotEvery` frames. */
async function watch(name, frames, steer, shot) {
  S.progress(name); // P5-110: load proof budget
  let last = null;
  let minArm = Infinity;
  let lowest = Infinity;
  for (let i = 0; i < frames; i++) {
    steer();
    await S.frames(1);
    last = check(`${name} frame ${i + 1}`);
    minArm = Math.min(minArm, last.arm);
    lowest = Math.min(lowest, last.rat[1]);
    if (shot && (i + 1) % shot.every === 0) await S.shot(`${shot.prefix}_${shot.n++}`);
  }
  log.push(`${name}: ${frames} frames, shortest arm ${r3(minArm)} m, lowest feet ${r3(lowest)} m, last ${JSON.stringify(last)}`);
  return { last, lowest };
}

try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  D.hud(false);
  for (const preset of ['weighty', 'snappy']) {
    if (D.region('movePreset', { name: preset }).name !== preset) throw new Error(`preset ${preset} did not switch`);
    clearInput();
    D.region('cameraPlace', { feet: HUB_SPAWN, yaw: Math.atan2(MISO[0] - HUB_SPAWN[0], MISO[2] - HUB_SPAWN[2]), pitch: 0.16 });
    await S.waitSim(0.4);
    const shot = { prefix: `camchan_${preset}`, n: 1, every: 50 };
    const a = await watch(`${preset} hub walk to Miso`, 200, toward(MISO[0], MISO[2]), shot);
    if (!(a.lowest < -0.08)) problems.push(`${preset}: the hub walk did not drop into the trench (lowest feet ${a.lowest}); the scenario no longer tests the channel`);
    await S.shot(`camchan_${preset}_wall`);
    await watch(`${preset} north along the channel wall and up the ramp`, 160, toward(0.49, -1.95), shot);
    D.region('cameraPlace', { feet: [0.5, -0.1, -1.3], yaw: 0, pitch: 0.16 });
    await S.waitSim(0.3);
    await watch(`${preset} south along the channel wall`, 90, toward(0.49, -0.72), shot);
    clearInput();
    await watch(`${preset} still in the channel`, 40, () => {});
    await S.shot(`camchan_${preset}_still`);
    // (d) Into the wet pipe along the trench (P2-144), the trench's middle line, x 0.65: from the north and from the south,
    // each with the camera ahead of the rat (the pipe between them) and behind it. The pipe blocks the trench (its collider
    // reaches its underside, 5 cm over the bed), so the rat ends pressed against it.
    minArm = PIPE_MIN_ARM;
    const pipe = { prefix: `campipe_${preset}`, n: 1, every: 30 };
    const legs = [
      { name: 'south into the pipe, camera ahead', from: -1.15, yaw: Math.PI, to: 0.4 },
      { name: 'south into the pipe, camera behind', from: -1.15, yaw: 0, to: 0.4 },
      { name: 'north into the pipe, camera ahead', from: 0.15, yaw: 0, to: -1.2 },
      { name: 'north into the pipe, camera behind', from: 0.15, yaw: Math.PI, to: -1.2 },
    ];
    for (const leg of legs) {
      D.region('cameraPlace', { feet: [0.65, -0.1, leg.from], yaw: leg.yaw, pitch: 0.16 });
      await S.waitSim(0.3);
      const r = await watch(`${preset} ${leg.name}`, 100, toward(0.65, leg.to), pipe);
      const z = r.last.rat[2];
      // Stopped by the pipe, not under or past it, and up against it (the walk reached it).
      if (leg.from < -0.5 ? !(z < -0.52 && z > -0.7) : !(z > -0.48 && z < -0.3)) problems.push(`${preset} ${leg.name}: the rat ended at z ${z} (want it stopped against the pipe at z -0.5)`);
      clearInput();
      await watch(`${preset} ${leg.name}, still`, 30, () => {});
    }
    minArm = MIN_ARM;
  }
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  clearInput();
  D.region('movePreset', { name: 'weighty' });
}
