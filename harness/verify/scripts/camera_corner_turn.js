// camera_corner_turn (P7-231, Anmol 2026-11-13: "when I'm at the corner or edges, it's hard to turn around because on the
// other side it's a wall. So my camera doesn't turn around"). The rat stands still in a corner, its back to it, and the
// player turns the camera a full 360 degrees with the REAL mouse (window.__realInput: a click takes the pointer lock, then
// Playwright mouse moves, the path a player's mouse or trackpad takes). Page side: the body of an async function; lockstep,
// exact sim holds of one step each (window.__sim), so every mouse move is applied on a known step.
// Cases: den (the west room's north west corner, the shrine dais 0.45 m east) and alley (the back alley's north west corner
// on the arcade's back landing, walls 7 to 10 m tall).
// Every step of the turn:
//   - the camera yaw follows the input: over every 0.1 s window the visible yaw turns at least half of what the mouse asked
//     (no stall over 0.1 s), and the whole turn comes to a full circle;
//   - the drawn rat (`ratDrawn`) is in frame (85% of its box or more) at 4 to 45% of the frame height;
//   - the camera is clear (`cameraInfo.clear`: free, the line to the rat free or dithered) and the rat is never hidden: when
//     both its head and back are behind something, the see-through fade is on and reaches 0.3 within 6 steps.
// After the turn the mouse lets go: 2 s later the yaw is within 0.3 rad of where the player left it (no swing back).
// Shots every 60 degrees: p7_231_after_<case>_<n> (p7_231_before_<case>_<n> with the negative control). The last step draws
// the sheet p7_231_sheet (before and after rows; run the negative control first for the before rows).
// Negative control NEZUMI_QUERY=camwallold=1: `region('cameraWallOld')` puts the old wall rules back; the check must FAIL.
// P7-237: with the page query `camdist=far` (scenario camera_far) the Camera distance setting is Far (0.85 m walk arm); the
// same checks, shots p7_237_far_<case>_<n>, no sheet here (camera_far's last script draws p7_237_sheet).
const D = window.__nezumi.debug;
const S = window.__sim;
const R = window.__realInput;
const NEG = /[?&]camwallold=1/.test(location.search);
const FAR = /[?&]camdist=far/.test(location.search);
const PREFIX = FAR ? 'p7_237_far' : NEG ? 'p7_231_before' : 'p7_231_after';
const log = [];
window.__scriptLog = log;
const problems = [];
const P = Math.PI;
const STEP = 1 / 60;
// 16 px a step at the default sensitivity (0.0022 rad a px): 2.1 rad/s, a full turn in about 3 s.
const DX = 16;
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r3) : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const CASES = [
  { name: 'den', region: ['den', { time: 'night', weather: 'rain' }], feet: [-2.88, 0, -1.88], facing: P / 4 },
  { name: 'alley', region: ['back_alley', { time: 'night', weather: 'rain' }], feet: [0.12, 0.2, -1.38], facing: P / 4 },
];
const W = window.innerWidth;
const H = window.innerHeight;
const CX = Math.round(W / 2);
const CY = Math.round(H / 2);
const gameRoot = document.getElementById('game-root');
const locked = () => document.pointerLockElement === gameRoot;
const sheetRows = [];
// The real mouse's x: Playwright keeps it between cases, so it only ever moves right (a jump back would turn the camera).
let mx = CX;

if (typeof R !== 'function') return { ok: false, reason: 'window.__realInput is missing', log };

