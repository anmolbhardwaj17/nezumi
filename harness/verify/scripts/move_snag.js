// P2-089: the rat runs head on into thin obstacles and slides round them. Page-side: the body of an async function.
// On the move_course snag lane (layout.ts SNAG) the rat starts 0.9 m west of each obstacle, facing it, and runs east at a
// walk and at a sprint on every preset (Weighty, Balanced, Snappy). Input only through debug.input, steered every frame at
// a point 0.6 m past the obstacle on the lane line (so the approach is square on). Each fixed step is read with the read
// only moveMetrics probe. Numbers per run: `contact` (the first step the body is within 4 mm of the obstacle's face),
// `past` (the first step the feet are past its far face), slide = past - contact (FAILS over 0.3 s or never past), the
// biggest sideways shift, and the steps under half the approach speed. Frames (game follow camera, HUD hidden, Weighty
// walk into the shelf leg and the table leg): snag_<id>_<n>.png at 0, 0.1, 0.2 and 0.4 s after contact.
// respawn, movePreset and timeScale are setup; simHold pauses on exact steps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const hold = S.hold;
const holdAt = S.holdAt;
const release = S.release;
const SLIDE_MAX = 0.3;
const RAT_R = 0.03;
const f3 = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n));
const clear = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const camYaw = () => D.region('cameraYaw');
const steer = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};

const info = D.region('courseInfo');
const SNAG = info && info.numbers && info.numbers.SNAG;
if (!SNAG) return { ok: false, reason: 'move_course courseInfo has no SNAG lane', log };

async function run(preset, it, sprint, shots) {
  release();
  clear();
  D.timeScale(1);
  const anchor = `s_${it.id}`;
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  await holdAt(hold().t + 0.05);
  D.respawn(anchor);
  await holdAt(hold().t + 0.4);
  release();
  D.timeScale(0.5);
  const face = it.x - it.half - RAT_R;
  const far = it.x + it.half;
  const t0 = S.clock().t;
  D.region('moveMetrics', { start: true });
  D.input('sprint', sprint);
  let tContact = null;
  let shot = 0;
  const shotAt = [0, 0.1, 0.2, 0.4];
  for (;;) {
    const p = D.state().player.pos;
    const now = S.clock().t;
    if (tContact === null && p[0] >= face - 0.004) tContact = now;
    if (shots && tContact !== null && shot < shotAt.length && now - tContact >= shotAt[shot]) {
      await S.shot(`snag_${it.id}_${shot + 1}`);
      shot++;
    }
    if (p[0] > far + 0.05 && (!shots || shot >= shotAt.length)) break;
    if (now - t0 > 3) break;
    steer(it.x + 0.6 - p[0], SNAG.z - p[2]);
    await S.frames(1);
  }
  const r = D.region('moveMetrics', { stop: true });
  clear();
  const samples = r.samples;
  const iC = samples.findIndex((s) => s.feet[0] >= face - 0.004);
  const iP = samples.findIndex((s) => s.feet[0] >= far);
  const approach = iC > 3 ? samples[iC - 2].speed : null;
  let side = 0;
  let slow = 0;
  for (let i = Math.max(0, iC); i >= 0 && i < samples.length && (iP < 0 || i <= iP); i++) {
    side = Math.max(side, Math.abs(samples[i].feet[2] - SNAG.z));
    if (approach && samples[i].vel[0] < approach * 0.5) slow++;
  }
  const slide = iC >= 0 && iP >= 0 ? samples[iP].t - samples[iC].t : null;
  return { preset, id: it.id, gait: sprint ? 'sprint' : 'walk', approach, slide, side, slow, contact: iC >= 0, end: samples.length ? samples[samples.length - 1].feet : null };
}

const results = [];
const presets = ['weighty', 'balanced', 'snappy'];
try {
  for (const preset of presets) {
    D.region('movePreset', { name: preset });
    for (const it of SNAG.items) {
      for (const sprint of [false, true]) {
        const shots = preset === 'weighty' && !sprint && it.id !== 'snag_post';
        const r = await run(preset, it, sprint, shots);
        results.push(r);
        note(`${r.preset} ${r.id} ${r.gait}: approach ${f3(r.approach)} m/s, slide past in ${f3(r.slide)} s, sideways ${f3(r.side)} m, ${r.slow} steps under half speed`);
      }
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
const bad = [];
for (const r of results) {
  const tag = `${r.preset} ${r.id} ${r.gait}`;
  if (!r.contact) bad.push(`${tag}: never reached the obstacle (end ${JSON.stringify(r.end)})`);
  else if (r.slide === null) bad.push(`${tag}: stuck, never past (end ${JSON.stringify(r.end && r.end.map((n) => +n.toFixed(3)))})`);
  else if (r.slide > SLIDE_MAX) bad.push(`${tag}: slide past took ${f3(r.slide)} s (limit ${SLIDE_MAX})`);
}
return bad.length ? { ok: false, reason: bad.join('; '), log, data: { results } } : { ok: true, log, data: { results } };
