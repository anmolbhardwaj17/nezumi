// P7-330 the shrine's straight up rat eye view at trees_n (the P7-321 verifier's pale blob beside the torii), with A/B
// layers off: light shafts (volumes), glare, the two mist meshes, bloom. Page-side script (async function body), run with
// `shoot.mjs --region inari_shrine --time night --weather fog --script harness/verify/scripts/p7_330_up.js`.
// Shots `p7_330_<prefix>up_<layer>`; url param `p7330=before|after` sets the prefix, `p7330ab=0` shoots only `all`.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const q = new URLSearchParams(location.search);
const prefix = q.get('p7330') ? `${q.get('p7330')}_` : '';
const ab = q.get('p7330ab') !== '0';
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'inari_shrine') return { ok: false, reason: 'region is not inari_shrine', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const feet = [11.5, 0.015, 6.3];
  if (!D.region('cameraPlace', { feet, yaw: 0.75, pitch: -0.22 })) bad.push('cameraPlace failed');
  await S.waitSim(0.7);
  const look = [0.7, 0.42, 1];
  const L = Math.hypot(look[0], look[2]);
  const e = [feet[0] + (look[0] / L) * 0.25, feet[1] + 0.06, feet[2] + (look[2] / L) * 0.25];
  // Straight up, tipped a hair toward the old view so the camera's up stays defined.
  const views = [
    { name: 'up', dir: [0.04, 1, 0.06] },
    { name: 'up_n', dir: [0.25, 1, 0.4] },
  ];
  for (const v of views) {
    D.setCamera({ pos: e, target: [e[0] + v.dir[0], e[1] + v.dir[1], e[2] + v.dir[2]] });
    await S.waitSim(0.2);
    await S.shot(`p7_330_${prefix}${v.name}_all`);
    if (!ab || v.name !== 'up') continue;
    D.region('volumes', { on: false });
    await S.waitSim(0.1);
    await S.shot(`p7_330_${prefix}${v.name}_novol`);
    D.region('volumes', { on: null });
    D.region('glare', { on: false });
    await S.waitSim(0.1);
    await S.shot(`p7_330_${prefix}${v.name}_noglare`);
    D.region('glare', { on: null });
    const hid = D.region('drawToggle', { match: 'ish_mist|ish_grove_mist', visible: false });
    log.push(`mist hidden: ${JSON.stringify(hid)}`);
    await S.waitSim(0.1);
    await S.shot(`p7_330_${prefix}${v.name}_nomist`);
    D.region('drawToggle', { match: 'ish_mist|ish_grove_mist', visible: true });
    D.region('postToggle', { bloom: false });
    await S.waitSim(0.1);
    await S.shot(`p7_330_${prefix}${v.name}_nobloom`);
    D.region('postToggle', { bloom: true });
    log.push(`volumes: ${JSON.stringify(D.region('volumes', {}))}`.slice(0, 1500));
    log.push(`glare: ${JSON.stringify(D.region('glare', {}))}`.slice(0, 1500));
  }
  // The lip at the top of the steps (the gate step fronts): the follow camera from the top step's tread, then a rat eye.
  if (!D.region('cameraPlace', { feet: [3.55, -0.185, 4.7], yaw: Math.PI / 2 + 0.25, pitch: 0.05 })) bad.push('cameraPlace lip failed');
  await S.waitSim(0.7);
  await S.shot(`p7_330_${prefix}lip_game`);
  D.setCamera({ pos: [3.45, -0.1, 5.35], target: [4.45, -0.06, 4.75] });
  await S.waitSim(0.2);
  await S.shot(`p7_330_${prefix}lip_eye`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (err) {
  return { ok: false, reason: String(err && err.message ? err.message : err), log };
}
