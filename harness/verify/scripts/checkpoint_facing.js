// Checkpoint facing (P2-133). Page-side: the body of an async function. For every M01 and M02 checkpoint: start the
// mission at that checkpoint, fail it (the caught flow, P2-113) so the rat respawns there through the real restart path,
// then check the respawn framing: the next objective's marker (or the goal itself, projected from the camera) sits in the
// central 60% of the screen (a goal 0.6 m+ above the rat: ahead, the marker pinned at the top edge, P5-047), and cameraInfo is clear (no wall between the camera and the rat). One shot per checkpoint,
// `cp_<mission>_<checkpoint>`. No input: the shot is the frame the player gets back.
const D = window.__nezumi.debug;
const S = window.__sim;
// P2B-116: a still after a staged catch must never land in the caught flow's wall clock fade to black (P2B-115): every
// such still goes through clearShot, which waits for #fade-overlay to be clear (wall capped, so a held sim is fine).
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name, take = S.shot) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return take(name);
};
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log, checkpoints: rows });
const r2 = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : n);
const rows = [];
const problems = [];

/** P5-047: a goal this far (m) above the rat's feet is out of a floor camera's view: it is faced when it is ahead, above. */
const HIGH_GOAL = 0.6;

const CHECKPOINTS = [
  ['M01', 1, 'cp_shrine'],
  ['M01', 2, 'cp_drawer'],
  ['M01', 3, 'cp_pipe'],
  ['M02', 1, 'cp_shade'],
  ['M02', 2, 'cp_scraps'],
  ['M02', 3, 'cp_hid'],
];

/** A world point to screen pixels from cameraInfo (pos, dir, fov), or null when it is behind the camera. */
const project = (ci, p) => {
  const [dx, dy, dz] = ci.dir;
  const v = [p[0] - ci.pos[0], p[1] - ci.pos[1], p[2] - ci.pos[2]];
  const fwd = v[0] * dx + v[1] * dy + v[2] * dz;
  if (fwd <= 0.01) return null;
  // right = dir x up, camUp = right x dir
  let rx = dy * 0 - dz * 1;
  let ry = dz * 0 - dx * 0;
  let rz = dx * 1 - dy * 0;
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * dz - rz * dy;
  const uy = rz * dx - rx * dz;
  const uz = rx * dy - ry * dx;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const t = Math.tan((ci.fov * Math.PI) / 360);
  const nx = (v[0] * rx + v[1] * ry + v[2] * rz) / fwd / (t * (w / h));
  const ny = (v[0] * ux + v[1] * uy + v[2] * uz) / fwd / t;
  return [((nx + 1) / 2) * w, ((1 - ny) / 2) * h];
};
const central = (p) => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return !!p && p[0] >= 0.2 * w && p[0] <= 0.8 * w && p[1] >= 0.2 * h && p[1] <= 0.8 * h;
};

