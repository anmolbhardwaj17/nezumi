// P7-177 rooftops by day dressing (M22), plus the same roofs at night in heavy rain (M30) and on the morning after (M50).
// Page-side script (async function body). Rat height views with the real follow camera (`cameraPlace`), the HUD hidden,
// the flying crows taken out and the region's visual clock held: day clear rt_dress_day_<view> (start, west, laundry,
// crates, roof_b, cable, roof_c, nest), night heavy rain rt_dress_rain_<start|roof_b|cable|roof_c> and the morning
// (region('morning', {on: true})) rt_dress_morning_<puddle|skyline|tank>. Checks: every view's camera is clear, the
// dressing is built (region('rooftopsDress')) and the day view's draw calls stay under 250 (drawStats, quoted). The page
// query rtBefore=1 (NEZUMI_QUERY) shoots the same views as rt_dress_before_<...> without the dressing check.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const P = Math.PI;
const BEFORE = new URLSearchParams(location.search).get('rtBefore') === '1';
const pre = BEFORE ? 'rt_dress_before_' : 'rt_dress_';
const sum = (st) => Object.values(st?.passes ?? {}).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
const DAY = [
  { name: 'start', feet: [2.0, 0, 0.75], yaw: 0.3, pitch: 0.1 },
  { name: 'west', feet: [3.2, 0, 3.4], yaw: -1.25, pitch: 0.02 },
  { name: 'laundry', feet: [3.0, 0, 9.6], yaw: 0.35, pitch: 0.14 },
  { name: 'crates', feet: [1.9, 0, 9.3], yaw: -0.2, pitch: 0.2 },
  { name: 'roof_b', feet: [10.4, -1.4, 1.6], yaw: 0.55, pitch: 0.1 },
  { name: 'cable', feet: [15.2, 0.9, 10.0], yaw: P / 2, pitch: 0.05 },
  { name: 'roof_c', feet: [19.6, 0, 3.6], yaw: 0.9, pitch: 0.06 },
  { name: 'nest', feet: [14.25, 0.9, 10.75], yaw: -0.9, pitch: 0.08 },
];
const RAIN = ['start', 'roof_b', 'cable', 'roof_c'];
const MORNING = [
  { name: 'puddle', feet: [3.5, 0, 3.2], yaw: 2.3, pitch: 0.15 },
  { name: 'skyline', feet: [21.0, 0, 9.0], yaw: 2.4, pitch: 0.12 },
  { name: 'tank', feet: [12.3, -1.4, 3.2], yaw: 1.1, pitch: 0.18 },
];
const load = async (time, weather) => {
  await D.loadRegion('rooftops', { time, weather });
  await S.until('roofs loaded', () => D.state().region === 'rooftops' && D.state().player && D.state().player.grounded, 25);
  for (const id of ['crow_a', 'crow_b', 'crow_c']) D.region('crows', { op: 'remove', id });
  D.region('aiCones', { on: false });
  await S.waitSim(1.0);
};
const shoot = async (tag, v) => {
  if (!D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch })) bad.push(`${tag} ${v.name}: cameraPlace failed`);
  await S.waitSim(0.7);
  const ci = D.region('cameraInfo');
  if (!ci || ci.clear === false) bad.push(`${tag} ${v.name}: camera not clear`);
  log.push(`${tag} ${v.name}: light ${D.state().player.light}, camera ${ci && ci.pos ? ci.pos.map((x) => +x.toFixed(2)) : '-'}`);
  D.hud(false);
  await S.shot(`${pre}${tag}_${v.name}`);
  D.hud(true);
};
try {
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: false });
  await load('day', 'clear');
  const dress = D.region('rooftopsDress');
  log.push(`dressing: ${JSON.stringify(dress)}`);
  if (!BEFORE && !(dress && dress.pieces > 0)) bad.push('no rooftops dressing (region rooftopsDress)');
  const bake = D.region('bake');
  log.push(`day bake ${bake?.state} ${bake?.hash}`);
  D.region('visualClock', { at: 12.4 });
  for (const v of DAY) await shoot('day', v);
  D.region('cameraPlace', DAY[0]);
  await S.waitSim(0.5);
  const st = sum(await D.region('drawStats'));
  log.push(`day start drawStats ${JSON.stringify(st)}`);
  if (st.calls >= 250) bad.push(`day start view: ${st.calls} draw calls (budget 250)`);
  D.region('visualClock', { at: null });
  await load('night', 'heavy_rain');
  D.region('visualClock', { at: 12.4 });
  for (const n of RAIN) await shoot('rain', DAY.find((v) => v.name === n));
  log.push(`rain start drawStats ${JSON.stringify(sum(await D.region('drawStats')))}`);
  D.region('visualClock', { at: null });
  await load('day', 'clear');
  const mo = D.region('morning', { on: true });
  if (!mo) bad.push('no morning on the roofs');
  await S.frames(20);
  D.region('visualClock', { at: 12.4 });
  for (const v of MORNING) await shoot('morning', v);
  D.region('visualClock', { at: null });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary: { log, dress } };
} catch (e) {
  D.region('visualClock', { at: null });
  return { ok: false, reason: String(e && e.stack ? e.stack : e), log };
}
