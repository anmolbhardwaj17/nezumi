// P2B-021 shotengai look pass checks. Page-side script (the body of an async function). Timing (P2-122): sim holds at fixed
// absolute sim times only, so two builds (HEAD and the look pass) log the same steps.
// 1. Light gem at the arcade's stealth stations in all four Chapter 1 variants (night rain M04 and M08, heavy rain M09, dawn
//    clear M06, night clear M10): `region('lightAt', {pos})` at each station on one held step per variant, logged as
//    `gem <variant> <station> <value>` and returned in summary.gems, so a HEAD run and a look pass run compare row by row (a
//    look pass changes colours and render numbers only: within 0.02).
// 2. Shots at rat height: the north row's shop fronts seen from the lantern line (sg_look_facade, the m04_beat3_line view),
//    the arcade at dawn down its length (sg_look_dawn_long: the low sun through the roof glass, the mist on the floor).
// 3. M04 from its arcade checkpoint (night rain): the start view toward the tobacco machine (sg_look_m04_start) and the
//    teal drop accent with its objective marker from 20 m down the arcade (sg_look_drop_20m), HUD on.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const P = Math.PI;
try {
  const grounded = () => D.state().player && D.state().player.grounded;
  const VARIANTS = [
    ['night_rain', { time: 'night', weather: 'rain' }],
    ['heavy_rain', { time: 'night', weather: 'heavy_rain' }],
    ['dawn_clear', { time: 'dawn', weather: 'clear' }],
    ['night_clear', { time: 'night', weather: 'clear' }],
  ];
  const STATIONS = [
    ['noren', [6.0, 0, -3.3]],
    ['lamp_pool', [5.0, 0, 0.6]],
    ['between_lamps', [10.0, 0, 0.0]],
    ['drain_grate', [9.85, 0, 0.1]],
    ['tobacco_front', [9.34, 0.012, 2.9]],
    ['bike_rack', [13.6, 0, 1.55]],
    ['lantern_line', [8.1, 2.134, -0.24]],
    ['awning_ramen', [5.25, 2.2, -3.5]],
    ['izakaya', [18.0, 0, -2.6]],
    ['east_mid', [30.0, 0, 0.0]],
  ];
  // One slot per variant: a load takes a few frames more or less of sim, the slot absorbs it.
  const START = 6;
  const SLOT = 8;
  const gems = {};
  for (const [vi, [label, variant]] of VARIANTS.entries()) {
    await D.loadRegion('shotengai', variant);
    await S.until(`shotengai ${label}`, () => D.state().region === 'shotengai' && grounded(), 15);
    // The hide spots (under the vending machines, the umbrella stand, the shutter gap) are stations too.
    if (vi === 0) for (const h of D.region('hideSpots') || []) STATIONS.push([h.id, h.pos]);
    const t = START + SLOT * vi;
    if (S.hold().t > t - 0.5) return fail(`${label}: loaded at sim ${S.hold().t.toFixed(2)}, past its hold at ${t} s`);
    S.release();
    await S.holdAt(t);
    await S.frames(1);
    for (const [id, p] of STATIONS) {
      gems[label] = gems[label] || {};
      gems[label][id] = D.region('lightAt', { pos: p });
    }
    S.release();
    for (const [id] of STATIONS) note(`gem ${label} ${id} ${gems[label][id]}`);
    if (label === 'night_rain') {
      if (!D.region('cameraPlace', { feet: [8.0, 2.134, -0.9], yaw: 0.15, pitch: 0.2, camYaw: 2.75 })) return fail('facade: cameraPlace failed');
      await S.waitSim(0.6);
      D.hud(false);
      await S.shot('sg_look_facade');
    }
    if (label === 'dawn_clear') {
      if (!D.region('cameraPlace', { feet: [3.0, 0, 0.2], yaw: P / 2, pitch: 0.1 })) return fail('dawn long: cameraPlace failed');
      await S.waitSim(0.6);
      D.hud(false);
      await S.shot('sg_look_dawn_long');
    }
  }

  // ---- 3. M04 from the arcade checkpoint, HUD on.
  D.hud(true);
  await D.startMission('M04', { checkpoint: 2 });
  await S.until('M04 in the arcade', () => D.state().region === 'shotengai' && grounded() && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.waitSim(1.5);
  await S.uiIdle();
  const obj = D.mission('state') || {};
  note(`M04 objective ${obj.objective ? obj.objective.id : null}`);
  await S.shot('sg_look_m04_start');
  // 20 m up the arcade by the pachinko doors (the bicycles hide the drop from straight down the arcade), looking back at the
  // tobacco machine; the view is turned a little so the rat does not cover the drop's teal streak in the wet tile.
  const DROP = [9.34, 0, 3.2];
  const FROM = [28.5, 0, -3.3];
  const yawTo = Math.atan2(DROP[0] - FROM[0], DROP[2] - FROM[2]);
  if (!D.region('cameraPlace', { feet: FROM, yaw: yawTo, pitch: 0.12, camYaw: yawTo + 0.12 })) return fail('drop 20 m: cameraPlace failed');
  await S.waitSim(0.8);
  await S.uiIdle();
  note(`drop distance ${Math.hypot(DROP[0] - FROM[0], DROP[2] - FROM[2]).toFixed(1)} m`);
  await S.shot('sg_look_drop_20m');
  return { ok: true, log, summary: { gems } };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
