// Morning views (P6-038). Page-side, async body. Stills from rat height: shotengai day clear (the morning is on by itself) from
// five poses, the rooftops day clear with region('morning', {on: true}) from three. Quotes the bake and drawStats of each region.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const shots = [];
const sum = (st) => Object.values(st?.passes ?? {}).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
const place = async (name, feet, yaw, pitch) => {
  D.region('cameraPlace', { feet, yaw, pitch });
  await S.frames(50);
  await S.shot(name);
  shots.push(name);
};
try {
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.loadRegion('shotengai', { time: 'day', weather: 'clear' });
  await S.until('arcade loaded', () => D.state().region === 'shotengai' && player() && player().grounded, 25);
  D.hud(false);
  D.region('aiCones', { on: false });
  const mo = D.region('morning');
  if (!mo) return fail('no morning in the arcade');
  const b = D.region('bake');
  note(`shotengai day: bake ${b?.state} ${b?.hash}, morning ${JSON.stringify(mo)}`);
  await place('morning_sg_noren', [4.0, 0, 0.8], 2.6, 0.12);
  await place('morning_sg_puddle', [8.3, 0, -1.6], -0.7, 0.2);
  await place('morning_sg_shops', [14.5, 0, 1.6], 2.0, 0.15);
  await place('morning_sg_debris', [5.0, 0, 1.2], 0.08, 0.5);
  await place('morning_sg_east', [33, 0, 0.5], 1.7, 0.12);
  const onFloor = (m) => m.cameos.filter((c) => !c.pos || c.floor === null || Math.abs(c.floor - c.pos[1]) > 0.3);
  if (onFloor(mo).length) return fail(`cameo off the floor: ${JSON.stringify(onFloor(mo))}`);
  note(`shotengai day drawStats ${JSON.stringify(sum(await D.region('drawStats')))}`);
  await D.loadRegion('rooftops', { time: 'day', weather: 'clear' });
  await S.until('roofs loaded', () => D.state().region === 'rooftops' && player() && player().grounded, 25);
  D.hud(false);
  const b0 = D.region('bake');
  const ro = D.region('morning', { on: true });
  if (!ro) return fail('no morning on the roofs');
  await S.frames(20);
  const b1 = D.region('bake');
  note(`rooftops day: bake ${b0?.state} ${b0?.hash} -> with the morning ${b1?.state} ${b1?.hash}, morning ${JSON.stringify(ro)}`);
  if (b0?.hash !== b1?.hash) return fail('the morning changed the rooftops bake hash');
  await place('morning_rt_puddle', [3.5, 0, 3.2], 2.3, 0.15);
  await place('morning_rt_skyline', [21.0, 0, 9.0], 2.4, 0.12);
  await place('morning_rt_tank', [12.3, -1.4, 3.2], 1.1, 0.18);
  if (onFloor(ro).length) return fail(`cameo off the floor: ${JSON.stringify(onFloor(ro))}`);
  note(`rooftops day drawStats ${JSON.stringify(sum(await D.region('drawStats')))}`);
  return { ok: true, log, shots };
} catch (e) {
  return fail(String(e && e.stack ? e.stack : e));
}
