// P7-334: a place or respawn frames the same whatever the rat did before. Page side: the body of an async function.
// In the back alley the rat is put at denki_vent (the vent ledge, a wall on both sides of the arm) after different prior
// poses: other cameraPlace spots, a walk with look input, a sprint stopped mid run, a hide. The first settle's rig yaw and
// visible yaw must be the same every time (P7-332 saw 0.9 or -1.0 from what the last pose left). Then the same for a
// respawn at the denki_vent anchor mid run (moving, with look input) and an M18 checkpoint restart (the mission's start
// at denki_vent), read right after and again 0.8 s later (the camera keeps easing: the whole settle must match).
// FAILS when two runs of a case differ by more than 0.02 rad in yaw or camYaw, or by more than 2 cm in camera position.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const P = Math.PI;
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const VENT = { feet: [7.42, 0.64, 1.36], yaw: 0.1, pitch: 0.22 };
const PRIORS = [
  { id: 'fresh', run: async () => {} },
  { id: 'arcade_back', run: async () => { D.region('cameraPlace', { feet: [1.05, 0.2, 0.4], yaw: P / 2 + 0.12, pitch: 0.2 }); await S.waitSim(0.8); } },
  { id: 'ac_units', run: async () => { D.region('cameraPlace', { feet: [0.95, 0.2, -0.45], yaw: 2.4, pitch: 0.12 }); await S.waitSim(0.8); } },
  { id: 'kitchen_door', run: async () => { D.region('cameraPlace', { feet: [5.0, 0.18, -1.2], yaw: P - 0.15, pitch: 0.2 }); await S.waitSim(0.8); } },
  { id: 'stairs', run: async () => { D.region('cameraPlace', { feet: [10.12, 0.54, 1.12], yaw: P / 2 + 0.25, pitch: 0.2 }); await S.waitSim(0.8); } },
  { id: 'vent_west_look', run: async () => {
    D.region('cameraPlace', { feet: VENT.feet, yaw: VENT.yaw, pitch: VENT.pitch, camYaw: -1.1 });
    D.input('look', [-0.6, 0]);
    await S.waitSim(0.5);
    D.input('look', [0, 0]);
    await S.waitSim(0.3);
  } },
  { id: 'vent_east_look', run: async () => {
    D.region('cameraPlace', { feet: VENT.feet, yaw: VENT.yaw, pitch: VENT.pitch, camYaw: 1.0 });
    D.input('look', [0.6, 0]);
    await S.waitSim(0.5);
    D.input('look', [0, 0]);
    await S.waitSim(0.3);
  } },
  { id: 'vent_walk', run: async () => {
    D.region('cameraPlace', { feet: VENT.feet, yaw: VENT.yaw, pitch: VENT.pitch });
    D.input('move', [0.5, 0.4]);
    await S.waitSim(0.6);
    D.input('move', [0, 0]);
    await S.waitSim(0.3);
  } },
];

const info = () => {
  const c = D.region('cameraInfo', {}) || {};
  return { yaw: r3(c.yaw), camYaw: r3(c.camYaw), pos: Array.isArray(c.pos) ? c.pos.map(r3) : null, wall: c.wallPull };
};
const same = (a, b) => {
  if (!a || !b || !a.pos || !b.pos) return 'missing camera info';
  const dy = Math.abs(a.yaw - b.yaw);
  const dc = Math.abs(a.camYaw - b.camYaw);
  const dp = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
  if (dy > 0.02 || dc > 0.02 || dp > 0.02) return `yaw ${a.yaw} vs ${b.yaw}, camYaw ${a.camYaw} vs ${b.camYaw}, pos off ${r3(dp)} m`;
  return null;
};
const check = (name, rows) => {
  const ref = rows[0];
  for (const row of rows.slice(1)) {
    for (const k of Object.keys(ref.v)) {
      const why = same(ref.v[k], row.v[k]);
      if (why) problems.push(`${name} ${k}: after ${row.prior} vs ${ref.prior}: ${why}`);
    }
  }
};
const quiet = async () => {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sprint', false);
};

