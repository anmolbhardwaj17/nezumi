// nose_walls (P2-150): the rat walks and sprints head on into walls and its drawn snout stops at the wall, never in it.
// Page-side: the body of an async function. Walls: the move_course room's west wall, the single wall (wall kick station)
// and, at 45 degrees, the west wall again; the den's east wall in the east room. Every run on Weighty, Balanced and Snappy, at
// a walk and at a sprint: the rat is put 0.7 m from the wall facing it (cameraPlace, setup), the stick is held toward the
// wall (steered every frame at a point 0.5 m inside it, debug.input only) for 1.4 s of sim. Every render frame (lockstep)
// the read only probe `region('noseStop')` gives how deep the drawn snout's front vertices are inside a world collider.
// FAILS a run whose snout goes more than 5 mm into the wall on any frame, or that never reached the wall (capsule within
// 1 cm of touching it). Frames: nose_<wall>_<gait>.png from the game camera at the end of each Weighty run, and side on
// stills nose_side_<n>.png at the end (the camera placed last: debug.setCamera has no release).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const release = S.release;
const LIMIT = 0.005;
const RAT_R = 0.03;
const P = Math.PI;
const f3 = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n));
const clear = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const steer = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
const grounded = () => S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);

// Each wall: where the rat starts, the point it steers at, and the wall plane (point on it and its normal into the room)
// to tell when the capsule touched it.
const WALLS = [
  { region: 'move_course', id: 'west', feet: [-7.8, 0, 3.2], aim: [-9.0, 3.2], plane: { x: -8.5, nx: 1, nz: 0 } },
  { region: 'move_course', id: 'single', feet: [0.6, 0, 3.7], aim: [0.6, 4.9], plane: { z: 4.4, nx: 0, nz: -1 } },
  { region: 'move_course', id: 'west45', feet: [-7.9, 0, 2.0], aim: [-9.0, 3.1], plane: { x: -8.5, nx: 1, nz: 0 } },
  { region: 'den', id: 'den_east', feet: null, aim: null, plane: null },
];

/** Distance from the feet to the wall plane (m). */
const planeDist = (w, p) => (w.plane.x !== undefined ? (p[0] - w.plane.x) * w.plane.nx : (p[2] - w.plane.z) * w.plane.nz);

async function run(w, preset, sprint, shot) {
  release();
  clear();
  D.timeScale(1);
  const yaw = Math.atan2(w.aim[0] - w.feet[0], w.aim[1] - w.feet[2]);
  D.region('cameraPlace', { feet: w.feet, yaw, pitch: 0.2 });
  await S.waitSim(0.3);
  D.input('sprint', sprint);
  const t0 = S.clock().t;
  let worst = 0;
  let worstAt = null;
  let worstInfo = null;
  let touch = null;
  let maxBack = 0;
  for (;;) {
    const now = S.clock().t;
    if (now - t0 > 1.4) break;
    const p = D.state().player.pos;
    steer(w.aim[0] - p[0], w.aim[1] - p[2]);
    await S.frames(1);
    const n = D.region('noseStop');
    if (!n) throw new Error('no noseStop probe');
    if (n.depth > worst) {
      worst = n.depth;
      worstAt = +(S.clock().t - t0).toFixed(3);
      worstInfo = { yaw: +D.state().player.yaw.toFixed(3), back: +n.back.toFixed(3), target: +n.target.toFixed(3), vertex: n.deepest };
    }
    maxBack = Math.max(maxBack, n.back);
    const d = planeDist(w, D.state().player.pos);
    if (touch === null && d < RAT_R + 0.01 + (w.id === 'west45' ? 0.02 : 0)) touch = +(S.clock().t - t0).toFixed(3);
  }
  if (shot) {
    D.input('move', [0, 0]);
    await S.waitSim(0.1);
    const n = D.region('noseStop');
    worst = Math.max(worst, n.depth);
    await S.shot(`nose_${w.id}_${sprint ? 'sprint' : 'walk'}`);
  }
  clear();
  const end = D.state().player.pos;
  return { wall: w.id, preset, gait: sprint ? 'sprint' : 'walk', worst, worstAt, worstInfo, touch, maxBack, end: end.map((v) => +v.toFixed(3)) };
}

const results = [];
const bad = [];
let side = null;
try {
  for (const region of ['move_course', 'den']) {
    release();
    await D.loadRegion(region, { time: 'night', weather: region === 'den' ? 'rain' : 'clear' });
    await grounded();
    D.hud(false);
    for (const w of WALLS.filter((x) => x.region === region)) {
      if (w.id === 'den_east') {
        // The den's east wall (brick, x 4.8 since P2-066) in the east room between the pups' nests and Tetsu's tatami.
        w.feet = [4.1, 0, 0.55];
        w.aim = [5.3, 0.55];
        w.plane = { x: 4.8, nx: -1, nz: 0 };
      }
      for (const preset of ['weighty', 'balanced', 'snappy']) {
        D.region('movePreset', { name: preset });
        for (const sprint of [false, true]) {
          const r = await run(w, preset, sprint, preset === 'weighty');
          results.push(r);
          note(`${r.wall} ${r.preset} ${r.gait}: snout at most ${(r.worst * 1000).toFixed(1)} mm in (t ${r.worstAt}${r.worstInfo ? ` ${JSON.stringify(r.worstInfo)}` : ''}), touched at ${r.touch} s, held back up to ${f3(r.maxBack)} m, end ${JSON.stringify(r.end)}`);
          const tag = `${r.wall} ${r.preset} ${r.gait}`;
          if (r.touch === null) bad.push(`${tag}: never reached the wall (end ${JSON.stringify(r.end)})`);
          if (r.worst > LIMIT) bad.push(`${tag}: snout ${(r.worst * 1000).toFixed(1)} mm inside the wall at ${r.worstAt} s (limit 5 mm)`);
        }
      }
      D.region('movePreset', { name: 'weighty' });
    }
    if (region === 'move_course') {
      // Side on stills at the west wall (Weighty walk in, then stand): placed last per region would release nothing, so the
      // move_course ones are taken with a still camera, then the camera goes back to the follow rig via cameraPlace.
      const w = WALLS[0];
      await run(w, 'weighty', false, false);
      D.input('move', [0, 0]);
      await S.waitSim(0.2);
      side = D.region('noseStop');
      const tip = side.tip;
      D.setCamera({ pos: [tip[0] + 0.12, tip[1] + 0.03, tip[2] + 0.32], target: [tip[0] - 0.02, tip[1] - 0.01, tip[2]] });
      await S.frames(3);
      await window.__shot('nose_side_1');
      D.setCamera({ pos: [tip[0] + 0.05, tip[1] + 0.32, tip[2] + 0.05], target: [tip[0] - 0.01, tip[1] - 0.02, tip[2]] });
      await S.frames(3);
      await window.__shot('nose_side_2');
      note(`side stills: snout ${(side.depth * 1000).toFixed(1)} mm in, held back ${f3(side.back)} m, tip ${JSON.stringify(tip.map((v) => +v.toFixed(3)))}`);
    }
  }
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  clear();
  release();
  D.timeScale(1);
  D.region('movePreset', { name: 'weighty' });
}
return bad.length ? { ok: false, reason: bad.join('; '), log, data: { results } } : { ok: true, log, data: { results } };