try {
  D.ui('setting', { path: 'access.objectiveMarker', value: true });
  for (const [mission, n, id] of CHECKPOINTS) {
    await D.startMission(mission, { checkpoint: n });
    const ready = () => {
      const m = D.mission('state');
      const st = D.state();
      return m.id === mission && m.status === 'running' && st.player && st.player.grounded === true;
    };
    await S.until(`${mission} running at ${id}`, ready, 20);
    await S.waitSim(0.5);
    // Respawn through the caught flow (hold, fade, quiet reload at the checkpoint).
    const e0 = D.events().length;
    D.mission('fail', { reason: 'caught' });
    await S.until(`${mission} ${id}: the restart`, () => D.events().slice(e0).some((e) => e.type === 'restart'), 20);
    await S.until(`${mission} ${id}: running again`, ready, 20);
    // The fade back in and the camera settle (no input from the player yet).
    await S.waitSim(1.2);
    await S.until(`${mission} ${id}: the fade to clear`, () => D.ui('state').fade < 0.02, 4);
    const m = D.mission('state');
    if (m.checkpoint !== id) return fail(`${mission}: respawned at ${m.checkpoint}, not ${id}`);
    const ci = D.region('cameraInfo');
    const st = D.state();
    const hud = D.ui('state').hud;
    const markerEl = document.querySelector('.hud-marker');
    let marker = null;
    if (markerEl && !markerEl.hidden) {
      const r = markerEl.getBoundingClientRect();
      marker = [r.left + r.width / 2, r.top + r.height / 2];
    }
    // A beat with no marker (M02's lid beat: stay out of sight) is checked on the goal the checkpoint faces (its `face` anchor).
    const faceAt = !m.target && ci.respawnAim?.face ? D.region('anchorPos', { name: ci.respawnAim.face }) : null;
    const goalAt = m.target ?? faceAt;
    const goal = goalAt ? project(ci, goalAt) : null;
    // P5-047: a goal well above the rat (P5-037 marks the chashu end at its real height on the back shelf, 1.27 m up) cannot
    // sit in the central 60% from a floor respawn: the rig looks up at most to CAMERA.pitch.min (-0.05), which still leaves it
    // above the frame. It counts as faced when the camera turns to it: the marker shows pinned at the top edge and the goal
    // projects above the frame, both within the central 60% across.
    const highGoal = !!goalAt && goalAt[1] - st.player.pos[1] >= HIGH_GOAL;
    const aheadAbove = (p) => !!p && p[0] >= 0.2 * window.innerWidth && p[0] <= 0.8 * window.innerWidth && p[1] < 0.2 * window.innerHeight;
    const facesUp = highGoal && aheadAbove(marker) && aheadAbove(goal);
    const inMiddle = central(marker) || central(goal) || facesUp;
    const row = {
      checkpoint: `${mission} ${id}`,
      objective: m.objective?.id ?? null,
      rat: st.player.pos.map(r2),
      yaw: r2(st.player.yaw),
      camYaw: r2(ci.camYaw),
      pitch: r2(ci.pitch),
      lookDown: r2(Math.asin(-ci.dir[1])),
      camY: r2(ci.pos[1]),
      subtitle: !!document.querySelector('.subtitle-box:not([hidden])'),
      target: m.target ? m.target.map(r2) : null,
      goalFrom: m.target ? 'marker target' : faceAt ? `face anchor ${ci.respawnAim.face}` : null,
      marker: marker ? marker.map(Math.round) : null,
      markerEdge: hud.markerEdge,
      goalOnScreen: goal ? goal.map(Math.round) : null,
      central: inMiddle,
      highGoal: highGoal ? (central(marker) || central(goal) ? 'in the central 60%' : facesUp ? 'faced, above the frame' : 'not faced') : false,
      clear: ci.clear,
      lineBlocked: ci.lineBlocked,
      inside: ci.inside,
      toRat: r2(ci.toRat),
      aim: ci.respawnAim ? { yaw: r2(ci.respawnAim.yaw), camYaw: r2(ci.respawnAim.camYaw), arm: ci.respawnAim.arm, lift: r2(ci.respawnAim.lift), length: r2(ci.respawnAim.length), tried: ci.respawnAim.tried } : null,
    };
    rows.push(row);
    note(JSON.stringify(row));
    await clearShot(`cp_${mission}_${id}`);
    if (!goalAt) problems.push(`${mission} ${id}: no objective target or face anchor after the respawn (${m.objective?.id})`);
    else if (!inMiddle) problems.push(`${mission} ${id}: the next objective is not in the central 60% (marker ${JSON.stringify(row.marker)}, goal ${JSON.stringify(row.goalOnScreen)}, screen ${window.innerWidth}x${window.innerHeight})`);
    if (!ci.respawnAim || ci.respawnAim.lift > 0.05) problems.push(`${mission} ${id}: the respawn camera lifted (${JSON.stringify(ci.respawnAim)})`);
    if (!ci.clear) problems.push(`${mission} ${id}: cameraInfo not clear (inside ${ci.inside}, lineBlocked ${ci.lineBlocked})`);
  }
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log, checkpoints: rows };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