/** One step's checks; `tag` names it in problems. */
function check(tag) {
  const d = D.region('ratDrawn');
  const c = D.region('cameraInfo') || {};
  const pts = D.region('ratPoints');
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const frac = d ? d.frac : 0;
  const onScreen = !!d && d.visible && d.x1 > 0 && d.x0 < d.w && d.y1 > 0 && d.y0 < d.h;
  const hidden = head.blocked && back.blocked;
  const bad = [];
  // In frame: at least 85% of the drawn box's height and width inside the frame (a rat cut by the bottom edge is out).
  const share = d ? Math.min((Math.min(d.y1, d.h) - Math.max(d.y0, 0)) / Math.max(1e-6, d.y1 - d.y0), (Math.min(d.x1, d.w) - Math.max(d.x0, 0)) / Math.max(1e-6, d.x1 - d.x0)) : 0;
  if (!onScreen) bad.push(`the rat is off screen (${JSON.stringify(r3(d ? [d.x0, d.y0, d.x1, d.y1] : null))})`);
  else if (share < 0.85) bad.push(`only ${(share * 100).toFixed(0)}% of the drawn rat is in frame (box ${JSON.stringify(r3([d.x0, d.y0, d.x1, d.y1]))})`);
  else if (frac < 0.04 || frac > 0.45) bad.push(`the drawn rat is ${(frac * 100).toFixed(1)}% of the frame height (want 4 to 45%)`);
  if (c.clear !== true) bad.push(`camera not clear (inside ${c.inside}, line ${c.lineBlocked}, through ${c.through})`);
  for (const b of bad) if (problems.length < 40) problems.push(`${tag}: ${b} [cam yaw ${r3(c.camYaw)} arm ${r3(c.length)} lift ${r3(c.lift)} pull ${JSON.stringify(c.wallPull)}]`);
  return { frac, hidden, dither: c.dither, ditherOn: c.ditherOn, c };
}

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  D.ui('setting', { path: 'camera.sensitivity', value: 1 });
  D.ui('setting', { path: 'camera.invertX', value: false });
  D.region('cameraSettings', { distance: FAR ? 'far' : 'near' });
  if (NEG) D.region('cameraWallOld', { on: true });
  for (const cs of CASES) {
    S.progress(`case ${cs.name}`);
    S.release();
    await D.loadRegion(cs.region[0], cs.region[1]);
    await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 15);
    D.timeScale(1);
    D.hud(false);
    D.input('move', [0, 0]);
    D.region('cameraPlace', { feet: cs.feet, yaw: cs.facing, pitch: 0.16 });
    await S.waitSim(1.5);
    // The pointer lock: a real click on the game (up to 3 tries; Chrome refuses a lock for a moment after a release).
    for (let i = 0; i < 3 && !locked(); i++) {
      await R('click', CX, CY);
      await S.until('the pointer lock', locked, 2, { wallMs: 1500 }).catch(() => null);
    }
    if (!locked()) {
      problems.push(`${cs.name}: no pointer lock after 3 real clicks`);
      continue;
    }
    await S.waitSim(0.3);
    const p0 = D.state().player.pos;
    const t0 = S.hold().t;
    const c0 = D.region('cameraInfo');
    let inX = c0.lookIn.x;
    let inYaw = 0;
    let camAcc = 0;
    let lastCam = c0.camYaw;
    const inHist = [0];
    const camHist = [0];
    let lowRun = 0;
    let worstLow = 0;
    let hiddenSteps = 0;
    let pullSteps = 0;
    let worstFrac = [1, 0];
    let stall = null;
    const shots = [];
    // P7-237: the view's pitch (rad, down negative) at every shot and the steepest of the turn (logged, not judged).
    const views = [];
    let steep = 0;
    const n = Math.ceil((2 * P) / (DX * 0.0022)) + 6;
    for (let i = 1; i <= n; i++) {
      mx += DX;
      await R('move', mx, CY, 1);
      await S.holdAt(t0 + i * STEP);
      const tag = `${cs.name} turn ${(i * STEP).toFixed(2)} s`;
      const rec = check(tag);
      const c = rec.c;
      // The mouse's yaw this step (look x right turns the yaw down at sensitivity 1).
      inYaw += -(c.lookIn.x - inX);
      inX = c.lookIn.x;
      camAcc += wrap(c.camYaw - lastCam);
      lastCam = c.camYaw;
      inHist.push(inYaw);
      camHist.push(camAcc);
      if (rec.hidden) hiddenSteps++;
      if (c.wallPull && c.wallPull.on) pullSteps++;
      worstFrac = [Math.min(worstFrac[0], rec.frac), Math.max(worstFrac[1], rec.frac)];
      const vp = Array.isArray(c.dir) ? Math.asin(Math.max(-1, Math.min(1, c.dir[1]))) : 0;
      steep = Math.min(steep, vp);
      lowRun = rec.hidden && !(rec.dither >= 0.3) ? lowRun + 1 : 0;
      worstLow = Math.max(worstLow, lowRun);
      // A 0.1 s window (6 steps): the visible yaw turned at least half of the input (the smoothing lags 45 ms at most).
      if (i > 12) {
        const want = Math.abs(inHist[i] - inHist[i - 6]);
        const got = Math.abs(camHist[i] - camHist[i - 6]);
        if (want > 0.02 && got < 0.5 * want && !stall) stall = `${tag}: the yaw turned ${got.toFixed(3)} rad in 0.1 s for ${want.toFixed(3)} rad of mouse`;
      }
      if (i % 30 === 0 && shots.length < 6) {
        const name = `${PREFIX}_${cs.name}_${shots.length + 1}`;
        shots.push(name);
        views.push([+vp.toFixed(2), r3(c.length), r3(c.lift)]);
        await S.shot(name);
      }
    }
    if (stall) problems.push(stall);
    if (worstLow > 6) problems.push(`${cs.name}: the rat was hidden for ${worstLow} steps before the fade reached 0.3`);
    if (Math.abs(inYaw) < 2 * P - 0.05) problems.push(`${cs.name}: the mouse gave only ${inYaw.toFixed(2)} rad of yaw (a harness problem: want a full turn)`);
    if (Math.abs(camAcc) < 2 * P - 0.3) problems.push(`${cs.name}: the camera turned ${camAcc.toFixed(2)} rad for ${inYaw.toFixed(2)} rad of mouse (want a full circle)`);
    const moved = Math.hypot(D.state().player.pos[0] - p0[0], D.state().player.pos[2] - p0[2]);
    log.push(`${cs.name}: ${n} steps, mouse ${inYaw.toFixed(2)} rad, camera ${camAcc.toFixed(2)} rad, rat frac ${r3(worstFrac)}, ${hiddenSteps} steps hidden (fade on), wall pull on ${pullSteps} steps, rat moved ${moved.toFixed(3)} m, view pitch, arm and lift at the shots ${JSON.stringify(views)} (steepest ${steep.toFixed(2)}), shots ${shots.join(' ')}`);
    // Let go: the yaw stays where the player put it.
    const yLet = D.region('cameraInfo').camYaw;
    let drift = 0;
    for (let k = 1; k <= 20; k++) {
      await S.holdAt(t0 + n * STEP + k * 0.1);
      const rec = check(`${cs.name} after ${(k * 0.1).toFixed(1)} s`);
      drift = Math.max(drift, Math.abs(wrap(rec.c.camYaw - yLet)));
    }
    if (drift > 0.3) problems.push(`${cs.name}: 2 s after the turn the camera swung ${drift.toFixed(2)} rad away from where the player left it`);
    log.push(`${cs.name}: after the turn the yaw moved at most ${drift.toFixed(3)} rad in 2 s; end ${JSON.stringify(r3([D.region('cameraInfo').camYaw, D.region('cameraInfo').length]))}`);
    sheetRows.push({ name: cs.name, shots });
    S.release();
  }
  const ok = problems.length === 0;
  const times = ['60', '120', '180', '240', '300', '360'].map((d) => `${d} deg`);
  const rows = [];
  for (const cs of CASES) {
    rows.push({ label: `${cs.name} before`, sub: 'old wall rules', shots: [1, 2, 3, 4, 5, 6].map((k) => `p7_231_before_${cs.name}_${k}`) });
    rows.push({ label: `${cs.name} after`, sub: 'pull in, rat kept in frame', shots: [1, 2, 3, 4, 5, 6].map((k) => `p7_231_after_${cs.name}_${k}`) });
  }
  const summary = NEG ? {} : FAR ? { sheets: [] } : { sheets: [{ name: 'p7_231_sheet', title: 'P7-231 corner turn: a full mouse turn with the rat backed into a corner', subtitle: 'shots every 60 degrees of the turn', times, tile: [210, 118], rows }] };
  return { ok, reason: problems.slice(0, 6).join('; '), log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('move', [0, 0]);
  if (NEG) D.region('cameraWallOld', { on: false });
  S.release();
  D.timeScale(1);
}