try {
  await D.loadRegion('back_alley', { time: 'night', weather: 'heavy_rain' });
  await S.until('back_alley', () => D.state().region === 'back_alley' && D.state().player && D.state().player.grounded, 25);
  await S.waitSim(1.0);

  // 1. cameraPlace at denki_vent once after each prior pose: the first settle.
  const placeRows = [];
  for (const pr of PRIORS) {
    await pr.run();
    await quiet();
    const first = D.region('cameraPlace', { feet: VENT.feet, yaw: VENT.yaw, pitch: VENT.pitch });
    const v0 = first ? { yaw: r3(first.yaw), camYaw: r3(first.camYaw), pos: first.pos.map(r3), wall: first.wallPull } : null;
    await S.waitSim(0.8);
    const v1 = info();
    placeRows.push({ prior: pr.id, v: { settle: v0, later: v1 } });
    log.push(`place after ${pr.id}: settle yaw ${v0 && v0.yaw} camYaw ${v0 && v0.camYaw} pos ${JSON.stringify(v0 && v0.pos)}; +0.8 s yaw ${v1.yaw} camYaw ${v1.camYaw} pos ${JSON.stringify(v1.pos)}`);
  }
  check('place', placeRows);

  // 2. respawn at the denki_vent anchor, mid run (moving, sprinting, looking) and from rest.
  const spawnRows = [];
  for (const pr of PRIORS) {
    await pr.run();
    if (pr.id === 'vent_walk' || pr.id === 'arcade_back') {
      D.input('move', [0, 1]);
      D.input('sprint', true);
      D.input('look', [0.4, 0]);
      await S.waitSim(0.4);
    }
    if (!D.respawn('denki_vent')) { problems.push('respawn denki_vent failed'); break; }
    await quiet();
    await S.frames(1);
    const v0 = info();
    await S.waitSim(0.8);
    const v1 = info();
    spawnRows.push({ prior: pr.id, v: { first: v0, later: v1 } });
    log.push(`respawn after ${pr.id}: first yaw ${v0.yaw} camYaw ${v0.camYaw} pos ${JSON.stringify(v0.pos)}; +0.8 s yaw ${v1.yaw} camYaw ${v1.camYaw} pos ${JSON.stringify(v1.pos)}`);
  }
  check('respawn', spawnRows);

  // 3. M18 checkpoint restart (the start at denki_vent), after resting and after a run with look input.
  const restartRows = [];
  for (const how of ['rest', 'run_look', 'run_west']) {
    await D.startMission('M18');
    await S.until('M18 in the alley', () => D.mission('state').status === 'running' && D.state().region === 'back_alley' && D.state().player && D.state().player.grounded, 30);
    await S.waitSim(0.6);
    if (how !== 'rest') {
      D.input('move', how === 'run_west' ? [-1, 0.3] : [0.4, 1]);
      D.input('look', [how === 'run_west' ? -0.5 : 0.5, 0]);
      await S.waitSim(0.7);
    }
    await D.mission('restart');
    await quiet();
    await S.until('M18 restart', () => D.state().region === 'back_alley' && D.state().player && D.state().player.grounded, 30);
    const v0 = info();
    await S.waitSim(0.8);
    const v1 = info();
    restartRows.push({ prior: how, v: { first: v0, later: v1 } });
    log.push(`M18 restart after ${how}: first yaw ${v0.yaw} camYaw ${v0.camYaw} pos ${JSON.stringify(v0.pos)}; +0.8 s yaw ${v1.yaw} camYaw ${v1.camYaw} pos ${JSON.stringify(v1.pos)}`);
    D.mission('abandon');
  }
  check('m18_restart', restartRows);

  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sprint', false);
}
