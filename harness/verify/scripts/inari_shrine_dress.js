// P7-176 Inari shrine dressing (night fog, M23). Page-side script (async function body). Eight rat height views with the
// real follow camera (`cameraPlace`), the HUD hidden and the region's visual clock held (two builds give the same frame):
// the forecourt, the steps, the torii tunnel, the offering table, the south grounds, the north grounds, the sky line over
// the hall, the hall's lantern pool, and (P7-206) a side shrine with its kitsune from the hill side of the south fence.
// Shots ish_dress_<view>. Checks: every view's camera is clear and the dressing's
// counts (region('shrineDress')) are logged. FAILS when a camera is not clear or the dressing is missing. The page query
// ishBefore=1 (NEZUMI_QUERY) shoots the same views as ish_dress_before_<view> without the dressing check (the before set).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const BEFORE = new URLSearchParams(location.search).get('ishBefore') === '1';
const yawTo = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2]);
const VIEWS = [
  { name: 'forecourt', feet: [4.0, 0.015, 5.0], yaw: P / 2, pitch: 0.16 },
  { name: 'steps', feet: [1.9, -1.2, 5.25], yaw: P / 2 - 0.15, pitch: 0.22 },
  { name: 'tunnel', feet: [8.2, 0.015, 5.0], yaw: P / 2, pitch: 0.12 },
  { name: 'offering', feet: [18.5, 0.015, 4.7], yaw: yawTo([18.5, 0, 4.7], [21.6, 0, 5.4]), pitch: 0.14 },
  { name: 'south_grounds', feet: [7.6, 0, 1.7], yaw: P / 2 + 0.12, pitch: 0.14 },
  { name: 'north_grounds', feet: [10.3, 0, 8.9], yaw: P / 2 - 0.12, pitch: 0.14 },
  { name: 'sky_line', feet: [17.2, 0.015, 4.9], yaw: P / 2 + 0.35, pitch: -0.32 },
  { name: 'hall_pool', feet: [19.3, 0.015, 4.4], yaw: yawTo([19.3, 0, 4.4], [21.55, 0, 3.4]) - 0.4, pitch: 0.22 },
];
// P7-206: rat height looks (a held debug camera, no rat: the hill has no walkable floor) at a side shrine (hokora) and its
// small kitsune from the hill side of the bamboo fence; the only other view of them is through the fence's grid.
const CAMS = [
  { name: 'hokora', pos: [14.3, 0.2, 0.15], target: [14.25, 0.3, -0.6] },
  { name: 'kitsune', pos: [14.4, 0.15, -0.18], target: [14.72, 0.25, -0.5] },
];
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'inari_shrine') return { ok: false, reason: 'region is not inari_shrine', log };
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  const dress = D.region('shrineDress');
  log.push(`dressing: ${JSON.stringify(dress)}`);
  if (!BEFORE && !(dress && dress.pieces > 0)) bad.push('no shrine dressing (region shrineDress)');
  D.region('visualClock', { at: 12.4 });
  for (const v of VIEWS) {
    if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch })) bad.push(`${v.name}: cameraPlace failed`);
    await S.waitSim(0.7);
    const ci = D.region('cameraInfo');
    if (!ci || ci.clear === false) bad.push(`${v.name}: camera not clear`);
    log.push(`${v.name}: light ${D.state().player.light}, camera ${ci && ci.pos ? ci.pos.map((x) => +x.toFixed(2)) : '-'}`);
    D.hud(false);
    await S.shot(`ish_dress_${BEFORE ? 'before_' : ''}${v.name}`);
    D.hud(true);
  }
  if (!BEFORE) {
    for (const c of CAMS) {
      D.setCamera({ pos: c.pos, target: c.target });
      await S.waitSim(0.4);
      D.hud(false);
      await S.shot(`ish_dress_${c.name}`);
      D.hud(true);
    }
  }
  D.region('visualClock', { at: null });
  const perf = D.perf ? D.perf() : null;
  if (perf) log.push(`perf: ${JSON.stringify(perf).slice(0, 300)}`);
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log, dress } };
} catch (e) {
  D.region('visualClock', { at: null });
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
