// camera_chest (P2-157): the follow camera at the den drawer chest squeeze, entered with the camera turned off the heading.
// The P2-154 verifier saw the camera go inside the chest (frames of chest interior and floor, no rat) when the rat walked
// into the slot from the east with the play camera about 1 rad off its heading; head on was fine.
// Weighty (the default). For each camera yaw offset in `offsets` (rad, relative to the heading) and both mouths, the rat is
// put 0.3 m outside the mouth facing the slot (`cameraPlace` with `camYaw`, setup only), then walks through the slot with
// debug.input only (steered at a point past the far mouth every frame) until it is 0.35 m out the other side, then stands
// for 0.3 s. Every rendered frame (lockstep): `cameraInfo.clear` (camera sphere free, line free or dithered beyond it), the
// camera's near plane not cutting into a drawn mesh (`nearCut`: the drawers stick out past the colliders), the drawn rat on screen at 3 to
// 60% of the frame height, and the rat seen (`cameraSees` head or back free) or the see-through dither on (it must reach
// 0.3 within 6 frames of the first hidden frame). The camera arm never changes more than 0.1 m in 50 ms (no snaps).
// Then the same at a sprint for `sprintOffsets`. Shots camchest_<mouth>[_sprint]_<m|p><offset x10>_<n> every 0.3 s from the
// start (8 a run), contact sheets sheet_camchest_<mouth> (`summary.sheets`).
// Config: window.__camChest = { prefix, offsets, mouths, sprint, sprintOffsets, shotEvery, maxShots, verbose }.
// Timing (P2-093): sim time and frames (window.__sim). No sleeps. P5-110: each run marks progress (`S.progress`) and the log is
// published as window.__scriptLog, so under load the step budget runs on while runs finish (132 s alone, 300 s+ loaded).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const problems = [];
const cfg = Object.assign({ prefix: 'camchest', offsets: [-1.2, -0.8, -0.4, 0, 0.4, 0.8, 1.2], mouths: ['east', 'west'], sprint: false, sprintOffsets: [-1.0, 1.0], shotEvery: 0.3, maxShots: 8 }, window.__camChest || {});
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r3) : v);
const clearInput = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
// The chest (den layout CHEST): x -1.0 to -0.7, z 0.7 to 2.0, 0.474 m tall; slot at z 1.285, 9 cm tall, 12 cm wide. The
// drawn drawers slide out up to 2.3 cm past the collider faces, so the collider check alone (`clear`) misses a camera in a
// drawer: `cameraInfo.nearCut` (a drawn triangle within 1.5 near planes of the camera) catches the view cutting into one
// (not while the see-through dither is up: its cone covers the near plane).
const CH = { x0: -1.0, x1: -0.7, gz: 1.285 };
const MOUTHS = {
  east: { from: [-0.4, 0, CH.gz], to: [-1.5, 0, CH.gz], dir: -1, exitX: -1.0 - 0.35 },
  west: { from: [-1.3, 0, CH.gz], to: [-0.2, 0, CH.gz], dir: 1, exitX: -0.7 + 0.35 },
};

function check(tag) {
  const d = D.region('ratDrawn');
  const c = D.region('cameraInfo') || {};
  const pts = D.region('ratPoints');
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const frac = d ? d.frac : 0;
  const onScreen = !!d && d.visible && d.x1 > 0 && d.x0 < d.w && d.y1 > 0 && d.y0 < d.h;
  const hidden = head.blocked && back.blocked;
  // A near cut with the see-through dither up is screen-doored away (the cone covers the near plane): only an undithered one shows.
  const inBox = !!c.nearCut && !(c.ditherOn && c.dither >= 0.3);
  const rec = { tag, rat: r3(D.state().player.pos), mode: D.state().player.mode, cam: r3(c.pos), arm: r3(c.length), desired: r3(c.desired), lift: r3(c.lift), camYaw: r3(c.camYaw), through: c.through, tunnel: r3(c.tunnel), frac: r3(frac), hidden, dither: c.dither, ditherOn: c.ditherOn, clear: c.clear, inBox, by: head.by || back.by };
  const bad = [];
  if (!onScreen) bad.push(`the rat is off screen`);
  else if (frac < 0.03 || frac > 0.6) bad.push(`the drawn rat is ${(frac * 100).toFixed(1)}% of the frame height (want 3 to 60%)`);
  if (c.clear !== true) bad.push(`camera not clear (inside ${c.inside}, line ${c.lineBlocked})`);
  if (inBox) bad.push(`the camera cuts into a drawn mesh (${c.nearCut}) at ${JSON.stringify(r3(c.pos))}`);
  if (hidden && !c.ditherOn) bad.push(`the rat is hidden behind ${head.by} and the dither is off`);
  rec.bad = bad;
  return rec;
}

