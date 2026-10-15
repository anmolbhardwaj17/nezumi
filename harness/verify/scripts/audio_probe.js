// P2B-011 audio_probe, part 2 (after a real key press): the probe's contract in four regions, footsteps and a pickup in
// the log, the master meter above -90 dBFS while the rat walks and under -80 dBFS at master volume 0.
// Rules (VERIFY.md autopilot): the rat moves only through debug.input; the one debug helper is region('debugItem'), which
// lays a small carryable item in the den for the real interact button to pick up. Waits are sim time (window.__sim).
// Negative control: NEZUMI_MUTE=1 (URL mute=1, master bus gain 0) must fail the "above -90 dBFS" check.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const player = () => D.state().player;
const r1 = (n) => Math.round(n * 10) / 10;
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const has = (o, keys) => o && typeof o === 'object' && keys.every((k) => k in o);

// Every documented field of audio('state') (VERIFY.md "Debug API contract", audio).
function checkState(s, where) {
  if (!has(s, ['context', 'listener', 'loops', 'oneShots', 'reverb', 'music', 'meter'])) return `${where}: state lacks fields: ${JSON.stringify(Object.keys(s || {}))}`;
  if (!has(s.context, ['state', 'created', 'sampleRate', 'time'])) return `${where}: context fields ${JSON.stringify(s.context)}`;
  if (!isVec3(s.listener.pos) || !isVec3(s.listener.forward) || !isVec3(s.listener.up)) return `${where}: listener ${JSON.stringify(s.listener)}`;
  if (!Array.isArray(s.loops) || !s.loops.every((l) => has(l, ['id', 'gain', 'pan', 'distance', 'occlusion', 'send']))) return `${where}: loops ${JSON.stringify(s.loops)}`;
  if (!Array.isArray(s.oneShots) || !s.oneShots.every((o) => has(o, ['id', 't', 'gain', 'pos']))) return `${where}: oneShots ${JSON.stringify(s.oneShots.slice(0, 3))}`;
  if (!has(s.reverb, ['space', 'wet', 'decay'])) return `${where}: reverb ${JSON.stringify(s.reverb)}`;
  if (!has(s.music, ['track', 'layers']) || !Array.isArray(s.music.layers)) return `${where}: music ${JSON.stringify(s.music)}`;
  if (!has(s.meter, ['rmsDb', 'peakDb'])) return `${where}: meter ${JSON.stringify(s.meter)}`;
  return null;
}

// Move input is camera relative.
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};

