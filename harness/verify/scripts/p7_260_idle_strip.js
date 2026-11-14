// P7-260 (from the P7-254 verifier: the body breath was a 1.8 mm back rise and a 1 mm flank swell, invisible at 1x): Haru
// stands idle on the move course and the follow camera (the game camera: cameraPlace, a three quarter view from behind his
// side, no shot camera) frames him at the Near and the Far Camera distance (P7-237). Page side, lockstep (scenario
// camera_far, after camera_settings.js and camera_corner_turn.js).
//   - 4 s of sim per distance, every step: the back's height (`ratPoints.back`), the flanks' swell (`idleLife.breath`) and
//     the head's height (`ratPoints.head`) and pitch against the facing (`idleLife.head`, deg): the back rise, flank swell
//     and head movement in mm and the head pitch range are logged;
//   - 6 shots per distance, alternating the bottom and the top of a breath: p7_260_idle_<near|far>_<n>.
// Draws the sheet p7_237_sheet: the Far corner turn rows (p7_237_far_<case>_<n>, camera_corner_turn.js) and the idle rows
// (whole frame, and cropped round the rat so the breath reads). FAILS only on a broken run (no breath at all, no samples).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const r3 = (v) => +v.toFixed(3);
const crops = {};
const out = {};
try {
  S.release();
  D.timeScale(1);
  for (const dist of ['near', 'far']) {
    S.progress(`idle ${dist}`);
    D.region('cameraSettings', { distance: dist });
    await D.loadRegion('move_course', { time: 'night', weather: 'clear' });
    await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 15);
    D.timeScale(1);
    D.hud(false);
    D.input('move', [0, 0]);
    const p = D.state().player;
    // The camera a little behind his left side (camera yaw facing - 2.2 rad), looking down a little.
    D.region('cameraPlace', { feet: p.pos, yaw: p.yaw, camYaw: p.yaw - 2.2, pitch: 0.3 });
    await S.waitSim(1.2);
    const back = [];
    const flank = [];
    const pitch = [];
    const head = [];
    let top = 0;
    const t0 = D.clock().t;
    while (D.clock().t - t0 < 4) {
      await S.frames(1);
      const il = D.region('idleLife');
      const rp = D.region('ratPoints');
      back.push(rp && rp.back ? rp.back[1] : 0);
      head.push(rp && rp.head ? rp.head[1] : 0);
      flank.push(il.breath);
      pitch.push(il.head[1]);
      top = Math.max(top, il.breath);
    }
    if (back.length < 60 || top <= 0) {
      log.push(`${dist}: ${back.length} samples, breath top ${top}`);
      return { ok: false, reason: `${dist}: no idle breath measured (${back.length} samples, flank top ${top})`, log };
    }
    const range = (x) => Math.max(...x) - Math.min(...x);
    out[dist] = { backMm: r3(range(back) * 1000), flankMm: r3(range(flank) * 1000), headPitchDeg: r3(range(pitch)), headMm: r3(range(head) * 1000), arm: r3(D.region('cameraInfo').length) };
    // Shots at the bottom and the top of the next breaths.
    for (let k = 1; k <= 6; k++) {
      const wantTop = k % 2 === 0;
      await S.until(`breath ${wantTop ? 'top' : 'bottom'}`, () => {
        const b = D.region('idleLife').breath;
        return wantTop ? b > 0.8 * top : b < 0.12 * top;
      }, 6);
      if (k === 1) {
        // The crop round the drawn rat (same aspect as the frame), from the first shot.
        const d = D.region('ratDrawn');
        if (d && d.visible) {
          const bh = (d.y1 - d.y0) / d.h;
          const bw = (d.x1 - d.x0) / d.w;
          const c = Math.min(1, Math.max(1.9 * bh, 1.15 * bw));
          const cx = (d.x0 + d.x1) / 2 / d.w;
          const cy = (d.y0 + d.y1) / 2 / d.h;
          crops[dist] = [Math.min(1 - c, Math.max(0, cx - c / 2)), Math.min(1 - c, Math.max(0, cy - c / 2)), c, c].map(r3);
          out[dist].frac = r3(d.frac);
        }
      }
      await S.shot(`p7_260_idle_${dist}_${k}`);
    }
    log.push(`${dist}: arm ${out[dist].arm} m, rat ${(100 * (out[dist].frac || 0)).toFixed(1)}% of the frame height; over 4 s the back rises ${out[dist].backMm} mm, the flanks swell ${out[dist].flankMm} mm, the head point moves ${out[dist].headMm} mm, head pitch range ${out[dist].headPitchDeg} deg`);
  }
  D.region('cameraSettings', { distance: 'near' });
  const corner = ['den', 'alley'].map((c) => ({ label: `${c} corner, Far`, sub: 'mouse turn, arm 0.85 m', shots: [1, 2, 3, 4, 5, 6].map((k) => `p7_237_far_${c}_${k}`) }));
  const idle = (dist, crop) => ({
    label: `idle, ${dist === 'near' ? 'Near' : 'Far'}${crop ? ' (crop)' : ''}`,
    sub: crop ? `back ${out[dist].backMm} mm, flank ${out[dist].flankMm} mm` : `P7-260 breath, game camera ${out[dist].arm} m`,
    shots: [1, 2, 3, 4, 5, 6].map((k) => `p7_260_idle_${dist}_${k}`),
    ...(crop && crops[dist] ? { crop: crops[dist] } : {}),
    ...(dist === 'near' && !crop ? { gap: true } : {}),
  });
  const rows = [...corner, idle('near', false), idle('near', true), idle('far', true)];
  const times = ['60 deg | out', '120 deg | in', '180 deg | out', '240 deg | in', '300 deg | out', '360 deg | in'];
  return {
    ok: true,
    log,
    summary: {
      idle: out,
      sheets: [{ name: 'p7_237_sheet', title: 'P7-237 Far camera in corners, P7-260 idle breath', subtitle: 'corner rows: every 60 deg of the turn; idle rows: breath bottom (out) and top (in)', times, tile: [256, 144], rows }],
    },
  };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('move', [0, 0]);
  S.release();
}
