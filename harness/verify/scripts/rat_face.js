// Rat face rig (P2-073). Page-side, run in rat_lab. Shoots every expression preset for Haru, Tetsu, Ginko, Kobu and Gonzo
// (face close-up and three quarter: rat_face_<variant>_<preset>_<view>), a blink and a double blink frame by frame
// (rat_face_blink_<n>, rat_face_double_<n>) and eye glances left, right and up within 30 degrees (pupils only) and far
// left and right (the head follows past 30 degrees): rat_face_glance_<dir>_<n>. `node harness/bin/facesheet.mjs` makes
// one sheet per rat from them. FAILS when an ear base pulls off the head in any preset, sleepy or a shut blink frame
// leaves a lid gap, a glance inside 30 degrees turns the head, or a far one does not.
// Timing (P2-122): region('face') poses the face at once; a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const shot = async (name) => {
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot(name);
};
const log = [];
const problems = [];
const SCALE = { haru: 1, tetsu: 1.1, ginko: 1, kobu: 0.62, gonzo: 1.55, dobu: 1.18 };
try {
  const presets = D.region('faceInfo')?.presets ?? D.region('face', {}).presets;
  const only = (window.__scriptData && window.__scriptData.variants) || ['haru', 'tetsu', 'ginko', 'kobu', 'gonzo'];
  for (const variant of only) {
    for (const preset of presets) {
      for (const view of ['face_close', 'face_three_quarter']) {
        const info = D.region('face', { variant, preset, view });
        if (view === 'face_close') {
          const gap = info.earGap;
          if (!(gap <= 0.0015 * (SCALE[variant] ?? 1) + 1e-6)) problems.push(`${variant} ${preset}: ear base ${(gap * 1000).toFixed(2)} mm off the head`);
          if (preset === 'sleepy' && !(info.shut[0] && info.shut[1])) problems.push(`${variant} sleepy: lids not shut (${info.lidU} / ${info.lidL})`);
          if (preset !== 'sleepy' && (info.shut[0] || info.shut[1])) problems.push(`${variant} ${preset}: eyes shut`);
        }
        await shot(`rat_face_${variant}_${preset}_${view}`);
      }
    }
    log.push(`${variant}: ${presets.length} presets shot`);
  }
  // Blink and double blink (Haru), frame by frame: closing, shut, opening.
  const bt = [0, 0.035, 0.06, 0.085, 0.13, 0.2];
  for (let i = 0; i < bt.length; i++) {
    const info = D.region('face', { variant: 'haru', preset: 'neutral', view: 'face_close', blink: 'single', t: bt[i] });
    if (i === 3 && !(info.shut[0] && info.shut[1])) problems.push(`blink: not shut at ${bt[i]} s (${info.lidU} / ${info.lidL}, blink ${info.blink})`);
    await shot(`rat_face_blink_${i + 1}`);
  }
  const dt = [0, 0.085, 0.2, 0.25, 0.355, 0.47];
  let shutFrames = 0;
  for (let i = 0; i < dt.length; i++) {
    const info = D.region('face', { variant: 'haru', preset: 'neutral', view: 'face_close', blink: 'double', t: dt[i] });
    if (info.shut[0] && info.shut[1]) shutFrames++;
    await shot(`rat_face_double_${i + 1}`);
  }
  if (shutFrames < 2) problems.push(`double blink: ${shutFrames} shut frames (want 2)`);
  // Glances: inside 30 degrees only the eyes move; past it the head follows (by the angle minus 30 degrees).
  const glances = { left: { yaw: 25 }, right: { yaw: -25 }, up: { pitch: 25 }, left_far: { yaw: 62 }, right_far: { yaw: -62 } };
  const gt = [0.02, 0.08, 0.2, 0.6];
  // The idle pose turns the head a little by itself: measure the glance against the same still with no glance.
  const base = D.region('face', { variant: 'haru', preset: 'neutral', view: 'face_front', t: gt[gt.length - 1] });
  for (const [dir, look] of Object.entries(glances)) {
    let last = null;
    const far = dir.endsWith('_far');
    for (let i = 0; i < gt.length; i++) {
      last = D.region('face', { variant: 'haru', preset: 'neutral', view: 'face_front', look, t: gt[i] });
      await shot(`rat_face_glance_${dir}_${i + 1}`);
    }
    // Inside 30 degrees: how far the head moved from the still with no glance; far: where the head points (about 32).
    const yaw = far ? Math.abs(last.headYawDeg) : Math.max(Math.abs(last.headYawDeg - base.headYawDeg), Math.abs(last.headPitchDeg - base.headPitchDeg));
    const moved = Math.max(...[0, 1].flatMap((k) => [Math.abs(last.gazeDeg[k].fwd - base.gazeDeg[k].fwd), Math.abs(last.gazeDeg[k].up - base.gazeDeg[k].up)]));
    log.push(`glance ${dir}: head turned ${yaw.toFixed(1)} deg, pupils moved ${moved.toFixed(1)} deg, gaze L ${JSON.stringify(last.gazeDeg[0])} R ${JSON.stringify(last.gazeDeg[1])}`);
    if (moved < 8) problems.push(`glance ${dir}: the pupils moved only ${moved.toFixed(1)} deg`);
    if (!far && yaw > 4) problems.push(`glance ${dir}: the head turned ${yaw.toFixed(1)} deg inside 30 degrees`);
    if (far && !(yaw > 20 && yaw < 42)) problems.push(`glance ${dir}: the head turned ${yaw.toFixed(1)} deg (want about 32)`);
  }
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