try {
  // 1. The key press before this script was the first user gesture: the context is made in the next idle moment and runs
  //    (the harness launches Chromium with --autoplay-policy=no-user-gesture-required).
  if (!navigator.userActivation || !navigator.userActivation.hasBeenActive) return fail('no user gesture registered from the key press');
  let st = null;
  for (let i = 0; i < 600; i++) {
    st = D.audio('state');
    if (st.context.created && st.context.state === 'running') break;
    await D.frames(1);
  }
  if (!st.context.created) return fail('no AudioContext 600 frames after the first gesture');
  if (st.context.state !== 'running') return fail(`the AudioContext is ${st.context.state}, not running, with the autoplay flag`);
  if (st.context.afterGesture !== true || st.context.gestureAtBoot !== false) return fail(`context made before a gesture: ${JSON.stringify(st.context)}`);
  note(`context running at ${st.context.sampleRate} Hz after the gesture`);

  // 2. The den: walk to a laid item and pick it up. The log shows the footsteps (id, position, surface) and the pickup.
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.waitSim(3);
  st = D.audio('state');
  let bad = checkState(st, 'den');
  if (bad) return fail(bad);
  if (st.context.state !== 'running') return fail(`den: context ${st.context.state}`);
  const feet = player().pos;
  const lp = st.listener.pos;
  if (Math.hypot(lp[0] - feet[0], lp[1] - feet[1], lp[2] - feet[2]) > 0.05) return fail(`den: the listener ${JSON.stringify(lp)} is not on the rat ${JSON.stringify(feet)}`);
  D.audio('log');
  const again = D.audio('log');
  if (!has(again, ['events', 'dropped']) || again.events.length !== 0) return fail(`log does not clear: ${JSON.stringify(again).slice(0, 200)}`);

  const yaw = player().yaw;
  const item = D.region('debugItem', { pos: [feet[0] + Math.sin(yaw) * 0.6, feet[1], feet[2] + Math.cos(yaw) * 0.6] });
  if (!item || !item.id) return fail(`debugItem: ${JSON.stringify(item)}`);
  let loudRms = -200;
  let loudPeak = -200;
  let lastMeter = S.clock().t;
  await S.until('the pickup prompt of the laid item', () => {
    const p = player().pos;
    move(item.pos[0] - p[0], item.pos[2] - p[2]);
    if (S.clock().t - lastMeter >= 0.2) {
      lastMeter = S.clock().t;
      const m = D.audio('meter');
      loudRms = Math.max(loudRms, m.rmsDb);
      loudPeak = Math.max(loudPeak, m.peakDb);
    }
    return player().focus === item.id;
  }, 6);
  D.input('move', [0, 0]);
  const m = D.audio('meter');
  loudRms = Math.max(loudRms, m.rmsDb);
  loudPeak = Math.max(loudPeak, m.peakDb);
  await S.press('interact');
  await S.until('the rat to carry the item', () => player().carrying === item.id, 2);
  note(`walked and grabbed; meter while walking: rms ${r1(loudRms)} dBFS, peak ${r1(loudPeak)} dBFS`);
  if (!(loudRms > -90)) return fail(`the master meter read ${r1(loudRms)} dBFS RMS while the rat walked (footstep blips), want above -90`);

  const ev = D.audio('log').events;
  const steps = ev.filter((e) => e.type === 'sfx:play' && /^sfx_rat_step/.test(e.id));
  const pick = ev.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_rat_pickup');
  if (steps.length === 0) return fail(`no footstep sfx:play in the log: ${JSON.stringify(ev.map((e) => e.id || e.type)).slice(0, 300)}`);
  if (pick.length === 0) return fail(`no sfx_rat_pickup in the log: ${JSON.stringify(ev.map((e) => e.id || e.type)).slice(0, 300)}`);
  const s0 = steps[0];
  if (!isVec3(s0.pos) || typeof s0.t !== 'number' || typeof s0.gain !== 'number' || typeof s0.surface !== 'string') return fail(`footstep event fields: ${JSON.stringify(s0)}`);
  if (!isVec3(pick[0].pos)) return fail(`pickup event pos: ${JSON.stringify(pick[0])}`);
  note(`log: ${steps.length} footsteps (${s0.id} on ${s0.surface} at ${JSON.stringify(s0.pos.map((n) => +n.toFixed(2)))}, gain ${s0.gain}), pickup at ${JSON.stringify(pick[0].pos.map((n) => +n.toFixed(2)))}`);
  const shots = D.audio('state').oneShots;
  if (!shots.some((o) => /^sfx_rat_step/.test(o.id)) || !shots.some((o) => o.id === 'sfx_rat_pickup')) return fail(`state().oneShots lacks the footstep or the pickup: ${JSON.stringify(shots.map((o) => o.id))}`);

  // 3. Negative control: master volume 0 (the settings path the menu uses). The rat walks on; the meter falls under -80.
  const before = D.ui('state').settings?.audio?.master ?? 0.8;
  D.ui('setting', { path: 'audio.master', value: 0 });
  const t0 = S.clock().t;
  const back = [feet[0], feet[2]];
  await S.until('1.6 s of walking at master volume 0', () => {
    const p = player().pos;
    move(back[0] - p[0], back[1] - p[2]);
    return S.clock().t - t0 >= 1.6;
  }, 3);
  // The meter window is 1 s of audio (wall clock): keep walking quietly until the last loud footstep has left it.
  const wall0 = performance.now();
  await S.until('1.2 s of wall time at master volume 0', () => {
    const p = player().pos;
    move(back[0] - p[0], back[1] - p[2]);
    return performance.now() - wall0 > 1200;
  }, 20);
  const quiet = D.audio('meter');
  D.input('move', [0, 0]);
  const quietSteps = D.audio('log').events.filter((e) => e.type === 'sfx:play' && /^sfx_rat_step/.test(e.id));
  D.ui('setting', { path: 'audio.master', value: before });
  note(`master 0: meter rms ${r1(quiet.rmsDb)} dBFS, peak ${r1(quiet.peakDb)} dBFS over ${quiet.sec.toFixed(2)} s; ${quietSteps.length} footsteps logged (skipped ${quietSteps.filter((e) => e.skipped).length})`);
  if (quietSteps.length === 0) return fail('no footsteps in the master 0 walk (the control proves nothing)');
  if (!(quiet.rmsDb < -80 && quiet.peakDb < -80)) return fail(`master volume 0: the meter read rms ${r1(quiet.rmsDb)} / peak ${r1(quiet.peakDb)} dBFS, want under -80`);
  if (!(quiet.sec > 0.5)) return fail(`master volume 0: the meter covered only ${quiet.sec} s`);

  // 4. Each Chapter 1 region: the probe answers and the context runs after 3 s of sim.
  // shotengai_west is the region `shotengai` (its west half, the Chapter 1 street).
  for (const [id, region] of [['ramen_kitchen', 'ramen_kitchen'], ['shotengai_west', 'shotengai'], ['back_alley', 'back_alley']]) {
    await D.loadRegion(region, { time: 'night', weather: 'rain' });
    await S.waitSim(3);
    const s = D.audio('state');
    bad = checkState(s, id);
    if (bad) return fail(bad);
    if (s.context.state !== 'running') return fail(`${id}: context ${s.context.state}`);
    const mm = D.audio('meter');
    note(`${id}: running, ${s.loops.length} loops, ${s.oneShots.length} one-shots in 5 s, music ${s.music.track}, reverb ${s.reverb.space}, meter ${r1(mm.rmsDb)} dBFS`);
  }
  return { ok: true, log };
} catch (e) {
  D.input('move', [0, 0]);
  return fail(String(e && e.message ? e.message : e));
}