async function run(mouth, off, sprint) {
  const M = MOUTHS[mouth];
  S.progress(`${mouth}${sprint ? ' sprint' : ''} ${off}`);
  const name = `${mouth}${sprint ? ' sprint' : ''} ${off >= 0 ? '+' : ''}${off.toFixed(1)}`;
  const tagName = `${cfg.prefix}_${mouth}${sprint ? '_sprint' : ''}_${off < 0 ? 'm' : 'p'}${Math.round(Math.abs(off) * 10)}`;
  clearInput();
  const yaw = M.dir < 0 ? -Math.PI / 2 : Math.PI / 2;
  D.region('cameraPlace', { feet: M.from, yaw, pitch: 0.16, camYaw: yaw + off });
  await S.waitSim(0.3);
  D.input('sprint', !!sprint);
  const t0 = D.clock().t;
  let n = 0;
  let lowRun = 0;
  let worstLow = 0;
  let firstBad = null;
  let badFrames = 0;
  const arms = [];
  let worstArm = 0;
  let worstArmAt = null;
  let lastShot = -1;
  let shotN = 0;
  let squeezed = false;
  const frames = [];
  let stillUntil = null;
  for (;;) {
    const t = D.clock().t - t0;
    if (t > 8) {
      problems.push(`${name}: never got through the slot (at ${JSON.stringify(r3(D.state().player.pos))}, mode ${D.state().player.mode})`);
      break;
    }
    const p = D.state().player.pos;
    const past = M.dir < 0 ? p[0] < M.exitX : p[0] > M.exitX;
    if (past && stillUntil === null) {
      clearInput();
      stillUntil = t + 0.3;
    }
    if (stillUntil !== null && t >= stillUntil) break;
    if (stillUntil === null) {
      // Steer at the slot line: a point 0.25 m further along it, so the rat lines up with the mouth.
      const ax = p[0] + M.dir * 0.25;
      const az = CH.gz;
      const yawRef = D.region('cameraYaw');
      const dx = ax - p[0];
      const dz = az - p[2];
      const len = Math.hypot(dx, dz) || 1;
      const fwd = [Math.sin(yawRef), Math.cos(yawRef)];
      const right = [-Math.cos(yawRef), Math.sin(yawRef)];
      D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
    }
    await S.frames(1);
    const tt = D.clock().t - t0;
    const rec = check(`${name} ${tt.toFixed(2)} s`);
    n++;
    if (rec.mode === 'squeeze') squeezed = true;
    if (rec.bad.length) {
      badFrames++;
      if (!firstBad) firstBad = rec;
    }
    lowRun = rec.hidden && !(rec.dither >= 0.3) ? lowRun + 1 : 0;
    worstLow = Math.max(worstLow, lowRun);
    if (typeof rec.arm === 'number') {
      const now = D.clock().t;
      arms.push([now, rec.arm]);
      for (const [ta, a] of arms) {
        if (now - ta > 0.05 + 1e-6) continue;
        const dd = Math.abs(rec.arm - a);
        if (dd > worstArm) {
          worstArm = dd;
          worstArmAt = +tt.toFixed(3);
        }
      }
      while (arms.length && now - arms[0][0] > 0.05 + 1e-6) arms.shift();
    }
    frames.push(`${tt.toFixed(2)}:${rec.mode[0]} x${rec.rat[0]} arm${rec.arm}/${rec.desired} l${rec.lift} y${rec.camYaw} cam${JSON.stringify(rec.cam)} th${rec.through ? 1 : 0} tu${rec.tunnel} f${rec.frac}${rec.hidden ? ' H' : ''}${rec.bad.length ? ' BAD' : ''}`);
    // Shots from the mouth on (the rat within 0.25 m of the chest face) until it is out.
    const nearMouth = rec.rat[0] > CH.x0 - 0.3 && rec.rat[0] < CH.x1 + 0.3;
    if (cfg.shotEvery > 0 && shotN < (cfg.maxShots || 99) && (nearMouth || cfg.shotAll) && tt - lastShot >= cfg.shotEvery - 1e-6) {
      lastShot = tt;
      await S.shot(`${tagName}_${String(shotN++).padStart(2, '0')}`);
    }
  }
  clearInput();
  if (!squeezed) problems.push(`${name}: the rat never went into squeeze mode`);
  if (firstBad) problems.push(`${name}: ${badFrames} bad frames, first at ${firstBad.tag}: ${firstBad.bad.join(', ')} (${JSON.stringify(firstBad)})`);
  if (worstLow > 6) problems.push(`${name}: the rat was hidden for ${worstLow} frames before the dither reached 0.3`);
  if (worstArm > 0.1 + 1e-6) problems.push(`${name}: the camera arm changed ${worstArm.toFixed(3)} m in 50 ms at ${worstArmAt} s (limit 0.1 m)`);
  log.push(`${name}: ${n} frames, ${badFrames} bad, largest arm change in 50 ms ${worstArm.toFixed(3)} m at ${worstArmAt} s, shots ${shotN}`);
  if (firstBad || cfg.verbose) log.push(`  ${frames.filter((_, k) => k % (cfg.every || 3) === 0).join(' | ')}`);
  return { tagName, shotN };
}

try {
  if (D.state().region !== 'den') await D.loadRegion('den', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  if (D.region('movePreset', { name: 'weighty' }).name !== 'weighty') throw new Error('preset weighty did not switch');
  S.progress('den ready');
  D.hud(false);
  const sheets = [];
  for (const mouth of cfg.mouths) {
    const rows = [];
    const runs = [...cfg.offsets.map((o) => [o, !!cfg.sprint]), ...(cfg.sprint ? [] : (cfg.sprintOffsets || []).map((o) => [o, true]))];
    for (const [off, sprint] of runs) {
      const r = await run(mouth, off, sprint);
      rows.push({ label: `${sprint ? 'sprint ' : ''}${off >= 0 ? '+' : ''}${off.toFixed(1)} rad`, shots: Array.from({ length: r.shotN }, (_, k) => `${r.tagName}_${String(k).padStart(2, '0')}`) });
    }
    sheets.push({ name: `sheet_${cfg.prefix}_${mouth}`, title: `Den chest squeeze from the ${mouth}, Weighty, camera yaw offsets`, times: Array.from({ length: cfg.maxShots || 8 }, (_, k) => `${(k * cfg.shotEvery).toFixed(2)} s`), rows });
  }
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log, summary: { sheets } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  clearInput();
}
