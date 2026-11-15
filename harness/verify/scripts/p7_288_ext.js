// P7-288: the shared fire extinguisher in its regions (P7-280: harbor_dock, harbor_west, harbor_south), at the game camera (cameraPlace: the real follow camera
// behind the rat) and at rat eye (a fixed low pose), HUD off. Shots ext_<region>_<game|rat|near><tag>.
// Page-side script (async function body): shoot.mjs --script harness/verify/scripts/p7_288_ext.js [--url "...&exttag=_before"]
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const q = new URLSearchParams(location.search);
const tag = q.get('exttag') || '';
const only = (q.get('extviews') || '').split(',').filter(Boolean);
const P = Math.PI;
const VIEWS = [
  {
    id: 'koban', region: 'koban', variant: { time: 'night', weather: 'rain' },
    game: { feet: [5.1, 0, 6.35], yaw: 0, pitch: 0.12 },
    rat: { pos: [5.32, 0.09, 6.62], target: [5.08, 0.62, 7.12] },
    near: { pos: [5.42, 0.85, 6.5], target: [5.1, 0.78, 7.12] },
  },
  {
    id: 'pachinko', region: 'pachinko', variant: { time: 'night', weather: 'clear' },
    game: { feet: [14.85, 0, 11.3], yaw: P / 2, pitch: 0.12 },
    rat: { pos: [15.08, 0.09, 11.05], target: [15.55, 0.62, 11.32] },
    near: { pos: [14.92, 0.85, 11.0], target: [15.52, 0.76, 11.3] },
  },
  {
    id: 'kujo', region: 'kujo_facility', variant: { time: 'night', weather: 'clear' },
    game: { feet: [8.25, 0, 9.4], yaw: P / 2, pitch: 0.12 },
    rat: { pos: [8.5, 0.09, 9.12], target: [8.95, 0.25, 9.4] },
    near: { pos: [8.3, 0.5, 9.05], target: [8.92, 0.32, 9.4] },
  },
  // P7-280: the harbor warehouse's three (the dock door's wall, the west door's, the south wall's portal column); one load.
  ...[
    ['dock', { feet: [22.7, 0, 17.0], yaw: 0, pitch: 0.12 }, [23.2, 17.5], [22.98, 17.95]],
    ['west', { feet: [7.0, 0, 11.05], yaw: -P / 2, pitch: 0.12 }, [6.5, 11.3], [6.05, 11.05]],
    ['south', { feet: [18.0, 0, 3.2], yaw: P, pitch: 0.12 }, [18.25, 2.75], [18.0, 2.25]],
  ].map(([id, game, eye, wall]) => ({
    id: `harbor_${id}`, region: 'harbor', variant: { time: 'night', weather: 'storm' }, game,
    rat: { pos: [eye[0], 0.09, eye[1]], target: [wall[0], 0.62, wall[1]] },
    near: { pos: [eye[0] + (eye[0] - wall[0]) * 0.1, 0.85, eye[1] + (eye[1] - wall[1]) * 0.1], target: [wall[0], 0.78, wall[1]] },
  })),
];
let loaded = '';
const grounded = () => D.state().player && D.state().player.grounded;
try {
  for (const v of VIEWS.filter((x) => !only.length || only.includes(x.id))) {
    const key = `${v.region}/${v.variant.time}/${v.variant.weather}`;
    if (key !== loaded) {
      await D.loadRegion(v.region, v.variant);
      await S.until(`region ${v.region}`, () => D.state().region === v.region && (!D.state().player || grounded()), 25);
      loaded = key;
    }
    D.region('aiCones', { on: false });
    await S.waitSim(1.0);
    if (!D.region('cameraPlace', v.game)) log.push(`${v.id}: cameraPlace failed`);
    await S.waitSim(0.8);
    D.hud(false);
    await S.frames(3);
    await window.__shot(`ext_${v.id}_game${tag}`);
    for (const k of ['rat', 'near']) {
      D.setCamera(v[k]);
      await S.waitSim(0.3);
      await S.frames(3);
      await window.__shot(`ext_${v.id}_${k}${tag}`);
    }
    const draws = await D.region('drawStats');
    log.push(`${v.id}: draws ${JSON.stringify(draws).slice(0, 200)}`);
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
