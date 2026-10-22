// Sento stills (P4-024). Page-side script (async function body). Eight rat height views at night with the real follow camera
// (`cameraPlace`): the entrance and its shoe lockers, the lockers (locker 12's slit), inside locker 12 (Mori's coat and
// notebook, the page), the changing room, the bath's edge, the Fuji mural, the bucket stack by the bath, the drain channel.
// Checks: every regions.json anchor exists, the camera is clear at every view (inside the locker the camera stands in the
// box: its clear check is skipped), a small prop lies within 2 m of the rat in the floor views, the attendant and the two
// dozing bathers are there. Timing: waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const small = () => D.region('sentoSmall') || [];
const near = (feet) => small().filter((p) => Math.hypot(p[1] - feet[0], p[2] - feet[1], p[3] - feet[2]) <= 2).length;
const ANCHORS = ['entrance_shoes', 'lockers', 'changing_room', 'bath_edge', 'fuji_mural', 'boiler_room', 'drain_channel', 'bucket_stack'];
const shoot = async (views) => {
  for (const v of views) {
    const r = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!r) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    if (v.pose) {
      D.setCamera(v.pose);
      D.hud(false);
      await S.waitSim(0.2);
    }
    const ci = D.region('cameraInfo');
    if (!v.pose && (!ci || ci.clear === false)) bad.push(`${v.name}: camera not clear`);
    const n = near(v.feet);
    log.push(`${v.name}: ${n} small props within 2 m, light ${D.state().player.light}, camera ${ci ? ci.pos?.map?.((x) => +x.toFixed(2)) : '-'}`);
    if (!v.noSmall && n === 0) bad.push(`${v.name}: no small prop within 2 m`);
    await S.shot(`sento_view_${v.name}`);
    if (v.pose) {
      D.hud(true);
      D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch });
    }
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'sento') return { ok: false, reason: 'region is not sento', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const anchors = new Set(D.region('anchors') || []);
  for (const a of ANCHORS) if (!anchors.has(a)) bad.push(`anchor ${a} missing`);
  const ai = D.region('aiState') || [];
  for (const id of ['attendant', 'bather_bench', 'bather_bath', 'mori']) if (!ai.find((g) => g.id === id)) bad.push(`${id} is not there`);
  log.push(`humans ${ai.map((g) => `${g.id} ${g.state} at ${JSON.stringify(g.pos && g.pos.map((n) => +n.toFixed(2)))}`).join('; ')}`);
  // The attendant walks his lane; keep him out of the stills (he is checked above).
  D.region('aiRemove', { id: 'attendant' });
  await shoot([
    { name: 'entrance', feet: [1.4, 0, 1.4], yaw: -0.35 - P / 2, pitch: 0.12 },
    { name: 'lockers', feet: [6.2, 0, 0.95], yaw: P, pitch: 0.05 },
    { name: 'locker_12_inside', feet: [6.2, 0.02, 0.36], yaw: P, pitch: 0.1, noSmall: true, pose: { pos: [6.35, 0.42, 0.47], target: [6.17, 0.06, 0.18] } },
    { name: 'changing_room', feet: [3.6, 0, 2.2], yaw: P / 2 + 0.25, pitch: 0.12 },
    { name: 'bath_edge', feet: [8.4, 0.5, 9.85], yaw: -0.4, pitch: 0.2 },
    { name: 'mural', feet: [3.8, 0.5, 9.85], yaw: 0, pitch: -0.3 },
    { name: 'buckets', feet: [8.4, 0, 8.45], yaw: 0.15, pitch: 0.1 },
    { name: 'drain', feet: [10.05, 0, 10.12], yaw: 0.85, pitch: 0.35 },
  ]);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log } };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
