// camera_m01_jump (P2-136): the follow camera at a full jump's apex beside Haru's nest at the M01 start.
// The P2-129 verifier (lane 2, before P2-105 and P2-132) read "the camera drops to floor level at the peak" from a shot of
// the rat's belly at the top of the frame. On main the camera height does not move in the jump (TECH "Vertical deadzone":
// a full jump moves neither the camera height nor the view pitch); the rat's feet rise 0.49 m, above the 0.30 to 0.37 m
// follow camera, so the apex is seen from slightly below. This guards both readings, on Snappy and Weighty:
//   - the camera height (cameraInfo.pos y) never drops below 60% of its height on the last frame before take off;
//   - the drawn rat (`ratDrawn`, posed fur and eyes) is fully inside the 1280 x 720 frame every frame from the take off on,
//     and its tail tip in every air frame (the curled tip left the top edge by 4 px before CAMERA.guard.tailEdge; once
//     landed the tail trails back under the frame, as on any walk);
//   - the camera is clear of geometry every frame.
// Moves through debug.input only (startMission and movePreset are setup). Lockstep, one sim step per check. No sleeps.
// Shots camjump_m01_<preset>_<pre|rise|apex|fall|land>.png
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const STEP = 1 / 60;
const JUMP_AT = 0.45;
const RELEASE_AT = 0.75; // held 0.3 s: a full jump
const END = 1.4;
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const b of ['jump', 'sprint', 'sneak']) D.input(b, false);
};
const W = window.innerWidth;
const H = window.innerHeight;

try {
  for (const preset of ['snappy', 'weighty']) {
    S.release();
    clearInput();
    D.mission('resetSave');
    await D.startMission('M01');
    await S.until('M01 running', () => D.mission('state').status === 'running', 20);
    D.region('movePreset', { name: preset });
    await S.waitSim(1);
    const start = D.state().player.pos;
    const t0 = S.hold().t;
    let preY = null;
    let minY = Infinity;
    let minYAt = 0;
    let apexFeet = -Infinity;
    let apexAt = 0;
    let tookOff = false;
    let worstTop = Infinity;
    let worstBottom = -Infinity;
    let worstSide = Infinity;
    let tailTop = Infinity;
    let frames = 0;
    let lastAir = false;
    let landed = false;
    const shots = new Set();
    const shoot = async (name) => {
      if (shots.has(name)) return;
      shots.add(name);
      await S.frames(2);
      await window.__shot(`camjump_m01_${preset}_${name}`);
    };
    for (let t = STEP; t <= END + 1e-6; t += STEP) {
      await S.holdAt(t0 + t);
      if (t < STEP * 1.5) D.input('move', [0, 1]);
      if (Math.abs(t - JUMP_AT) < STEP / 2) D.input('jump', true);
      if (Math.abs(t - RELEASE_AT) < STEP / 2) D.input('jump', false);
      const p = D.state().player;
      const c = D.region('cameraInfo');
      const r = D.region('ratDrawn');
      const air = !p.grounded;
      if (!tookOff && !air) preY = c.pos[1];
      if (air) tookOff = true;
      if (tookOff) {
        frames++;
        if (c.pos[1] < minY) {
          minY = c.pos[1];
          minYAt = t;
        }
        if (p.pos[1] > apexFeet) {
          apexFeet = p.pos[1];
          apexAt = t;
        }
        worstTop = Math.min(worstTop, r.y0);
        worstBottom = Math.max(worstBottom, r.y1);
        worstSide = Math.min(worstSide, r.x0, W - r.x1);
        if (r.tail && air) {
          tailTop = Math.min(tailTop, r.tail[1]);
          if (r.tail[1] < 0 || r.tail[1] > H || r.tail[0] < 0 || r.tail[0] > W) problems.push(`${preset} t=${t.toFixed(3)}: tail tip off screen ${JSON.stringify(r.tail)}`);
        }
        if (r.y0 < 0 || r.y1 > H || r.x0 < 0 || r.x1 > W) problems.push(`${preset} t=${t.toFixed(3)}: rat leaves the frame ${JSON.stringify([r.x0, r.y0, r.x1, r.y1])}`);
        if (preY !== null && c.pos[1] < 0.6 * preY) problems.push(`${preset} t=${t.toFixed(3)}: camera height ${c.pos[1].toFixed(3)} under 60% of ${preY.toFixed(3)}`);
        if (!c.clear) problems.push(`${preset} t=${t.toFixed(3)}: camera not clear`);
      }
      if (Math.round(t * 60) % 3 === 0) {
        log.push(`${preset} t=${t.toFixed(2)} feetY=${p.pos[1].toFixed(3)} air=${air} camY=${c.pos[1].toFixed(3)} pitch=${c.pitch.toFixed(3)} arm=${c.length.toFixed(3)} fov=${c.fov.toFixed(1)} rat=[${r.x0 | 0},${r.y0 | 0},${r.x1 | 0},${r.y1 | 0}] tail=${r.tail ? r.tail.join(',') : '-'}`);
      }
      if (t >= 0.4 - 1e-6 && !tookOff) await shoot('pre');
      if (air && p.pos[1] > 0.2 && !shots.has('apex')) await shoot('rise');
      if (air && apexFeet > 0.45 && p.pos[1] < apexFeet - 0.002 && !shots.has('apex')) await shoot('apex');
      if (air && shots.has('apex') && p.pos[1] < 0.25) await shoot('fall');
      if (lastAir && !air) landed = true;
      if (landed && !shots.has('land')) await shoot('land');
      lastAir = air;
    }
    clearInput();
    S.release();
    if (!tookOff) problems.push(`${preset}: the rat never left the ground`);
    if (apexFeet < 0.42) problems.push(`${preset}: apex ${apexFeet.toFixed(3)} m, not a full jump`);
    if (!landed) problems.push(`${preset}: the rat did not land within ${END} s`);
    const startD = Math.hypot(start[0] - -2.1, start[2] - 1.0);
    log.push(`${preset}: start feet ${start.map((v) => v.toFixed(3)).join(',')} (${startD.toFixed(2)} m from Haru's spawn beside the nest); camera height before take off ${preY.toFixed(3)} m, lowest in the air ${minY.toFixed(3)} m at t ${minYAt.toFixed(2)} (ratio ${(minY / preY).toFixed(3)}, floor 0.6); apex feet ${apexFeet.toFixed(3)} m at t ${apexAt.toFixed(2)}; drawn rat from take off: top ${worstTop.toFixed(1)} px, bottom ${worstBottom.toFixed(1)} of ${H}, side margin ${worstSide.toFixed(1)} of ${W}; tail tip top ${tailTop.toFixed(1)} px; ${frames} air frames checked`);
  }
  return problems.length ? { ok: false, reason: problems.slice(0, 6).join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String((e && e.stack) || e), log };
} finally {
  S.release();
  clearInput();
}
