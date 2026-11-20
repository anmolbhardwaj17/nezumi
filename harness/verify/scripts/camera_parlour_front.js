// P7-167: the camera arm along the pachinko parlour's front (shotengai east, the morning arcade M50 runs and the night).
// Page side: the body of an async function. The rat walks the shop front at rat height, on the stick (camera relative, as a
// player), east and west along three lanes from x 24.6 to 29.3 (z -3.55 route E's start out of the vestibule, z -3.3 under
// the canopy's front, z -3.05 its edge), at a walk and at a run. Every sim step the arm (camera to pivot) is logged; where it
// is under 0.3 m, `cameraArmHit` names what the arm's probe meets. FAILS when the arm goes under ARM_MIN (0.25 m) on any
// step of any leg. Also route E's own start (out of the vestibule to D_OUT, then to E_FRONT; and back), at a walk, slow and
// a run. Shots camparlour_<leg> where the rat crosses x 27.6 (the canopy's east end).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const ARM_MIN = 0.25;
const r3 = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const LANES = [-3.55, -3.3, -3.05];
const X0 = 24.6;
const X1 = 29.3;
const VARIANTS = [
  { id: 'morning', opts: { time: 'day', weather: 'clear' } },
  { id: 'night', opts: { time: 'night', weather: 'rain' } },
];
const summary = { legs: [] };

const pos = () => D.state().player.pos;
/** The stick toward world point (x, z), camera relative (y forward, x right). */
const stickTo = (x, z, mag) => {
  const c = D.region('cameraInfo', {});
  const p = pos();
  let dx = x - p[0];
  let dz = z - p[2];
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const fl = Math.hypot(c.dir[0], c.dir[2]) || 1;
  const fx = c.dir[0] / fl;
  const fz = c.dir[2] / fl;
  // Right of the view (y up): forward x up.
  const rx = -fz;
  const rz = fx;
  return [(dx * rx + dz * rz) * mag, (dx * fx + dz * fz) * mag];
};

const LOW = 0.45;
/** Walks from `start` (feet, facing `yaw`) through the waypoints [x, z] on the stick; logs the arm every sim step. */
const pathLeg = async (name, start, yaw, points, mag, run) => {
  D.region('cameraPlace', { feet: start, yaw, pitch: 0.2 });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  await S.waitSim(0.6);
  D.input('sprint', !!run);
  let min = { len: Infinity };
  let shot = false;
  const lows = [];
  const t0 = S.clock().t;
  let steps = 0;
  let i = 0;
  let prevX = pos()[0];
  while (i < points.length && S.clock().t - t0 < 30) {
    const [tx, tz] = points[i];
    const p0 = pos();
    if (Math.hypot(tx - p0[0], tz - p0[2]) < 0.08) {
      i++;
      continue;
    }
    D.input('move', stickTo(tx, tz, mag));
    await S.waitSim(1 / 60);
    steps++;
    const c = D.region('cameraInfo', {});
    const p = pos();
    const len = c.length;
    if (len < min.len) min = { len: r3(len), x: r3(p[0]), z: r3(p[2]), desired: r3(c.desired), through: c.through };
    if (len < LOW) {
      const hit = D.region('cameraArmHit', {});
      lows.push({ t: r3(S.clock().t - t0), len: r3(len), x: r3(p[0]), z: r3(p[2]), cam: c.pos.map(r3), hit: hit ? { at: hit.at.map(r3), shape: hit.shape, half: hit.half ? hit.half.map(r3) : undefined, radius: r3(hit.radius), tag: hit.tag, surface: hit.surface, toi: r3(hit.toi) } : null });
    }
    if (!shot && (prevX - 27.6) * (p[0] - 27.6) <= 0 && steps > 1) {
      shot = true;
      await window.__shot(`camparlour_${name}`);
    }
    prevX = p[0];
  }
  D.input('move', [0, 0]);
  D.input('sprint', false);
  const leg = { name, steps, min, lows: lows.length };
  summary.legs.push(leg);
  log.push(`${name}: ${steps} steps, min arm ${min.len} m at x ${min.x} z ${min.z} (desired ${min.desired}, through ${min.through})`);
  const lowest = lows.slice().sort((a, b) => a.len - b.len).slice(0, 3);
  for (const l of lowest) log.push(`  low ${JSON.stringify(l)}`);
  if (min.len < ARM_MIN) problems.push(`${name}: arm ${min.len} m at x ${min.x} z ${min.z}`);
  if (steps < 30) problems.push(`${name}: only ${steps} steps walked`);
  if (i < points.length) problems.push(`${name}: did not reach [${points[i]}] (at ${pos().map(r3)})`);
};
const walkLeg = (variant, lane, dir, run) =>
  pathLeg(`${variant}_z${Math.abs(lane).toFixed(2)}_${dir > 0 ? 'east' : 'west'}${run ? '_run' : ''}`, [dir > 0 ? X0 : X1, 0.02, lane], dir > 0 ? Math.PI / 2 : -Math.PI / 2, [[dir > 0 ? X1 : X0, lane]], run ? 1 : 0.75, run);
// Route E's own start (M50 before P6-039 went round it): out of the vestibule (pachinko_entrance, facing out), to D_OUT, then
// along the front past the canopy's end to the ladder's east side (E_FRONT), and the same way back.
const ENTRANCE = [26.0, 0.01, -4.32];
const D_OUT = [26.0, -3.55];
const E_FRONT = [29.1, -3.3];
const routeLegs = async (v) => {
  for (const [mag, run, tag] of [[0.75, false, 'walk'], [0.45, false, 'slow'], [1, true, 'run']]) {
    // Sprinting out of the vestibule the stick steering catches on the door's jamb (not the camera): out at a walk only.
    if (!run) await pathLeg(`${v}_routeE_${tag}`, ENTRANCE, 0, [D_OUT, E_FRONT], mag, run);
    else await pathLeg(`${v}_routeE_${tag}`, [D_OUT[0], 0.02, D_OUT[1]], Math.PI / 2, [E_FRONT], mag, run);
    await pathLeg(`${v}_routeE_back_${tag}`, [E_FRONT[0], 0.02, E_FRONT[1]], -Math.PI / 2, [D_OUT, [24.6, -3.55]], mag, run);
  }
};

try {
  for (const v of VARIANTS) {
    await D.loadRegion('shotengai', v.opts);
    await S.until('shotengai', () => D.state().region === 'shotengai' && D.state().player && D.state().player.grounded, 30);
    await S.waitSim(1.0);
    for (const lane of LANES) {
      for (const dir of [1, -1]) await walkLeg(v.id, lane, dir, false);
    }
    await walkLeg(v.id, -3.55, 1, true);
    await walkLeg(v.id, -3.3, -1, true);
    await routeLegs(v.id);
  }
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sprint', false);
}
