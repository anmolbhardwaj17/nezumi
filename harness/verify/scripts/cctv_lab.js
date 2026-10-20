// CCTV camera lab (P3-010). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, gnaw); the script reads state, events, region('cctv'), region('aiState')
// and the HUD facts. Debug cameras are placed only for stills (the sim is held), then handed back to the follow camera.
// Region stealth_lab_cctv: a CCTV camera on the north wall (lens 2.2 m up at x 0.4) facing south, sweeping +-45 degrees
// every 8 s over the lamp A pool, its cable down the wall and along its foot to the east; the cook stands still at his
// south post facing the south wall.
//   A  walk into the lamp pool in the sweep: the camera goes suspicious, then alert (ai:camera events, camera_spotted), the
//      HUD shows its eye (camera badge), it calls the cook and he walks to the spot (investigate, within 1 m)
//   B  reload; wait in the dark west of the pool, go when the cone heads east past the middle, slip under the camera and
//      east along the north wall: the camera stays unaware (meter under 0.3) and camera_passed fires
//   C  back along the wall to the cable under the camera, hold gnaw: camera_gnaw_start, then camera_off after about 2.5 s;
//      LED dark, no cone, no HUD eye, and the lit pool no longer fills its meter
// Shots: cctv_lab_camera (the camera close), cctv_lab_cone (its cone on the floor), cctv_lab_eye (HUD eye while alert),
// cctv_lab_guard (the cook at the spot), cctv_lab_pass (the cone away while the rat crosses), cctv_lab_cut (the cut cable),
// cctv_lab_dark (the camera with its LED dark), cctv_lab_off (no cone).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const REGION = 'stealth_lab_cctv';
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const cam = () => {
  const c = D.region('cctv', { id: 'cctv' });
  return Array.isArray(c) ? c[0] : undefined;
};
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const camEvents = (t) => since(t).filter((e) => e.type === 'ai:camera');
const camLine = (t) => camEvents(t).map((e) => (e.data.phase === 'state' ? `state ${e.data.from}>${e.data.to}` : `${e.data.phase}${e.data.by ? ` by ${e.data.by}` : ''}`));
const missionTypes = (t) => since(t).filter((e) => e.type === 'mission:event').map((e) => e.data.type);
const r2 = (n) => Math.round(n * 100) / 100;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const why = () => {
  const c = cam();
  const g = cook();
  return `rat ${JSON.stringify(pos().map(r2))} light ${player().light}, camera ${c ? `${c.state} meter ${c.meter} pan ${c.panDeg} ${c.blind}` : 'none'}, cook ${g ? `${g.state} at ${JSON.stringify(g.pos.map(r2))}` : 'none'}`;
};
const until = (what, fn, simSec = 40) => S.until(what, fn, simSec, { ctx: why });
let maxMeter = 0;
const watchMeter = () => {
  const c = cam();
  if (c) maxMeter = Math.max(maxMeter, c.meter);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (S.clock().t - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))}`);
    watchMeter();
    if (o.watch && (await o.watch())) break;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  if (!o.keepMoving) stop();
  D.input('sneak', false);
};
/** A still from a debug camera (the sim is held by the shot), then the follow camera back behind the rat. */
const still = async (name, pose) => {
  stop();
  const yaw0 = camYaw();
  D.setCamera(pose);
  await S.frames(2);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(2);
};
const load = async () => {
  await D.loadRegion(REGION, { time: 'night', weather: 'clear' });
  await until(`${REGION} loaded`, () => D.state().region === REGION && player() && player().grounded && player().mode === 'ground', 20);
  await S.waitSim(0.5);
};
const camLookPose = { pos: [0.08, 1.98, 2.36], target: [0.42, 2.09, 2.84] };
const coneLookPose = { pos: [0.4, 3.3, -0.9], target: [0.1, 0, 1.7] };

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  const c0 = cam();
  if (!c0) return fail('no camera named cctv in the lab');
  if (c0.state !== 'unaware' || c0.mode !== 'sweep') return fail(`the camera does not start calm and sweeping: ${JSON.stringify(c0)}`);
  if (!cook()) return fail('no cook in the lab');
  note(`camera at ${JSON.stringify(c0.pos)} cone ${JSON.stringify(c0.cone)} led ${JSON.stringify(c0.led)} cable ${JSON.stringify(c0.cable)}`);
  // The sweep: sample the pan for 8 s of sim.
  const pans = [];
  for (let i = 0; i < 16; i++) {
    await S.waitSim(0.5);
    pans.push(cam().panDeg);
  }
  note(`pan over 8 s: ${pans.join(' ')}`);
  if (Math.min(...pans) > -40 || Math.max(...pans) < 40) return fail(`the camera does not sweep +-45: ${pans.join(' ')}`);
  const cones = D.region('aiCones');
  const coneInfo = Array.isArray(cones) ? cones.find((x) => x.id === 'cctv') : null;
  if (!coneInfo || !coneInfo.visible || !coneInfo.inScene) return fail(`the camera's floor cone is not drawn: ${JSON.stringify(cones)}`);
  note(`cone ${JSON.stringify(coneInfo)}`);
  // Shoot the camera while it pans toward the debug camera (west of it).
  await until('the camera panned west', () => cam().panDeg > 15 && cam().panDeg < 30, 10);
  await still('cctv_lab_camera', camLookPose);
  await still('cctv_lab_cone', coneLookPose);

  // ---- A. Walk into the lamp pool in the sweep.
  await goto(-2.3, -0.5, { tol: 0.15 });
  await goto(-2.3, 1.6, { tol: 0.12 });
  const eA = mark();
  const camA = cam();
  note(`at the pool's west edge: camera ${camA.state} meter ${camA.meter}`);
  const pace = [[-1.0, 1.45], [-0.1, 1.45]];
  let k = 0;
  let susp = -1;
  let alertAt = -1;
  const tA = S.clock().t;
  while (alertAt < 0) {
    const [x, z] = pace[k % 2];
    await goto(x, z, {
      tol: 0.12,
      keepMoving: true,
      timeout: 20,
      watch: () => {
        const c = cam();
        if (susp < 0 && c.state !== 'unaware') {
          susp = S.clock().t;
          note(`camera ${c.state} (meter ${c.meter}, light ${player().light}, pan ${c.panDeg})`);
        }
        if (c.state === 'alert') {
          alertAt = S.clock().t;
          return true;
        }
        return false;
      },
    });
    k++;
    if (S.clock().t - tA > 30) return fail(`no alert after 30 s of walking in the pool (${why()})`);
  }
  stop();
  const cAlert = cam();
  note(`camera alert ${r2(alertAt - tA)} s after entering the pool (suspicious at ${r2(susp - tA)}), events ${camLine(eA).join(', ')}`);
  const states = camEvents(eA).filter((e) => e.data.phase === 'state').map((e) => `${e.data.from}>${e.data.to}`);
  if (!states.includes('unaware>suspicious') || !states.some((s) => s.endsWith('>alert'))) return fail(`camera states ${states.join(', ')} (want unaware>suspicious ... >alert)`);
  const spotted = camEvents(eA).find((e) => e.data.phase === 'spotted');
  const call = camEvents(eA).find((e) => e.data.phase === 'call');
  if (!spotted) return fail('no ai:camera spotted');
  if (!call || call.data.by !== 'cook') return fail(`the camera did not call the cook: ${JSON.stringify(call)}`);
  const mA = missionTypes(eA);
  if (!mA.includes('camera_spotted')) return fail(`no mission:event camera_spotted: ${mA.join(', ')}`);
  if (!missionTypes(0).includes('camera_seen_first')) return fail('no mission:event camera_seen_first');
  if (since(eA).some((e) => e.type === 'ai:state' && e.data.id === 'cctv')) return fail('the camera sent ai:state (barks)');
  // The HUD eye of the camera (with its badge) while alert.
  await until('the camera HUD eye', () => (D.ui('state').hud.eyes ?? []).some((e) => e.id === 'cctv' && e.kind === 'alert' && e.shown), 2);
  const eye = D.ui('state').hud.eyes.find((e) => e.id === 'cctv');
  note(`HUD eye ${JSON.stringify(eye)} led ${JSON.stringify(cAlert.led)}`);
  if (eye.source !== 'camera') return fail(`the camera eye has no camera source: ${JSON.stringify(eye)}`);
  if (!(cAlert.led.hz > 0 && cAlert.led.hz < 3)) return fail(`alert LED blinks at ${cAlert.led.hz} Hz (want under 3)`);
  await S.shot('cctv_lab_eye');
  // The cook goes to the spot. The rat sneaks off into the dark north west corner (out of the sweep) and keeps still there.
  // While it still sees the rat the camera calls again with the newest spot: the check uses the last call.
  const lastCall = () => camEvents(eA).filter((e) => e.data.phase === 'call').at(-1);
  let spot = spotted.data.pos;
  const tCall = S.clock().t;
  let cookAt = -1;
  let cookNear = Infinity;
  const cookWatch = () => {
    spot = lastCall().data.pos;
    const g = cook();
    const d = Math.hypot(g.pos[0] - spot[0], g.pos[2] - spot[2]);
    cookNear = Math.min(cookNear, d);
    if (d < 1.0 && cookAt < 0) cookAt = S.clock().t;
    return false;
  };
  // The still of the cook as he reaches the spot (the sim is held for it).
  let guardShot = false;
  const shootGuard = async () => {
    if (guardShot) return;
    guardShot = true;
    const g = cook();
    await still('cctv_lab_guard', { pos: [g.pos[0] + 1.3, 1.4, g.pos[2] - 1.6], target: [spot[0], 0.5, spot[2]] });
  };
  await goto(-2.6, 2.6, {
    tol: 0.15,
    sneak: true,
    watch: async () => {
      cookWatch();
      if (cookAt >= 0) await shootGuard();
      return false;
    },
  });
  const cookStatesNow = () => since(eA).filter((e) => e.type === 'ai:state' && e.data.id === 'cook').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
  try {
    await until('the cook at the spot', () => (cookWatch(), cookAt >= 0), 20);
  } catch (e) {
    return fail(`${e.message}; nearest ${r2(cookNear)} m; cook ${cookStatesNow().join(', ')}; calls ${JSON.stringify(camEvents(eA).filter((e) => e.data.phase === 'call').map((e) => e.data.pos.map(r2)))}`);
  }
  const g1 = cook();
  const cookStates = since(eA).filter((e) => e.type === 'ai:state' && e.data.id === 'cook').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
  note(`cook at ${JSON.stringify(g1.pos.map(r2))} (${r2(Math.hypot(g1.pos[0] - spot[0], g1.pos[2] - spot[2]))} m from the spot ${JSON.stringify(spot.map(r2))}) ${r2(cookAt - tCall)} s after the call; cook ${cookStates.join(', ')}`);
  if (!cookStates.some((s) => s.startsWith('patrol>investigate') || s.startsWith('idle>investigate'))) return fail(`the cook did not go to investigate: ${cookStates.join(', ')}`);
  await shootGuard();

  // ---- B. Reload and time the sweep.
  await load();
  maxMeter = 0;
  const eB = mark();
  await goto(-2.3, -0.5, { tol: 0.15 });
  await goto(-2.3, 1.6, { tol: 0.12 });
  note(`waiting at the pool's west edge: camera ${cam().state} meter ${cam().meter} pan ${cam().panDeg}`);
  // The LED audit (no flashing): sample its level every frame for 3 s of sim, count bright onsets; then with the no
  // flashing setting (Accessibility, Lightning flashes off) it holds steady.
  const blink = async (sec) => {
    const t0 = S.clock().t;
    let on = cam().led.level > 0.5;
    let onsets = 0;
    let lo = 1;
    let hi = 0;
    while (S.clock().t - t0 < sec) {
      await S.frames(1);
      const l = cam().led.level;
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
      if (l > 0.5 && !on) onsets++;
      on = l > 0.5;
    }
    return { hz: onsets / sec, lo, hi };
  };
  const b1 = await blink(4);
  D.ui('setting', { path: 'access.lightning', value: false });
  await S.frames(3);
  const b2 = await blink(2);
  const calmLed = cam().led;
  D.ui('setting', { path: 'access.lightning', value: true });
  await S.frames(3);
  note(`LED blink ${r2(b1.hz)} Hz (${r2(b1.lo)}..${r2(b1.hi)}, rated ${cam().led.hz} Hz); no flashing: ${r2(b2.hz)} Hz (${r2(b2.lo)}..${r2(b2.hi)}) ${JSON.stringify(calmLed)}; alert rate ${cAlert.led.hz} Hz`);
  if (!(b1.hz > 0 && b1.hz < 3)) return fail(`the LED blinks at ${b1.hz} Hz (want over 0 and under 3)`);
  if (b2.lo !== b2.hi || !calmLed.calm || calmLed.hz !== 0) return fail(`the LED still blinks with flashing off: ${JSON.stringify(b2)} ${JSON.stringify(calmLed)}`);
  // Go when the cone heads east past the middle (pan falling through -5 degrees).
  let prev = cam().panDeg;
  await until('the cone heading east', () => {
    watchMeter();
    const p = cam().panDeg;
    const go = p < -5 && p < prev;
    prev = p;
    return go;
  }, 20);
  note(`go: pan ${cam().panDeg}`);
  let passShot = false;
  await goto(0.45, 2.45, {
    tol: 0.12,
    keepMoving: true,
    watch: async () => {
      const p = pos();
      if (!passShot && p[0] > -0.7) {
        passShot = true;
        await still('cctv_lab_pass', { pos: [-0.6, 2.6, -0.6], target: [-0.2, 0, 1.9] });
      }
      return false;
    },
  });
  await goto(1.4, 2.6, { tol: 0.12, keepMoving: true });
  await goto(2.35, 2.55, { tol: 0.15 });
  await S.waitSim(0.3);
  const cB = cam();
  const mB = missionTypes(eB);
  note(`passed: camera ${cB.state} max meter ${r2(maxMeter)}, events ${camLine(eB).join(', ')}, mission ${mB.join(', ')}`);
  if (maxMeter >= 0.3) return fail(`the camera noticed the timed pass: max meter ${maxMeter}`);
  if (camEvents(eB).some((e) => e.data.phase === 'state')) return fail(`the camera changed state on the timed pass: ${camLine(eB).join(', ')}`);
  if (!mB.includes('camera_passed')) return fail(`no mission:event camera_passed: ${mB.join(', ')}`);

  // ---- C. Back to the cable and gnaw through it.
  const bite = cB.cable.bite;
  await goto(1.2, 2.72, { tol: 0.12, keepMoving: true });
  await goto(bite[0], bite[2] - 0.13, { tol: 0.05 });
  await S.waitSim(0.3);
  const eC = mark();
  const tG = S.clock().t;
  D.input('gnaw', true);
  await until('the camera off', () => cam().state === 'off', 8);
  D.input('gnaw', false);
  const tOff = S.clock().t;
  const evC = camEvents(eC);
  const mC = missionTypes(eC);
  const gStart = evC.find((e) => e.data.phase === 'gnaw_start');
  const cOff = cam();
  note(`gnawed: off ${r2(tOff - tG)} s after the gnaw began; events ${camLine(eC).join(', ')}; mission ${mC.join(', ')}; led ${JSON.stringify(cOff.led)} cable ${JSON.stringify(cOff.cable)}`);
  if (!gStart || !mC.includes('camera_gnaw_start')) return fail('no camera_gnaw_start');
  if (!mC.includes('camera_off') || !evC.some((e) => e.data.phase === 'off')) return fail('no camera_off');
  if (tOff - tG < 2.3 || tOff - tG > 3.2) return fail(`the cable took ${r2(tOff - tG)} s (want about 2.5)`);
  if (cOff.led.level !== 0 || !cOff.cable.cut) return fail(`LED ${cOff.led.level}, cable cut ${cOff.cable.cut}`);
  await S.frames(3);
  if ((D.ui('state').hud.eyes ?? []).some((e) => e.id === 'cctv')) return fail('the camera still has a HUD eye');
  // Step back from the cable, then look at the cut ends and the dark camera.
  await goto(bite[0] - 0.35, bite[2] - 0.4, { tol: 0.08 });
  await still('cctv_lab_cut', { pos: [bite[0] + 0.22, 0.2, bite[2] - 0.32], target: [bite[0], 0.01, bite[2] + 0.02] });
  await still('cctv_lab_dark', camLookPose);
  // Off: walk through the lit pool, the meter stays at 0.
  await goto(-0.4, 1.75, { tol: 0.15 });
  await goto(-1.0, 1.6, { tol: 0.15 });
  const cAfter = cam();
  if (cAfter.meter !== 0 || cAfter.state !== 'off') return fail(`the camera is not off: ${JSON.stringify(cAfter)}`);
  await still('cctv_lab_off', coneLookPose);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('gnaw', false);
  D.timeScale(1);
}
