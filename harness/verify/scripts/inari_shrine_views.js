// Inari shrine stills (P4-022). Page-side script (async function body). Eight rat height views in night fog with the real
// follow camera (`cameraPlace`): the stone steps, the torii tunnel, a fox statue, the offering table, the ema rack, the
// priest house, the stone lantern, the eaves. Checks: every regions.json anchor exists, the camera is clear at every view,
// a small prop lies within 2 m of the rat (every view but the eaves), the priest is there sweeping. Timing: waits are sim
// time (window.__sim); shots hold the sim. No sleeps. Pass window.__ishViews = 'dusk' for a dusk set (same views).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const small = () => D.region('shrineSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['torii_tunnel_start', 'torii_tunnel_end', 'fox_statue_left', 'fox_statue_right', 'offering_table', 'ema_board', 'priest_house', 'stone_lantern', 'steps_bottom', 'roof_eaves'];
const shoot = async (prefix, views) => {
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${prefix}${v.name}: camera not clear`);
    const n = near(v.feet);
    log.push(`${prefix}${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? ci.pos?.map?.((x) => +x.toFixed(2)) : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${prefix}${v.name}: no small prop within 2 m`);
    await S.shot(`ish_view_${prefix}${v.name}`);
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'inari_shrine') return { ok: false, reason: 'region is not inari_shrine', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  const priest = (D.region('aiState') || []).find((g) => g.id === 'priest');
  if (!priest) bad.push('the priest is not in the courtyard');
  log.push(`priest ${priest ? `${priest.state} at ${JSON.stringify(priest.pos && priest.pos.map((n) => +n.toFixed(2)))}` : '-'}`);
  const prefix = window.__ishViews === 'dusk' ? 'dusk_' : '';
  await shoot(prefix, [
    { name: 'steps', feet: [1.9, -1.2, 5.25], yaw: P / 2 - 0.15, pitch: 0.22 },
    { name: 'torii_tunnel', feet: [8.2, 0.015, 5.0], yaw: P / 2, pitch: 0.12 },
    { name: 'fox_statue', feet: [5.05, 0.015, 4.5], yaw: P - 0.25, pitch: 0.0 },
    { name: 'offering_table', feet: [19.6, 0.9, 6.0], yaw: P / 2 - 0.3, pitch: 0.2 },
    { name: 'ema', feet: [16.9, 0.015, 4.75], yaw: 0.3, pitch: -0.1 },
    { name: 'priest_house', feet: [16.9, 0.02, 8.85], yaw: 0.6, pitch: 0.18 },
    { name: 'lantern', feet: [6.3, 0.015, 4.5], yaw: P - 0.2, pitch: -0.05 },
    { name: 'eaves', feet: [21.15, 3.069, 7.15], yaw: 0.2, pitch: 0.3, noSmall: true },
  ]);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
