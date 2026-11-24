// P7-423: every landing by the arcade's back door in back_alley frames Haru clearly. The door stands ajar 0.6 m into the
// alley with no collider; a landing on arcade_back (at the leaf's tip, facing east) put the camera behind the leaf with Haru
// in the dither (P7-204 moved M20's cp_alley to arcade_step). Page-side script (lockstep). Three landings:
//   m05        M05 started at cp_alley (a retry lands here too).
//   shotengai  free roam in the arcade, the alley mouth link into the alley (M05's own arrival).
//   pachinko   free roam in the parlour, the back exit into the alley (M20's chase arrival).
// Each: the rat grounded on the landing, then the camera read like skip_offer's M20 landing (P7-204): no lift, no dither on
// Haru, nothing drawn on the line, the arm 0.4 m or more, the wall area share 0.6 or less; and the camera not west of the
// door leaf's line. `window.__landReport = true` only reports (the before shots). Shots arcade_land_<case>.
const D = window.__nezumi.debug;
const S = window.__sim;
const REPORT = window.__landReport === true;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(1)}s ${s}`);
const wall = (ms) => ({ paused: true, wallMs: ms });
const until = async (label, fn, simSec, ms = 20000) => {
  await S.until(label, fn, simSec, wall(ms));
};
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const player = () => D.state().player;
const r2 = (n) => Math.round(n * 100) / 100;
const VARIANT = { time: 'night', weather: 'heavy_rain', era: 'present' };
// The door leaf in plan (props.ts arcadeDoor at x 0, z -0.1, swung 0.6 rad out): hinge at the north jamb, free edge in the
// alley. A camera on the hinge side of this line (west of it) looks through the leaf.
const HINGE = [0.07, -0.54];
const TIP = [0.56, 0.18];
const westOfLeaf = (p) => {
  const [ax, az] = HINGE;
  const [bx, bz] = TIP;
  // Only along the leaf's span (z between the hinge and the tip), plus a little past the tip.
  if (p[2] < az - 0.05 || p[2] > bz + 0.15) return false;
  const t = (p[2] - az) / (bz - az);
  const xAt = ax + Math.min(1, Math.max(0, t)) * (bx - ax);
  return p[0] < xAt;
};
const problems = [];
const results = {};

async function look(name) {
  await until(`${name}: the alley, grounded`, () => D.state().region === 'back_alley' && player() && player().grounded, 15, 60000);
  await until(`${name}: the cover clear`, () => fadeNow() <= 0.01, 8, 15000);
  await S.waitSim(1.0);
  const p = player().pos;
  const ci = D.region('cameraInfo');
  const cam = ci.pos || ci.camera || null;
  const behind = cam ? westOfLeaf(cam) : null;
  const r = {
    at: p.map(r2),
    cam: cam && cam.map(r2),
    arm: ci.length && r2(ci.length),
    lift: ci.lift,
    dither: ci.ditherOn,
    drawn: ci.drawn && ci.drawn.blocked,
    area: ci.shares && ci.shares.area,
    behindLeaf: behind,
  };
  results[name] = r;
  note(`${name}: ${JSON.stringify(r)}`);
  const bad = [];
  if (ci.lift > 0.05) bad.push(`camera lifted (${ci.lift})`);
  if (ci.ditherOn || (ci.drawn && ci.drawn.blocked)) bad.push(`Haru in the dither (dither ${ci.dither}, drawn ${JSON.stringify(ci.drawn)})`);
  if (ci.length < 0.4) bad.push(`camera hugs Haru (arm ${ci.length})`);
  if (ci.shares && ci.shares.area > 0.6) bad.push(`a wall fills the frame (area ${ci.shares.area})`);
  if (behind) bad.push(`camera behind the door leaf (${JSON.stringify(cam)})`);
  if (bad.length) problems.push(`${name}: ${bad.join('; ')}`);
  D.hud(false);
  await S.shot(`arcade_land_${name}`);
  D.hud(true);
}

try {
  // 1. M05 at cp_alley.
  await D.startMission('M05', { checkpoint: 1 });
  await until('M05 at cp_alley', () => { const m = D.mission('state'); return m.id === 'M05' && m.status === 'running' && m.checkpoint === 'cp_alley'; }, 20, 90000);
  await look('m05');
  results.m05.checkpoint = D.mission('state').checkpoint;
  D.mission('abandon');

  // 2. From the arcade (shotengai) through the alley mouth.
  await D.loadRegion('shotengai', VARIANT);
  await until('the arcade', () => D.state().region === 'shotengai' && player() && player().grounded, 15, 60000);
  if (!D.region('travel', { via: 'alley_mouth', style: 'pass' })) problems.push('shotengai: no alley_mouth trip');
  await look('shotengai');

  // 3. From the parlour (pachinko) through the back exit.
  await D.loadRegion('pachinko', VARIANT);
  await until('the parlour', () => D.state().region === 'pachinko' && player() && player().grounded, 15, 60000);
  if (!D.region('travel', { via: 'back_exit', style: 'pass' })) problems.push('pachinko: no back_exit trip');
  await look('pachinko');

  if (problems.length && !REPORT) return { ok: false, reason: problems.join(' | '), results, log };
  return { ok: true, results, problems, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), results, log };
}
