// P7-299 stills: the sento boiler, firewood and bandai, the shrine kento, at night with the real follow camera
// (`cameraPlace`). Run with `shoot.mjs --region sento --time night` or `--region inari_shrine --time night`; it picks the
// views for the loaded region. Shots p7_299_<name>. Waits are sim time; shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const P = Math.PI;
const log = [];
const bad = [];
const VIEWS = {
  sento: [
    { name: 'boiler_north', feet: [12.95, 0, 3.6], yaw: P, pitch: 0.12 },
    { name: 'boiler_west', feet: [11.55, 0, 1.75], yaw: P * 0.72, pitch: 0.1 },
    { name: 'boiler_top', feet: [12.95, 1.74, 0.95], yaw: 0.2, pitch: 0.25 },
    { name: 'firewood_low', feet: [12.2, 0, 3.4], yaw: P * 0.85, pitch: -0.05 },
    { name: 'bandai', feet: [4.5, 0, 4.0], yaw: -P / 2, pitch: 0.28 },
    { name: 'bandai_close', feet: [4.0, 0, 3.2], yaw: -P / 4, pitch: 0.12 },
  ],
  inari_shrine: [
    { name: 'kento', feet: [10.9, 0.015, 3.1], yaw: 0.6, pitch: -0.22 },
    { name: 'kento_north', feet: [11.74, 0.015, 5.6], yaw: P, pitch: -0.2 },
    { name: 'kento_top', feet: [11.74, 1.88, 4.25], yaw: P / 2, pitch: 0.3 },
  ],
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  const region = D.state().region;
  const views = VIEWS[region];
  if (!views) return { ok: false, reason: `no views for region ${region}`, log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  for (const g of D.region('aiState') || []) D.region('aiRemove', { id: g.id });
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.8);
    const ci = D.region('cameraInfo');
    log.push(`${v.name}: light ${D.state().player.light}, camera ${ci ? JSON.stringify(ci.pos?.map?.((x) => +x.toFixed(2))) : '-'} clear ${ci?.clear}`);
    await S.shot(`p7_299_${v.name}`);
  }
  return { ok: bad.length === 0, reason: bad.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.stack ? e.stack : e), log };
}
