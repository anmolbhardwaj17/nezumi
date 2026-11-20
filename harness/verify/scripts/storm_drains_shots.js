// Storm drains entrance chamber stills (P3-028). Page-side script (async function body). Five views: from the entrance
// grate looking down, at rat height across the water, the dive spot (the thief's rings), Gonzo half out of the water (staged
// with `drainStage`), and the junk wall. Rat height views use `cameraPlace` (the real follow camera); the grate view and
// Gonzo use the region's named camera poses.
// Checks: the camera is clear at every rat height view, a small prop lies within 2 m of the rat, Gonzo is staged (variant
// scale 2.0, P7-147) and visible, the dive rings started, every listed anchor exists (stubs included).
// Timing: waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = Object.assign({ prefix: 'sd' }, window.__sdShots || {});
const log = [];
const bad = [];
const P = Math.PI;
const small = () => D.region('drainSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ['entrance_grate', 'current_channel', 'junk_gate', 'arena', 'sento_outflow', 'dive_spot', 'gonzo_rise', 'junk_wall']) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);

  // 1. From the grate looking down onto the landing's lip and the water.
  D.region('cameraPlace', { feet: [0.16, 0.14, 1.02], yaw: P, pitch: 0.2 });
  await S.waitSim(0.4);
  D.setCamera('grate_down');
  await S.waitSim(0.4);
  await S.shot(`${cfg.prefix}_grate_down`);

  // 2. Water level at rat height: the rat at the lip, the camera low behind it, across the black water to the junk wall.
  const v2 = { feet: [-0.15, 0.14, 1.0], yaw: P + 0.1, pitch: 0.02 };
  let ci = D.region('cameraPlace', v2);
  await S.waitSim(0.6);
  ci = D.region('cameraInfo');
  if (!ci || ci.clear === false) bad.push('water_level: camera not clear');
  log.push(`water_level: ${near(v2.feet)} small props within 2 m`);
  if (near(v2.feet) === 0) bad.push('water_level: no small prop within 2 m');
  await S.shot(`${cfg.prefix}_water_level`);

  // 3. The dive spot: the thief's rings spreading off the lip, Haru at the lip looking down at them.
  const v3 = { feet: [0.08, 0.14, 0.98], yaw: P - 0.45, pitch: 0.22 };
  D.region('cameraPlace', v3);
  await S.waitSim(0.3);
  D.region('drainStage', { dive: true });
  D.setCamera('dive');
  await S.waitSim(0.8);
  const w = D.region('drainInfo');
  if (!w || !(w.water.dive[2] > 0)) bad.push('dive rings did not start');
  log.push(`dive_spot: ${near(v3.feet)} small props within 2 m`);
  await S.shot(`${cfg.prefix}_dive_spot`);

  // 4. Gonzo half out of the water under the water grate, Haru small at the lip.
  D.region('cameraPlace', { feet: [-0.05, 0.14, 0.98], yaw: P - 0.38, pitch: 0.2 });
  const st = D.region('drainStage', { gonzo: 1, face: 'smug', dive: false });
  await S.waitSim(0.6);
  D.setCamera('gonzo');
  await S.waitSim(0.4);
  if (!st || !st.gonzo || !st.gonzo.visible) bad.push('gonzo not staged');
  else if (Math.abs(st.gonzo.scale - 2.0) > 1e-6) bad.push(`gonzo scale ${st.gonzo.scale}`);
  else log.push(`gonzo at ${st.gonzo.pos.map((v) => v.toFixed(2)).join(',')}`);
  await S.shot(`${cfg.prefix}_gonzo`);
  D.region('drainStage', { gonzo: null });

  // 5. The junk wall from the west ledge (the lighter lamp on it, the pull-tab chains).
  // The rat on the west ledge by the junk; the camera over the water (a camera behind a rat on a 24 cm ledge hugs the wall).
  const v5 = { feet: [-1.25, 0.14, -1.92], yaw: 1.95, pitch: 0.12 };
  D.region('cameraPlace', v5);
  await S.waitSim(0.6);
  D.setCamera('junk');
  await S.waitSim(0.3);
  log.push(`junk_wall: ${near(v5.feet)} small props within 2 m`);
  if (near(v5.feet) === 0) bad.push('junk_wall: no small prop within 2 m');
  await S.shot(`${cfg.prefix}_junk_wall`);
  return { ok: bad.length === 0, reason: bad.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
