// P6-021: kujo_facility.loading_dock and harbor.facility_gate, linked both ways through the connector conn_facility_harbor (M44's way out, M46's
// way in). Page side (async function body), lockstep.
//   1. The facility at night in the storm: its links list loading_dock > harbor. One first trip walked with real input (`travel` style walk is
//      the call the mission's link trigger makes): the rat crosses the culvert by the stick, the harbor is built in the background before it
//      reaches the far end, it arrives on facility_gate. Times: the sim seconds of the walk (10 to 20 s), every wall frame of the run, the
//      loading screen's time on screen (under 250 ms).
//   2. A repeat trip back from the harbor: the save has the crossing: short, under 5 s.
//   3. Eight prisoners walk the culvert behind Haru (no pole, line or cord asked of them): all eight follow to the far half.
//   4. Three round trips: memory exact.
// FAILS on a missing link, a trip that does not go through the connector, a wrong arrival, a stuck walk, a load screen over 250 ms, a slow
// trip, a lost prisoner, memory growth. Shots facility_harbor_*.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const summary = {};
const ID = 'conn_facility_harbor';
const near = (p, q, tol = 0.35) => !!p && !!q && Math.hypot(p[0] - q[0], p[2] - q[2]) < tol;
const fail = (reason) => ({ ok: false, reason, log, summary });
const anchor = (name) => D.region('anchorPos', { name });
const region = () => D.state().region;
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes'];
const mem = async () => {
  await S.frames(6);
  return D.region('memory');
};
const camYaw = () => D.region('cameraYaw');
const steer = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz) || 1;
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
// The loading screen's time on screen (wall ms), and the longest wall frame.
const watch = { screen: 0, on: 0, longest: 0, last: 0, stop: false };
const tick = (t) => {
  if (watch.stop) return;
  if (watch.last) watch.longest = Math.max(watch.longest, t - watch.last);
  watch.last = t;
  const ui = D.ui('state');
  const showing = !!(ui && ui.loading && (ui.loading.visible ?? ui.loading.on ?? ui.loading.showing));
  if (showing && !watch.on) watch.on = t;
  if (!showing && watch.on) {
    watch.screen = Math.max(watch.screen, t - watch.on);
    watch.on = 0;
  }
  requestAnimationFrame(tick);
};
/** Walks the culvert toward anchor `end` by the stick, along its centre line (read from `connectorLayout`), `shots` by the seconds walked. */
const walkTo = async (end, shots = {}, o = {}) => {
  const t0 = S.clock().t;
  const route = D.region('connectorLayout').route;
  const goal = anchor(end);
  const dirUp = Math.hypot(route[0][0] - goal[0], route[0][1] - goal[2]) < Math.hypot(route[route.length - 1][0] - goal[0], route[route.length - 1][1] - goal[2]);
  const done = new Set();
  for (let i = 0; i < 8000 && region() === ID; i++) {
    const p = D.state().player.pos;
    const sec = S.clock().t - t0;
    if (o.until && sec >= o.until) break;
    let best = 0;
    let bd = Infinity;
    route.forEach((q, k) => {
      const d = Math.hypot(q[0] - p[0], q[1] - p[2]);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    const t = route[Math.max(0, Math.min(route.length - 1, best + (dirUp ? -2 : 2)))];
    steer(t[0] - p[0], t[1] - p[2], o.mag ?? 1);
    for (const [at, name] of Object.entries(shots)) {
      if (!done.has(at) && sec > Number(at)) {
        done.add(at);
        log.push(`shot ${name}: rat ${JSON.stringify(p.map((n) => +n.toFixed(2)))} cam ${JSON.stringify(D.region('cameraInfo')).slice(0, 260)}`);
        await S.shot(name);
      }
    }
    if (sec > 45) break;
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  return +(S.clock().t - t0).toFixed(2);
};
const player = () => D.state().player;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.loadRegion('kujo_facility', { time: 'night', weather: 'storm' });
  await S.until('the facility loaded', () => region() === 'kujo_facility' && D.state().player, 30);
  await S.waitSim(1.0);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`facility links ${links.join(',')}`);
  if (!links.includes('loading_dock>harbor')) return fail(`the facility has no harbor link: ${links}`);
  D.region('connectorSeen', { id: ID, seen: false });
  await S.freshStart('dock_lip', 0.4);
  await S.shot('facility_harbor_lip');
  requestAnimationFrame(tick);

  // 1. The first trip, walked.
  const seen = new Set();
  const watchRegion = setInterval(() => seen.add(region()), 5);
  const trip = D.region('travel', { via: 'loading_dock', style: 'walk' });
  await S.until('in the connector', () => region() === ID && D.state().player && D.state().player.grounded, 30);
  await S.waitSim(0.4);
  log.push(`in the culvert: ${JSON.stringify(D.state().player.pos)}`);
  const sec = await walkTo('to_harbor', { 1.5: 'facility_harbor_start', 5: 'facility_harbor_grate', 8.5: 'facility_harbor_bend', 11: 'facility_harbor_end' });
  const t1 = await trip;
  clearInterval(watchRegion);
  log.push(`trip ${JSON.stringify({ to: t1?.to, spawn: t1?.spawn, connector: t1?.connector ? { id: t1.connector.id, mode: t1.connector.mode, result: t1.connector.result, seconds: t1.connector.seconds } : null })}`);
  if (!t1 || t1.to !== 'harbor' || t1.spawn !== 'facility_gate') return fail(`bad trip out ${JSON.stringify(t1)}`);
  if (!t1.connector || t1.connector.id !== ID || t1.connector.result !== 'arrived') return fail(`the trip did not go through the connector: ${JSON.stringify(t1.connector)}`);
  if (!seen.has(ID)) return fail(`the connector was never current: ${[...seen]}`);
  await S.waitSim(0.6);
  const gate = anchor('facility_gate');
  if (region() !== 'harbor' || !near(D.state().player.pos, gate, 0.8)) return fail(`harbor arrival wrong: ${region()} ${JSON.stringify(D.state().player?.pos)} vs ${JSON.stringify(gate)}`);
  await S.shot('facility_harbor_arrival');
  watch.stop = true;
  summary.first = { sec, mode: t1.connector.mode, loadScreenMs: Math.round(watch.screen), longestFrameMs: Math.round(watch.longest), marks: D.region('connector')?.last?.marks ?? D.region('connector')?.marks ?? null };
  log.push(`first ${JSON.stringify(summary.first)}`);
  if (sec < 10 || sec > 20) return fail(`the first trip took ${sec} s (10 to 20 s)`);
  if (watch.screen > 250) return fail(`a loading screen for ${Math.round(watch.screen)} ms`);

  // 2. A repeat trip back: short.
  const hl = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`harbor links ${hl.join(',')}`);
  if (!hl.includes('facility_gate>kujo_facility')) return fail(`the harbor has no facility link: ${hl}`);
  const back = D.region('travel', { via: 'facility_gate', style: 'walk' });
  await S.until('in the connector again', () => region() === ID && D.state().player && D.state().player.grounded, 30);
  await S.waitSim(0.3);
  const slow = new URLSearchParams(location.search).get('harborSlow') === '1';
  const secBack = await walkTo('to_facility', {}, slow ? { mag: 0.3 } : {});
  const t2 = await back;
  if (!t2 || t2.to !== 'kujo_facility' || t2.connector?.mode !== 'short') return fail(`bad trip back ${JSON.stringify({ to: t2?.to, mode: t2?.connector?.mode })}`);
  // P7-238: the 5 s limit is for the WALK. A trip cannot hand over before the next region is built (`readyAfter`, sim s from the
  // trip's start), so on a loaded machine the rat stood at the exit waiting for the build (7.2 and 8.6 s with 20+ other jobs).
  // `seconds` is the sim time the rat was at the exit AND the region ready: when it is within 0.3 s of `readyAfter` the build
  // set the time and the walk is not judged (its length shows when the walk is the slower of the two). A walk that is slow while
  // the build was ready long before still fails (negative control: NEZUMI_QUERY=harborSlow=1 walks at 0.3 stick).
  const rec = t2.connector;
  const loadBound = typeof rec.readyAfter === 'number' && typeof rec.seconds === 'number' && rec.seconds - rec.readyAfter < 0.3;
  summary.repeat = { sec: secBack, atExit: rec.seconds, readyAfter: rec.readyAfter, loadBound, mode: rec.mode };
  log.push(`repeat ${JSON.stringify(summary.repeat)}`);
  if (typeof rec.seconds !== 'number' || typeof rec.readyAfter !== 'number') return fail(`the trip record has no seconds and readyAfter: ${JSON.stringify(rec)}`);
  if (!loadBound && rec.seconds > 5) return fail(`the repeat walk took ${rec.seconds} s to the exit (the region was ready after ${rec.readyAfter} s)`);
  if (loadBound && rec.readyAfter > 30) return fail(`the next region needed ${rec.readyAfter} s to build`);
  await S.waitSim(0.6);
  if (region() !== 'kujo_facility' || !near(D.state().player.pos, anchor('loading_dock'), 0.8)) return fail(`facility arrival wrong: ${region()} ${JSON.stringify(D.state().player?.pos)}`);

  // 3. The line: eight prisoners behind Haru down the culvert, by a full trip's walk.
  const line = D.region('travel', { via: 'loading_dock', style: 'walk', mode: 'full' });
  await S.until('in the connector for the line', () => region() === ID && D.state().player && D.state().player.grounded, 30);
  await S.waitSim(0.4);
  const start = D.state().player.pos;
  const yaw = D.state().player.yaw;
  D.region('prisoners', { op: 'spawn', follow: true, rats: Array.from({ length: 8 }, (_, i) => ({ id: `prisoner_${i + 1}`, at: [start[0] - Math.sin(yaw) * 0.05, 0, start[2] - Math.cos(yaw) * 0.05], yaw })) });
  await S.waitSim(0.3);
  await walkTo('to_harbor', {}, { until: 8.5, mag: 0.72 });
  await S.waitSim(2.5);
  const info = D.region('prisoners', { op: 'info' });
  const rats = info?.rats ?? info?.prisoners ?? info?.pups ?? [];
  const here = D.state().player.pos;
  const dists = rats.map((r) => +Math.hypot(r.pos[0] - here[0], r.pos[2] - here[2]).toFixed(2));
  summary.line = { n: rats.length, maxBehind: dists.length ? Math.max(...dists) : null, states: [...new Set(rats.map((r) => r.state))] };
  log.push(`line ${JSON.stringify(summary.line)} walked to ${JSON.stringify(here.map((n) => +n.toFixed(2)))}`);
  await S.shot('facility_harbor_line');
  if (rats.length !== 8) return fail(`expected 8 prisoners, got ${JSON.stringify(info).slice(0, 300)}`);
  if (Math.max(...dists) > 3.2) return fail(`the line fell behind: ${dists.join(', ')}`);
  D.region('prisoners', { op: 'remove' });
  // On to the harbor.
  await walkTo('to_harbor');
  await line;
  await S.waitSim(0.5);
  if (region() !== 'harbor') return fail(`the line's walk did not reach the harbor (${region()})`);

  // 4. Round trips, memory exact.
  await D.region('travel', { via: 'facility_gate' });
  const base = await mem();
  for (let i = 0; i < 3; i++) {
    await D.region('travel', { via: 'loading_dock' });
    await D.region('travel', { via: 'facility_gate' });
  }
  const after = await mem();
  const grew = KEYS.filter((k) => typeof base?.[k] === 'number' && after?.[k] !== base[k]).map((k) => `${k} ${base[k]} > ${after[k]}`);
  summary.memory = Object.fromEntries(KEYS.map((k) => [k, [base?.[k] ?? null, after?.[k] ?? null]]));
  log.push(`memory ${JSON.stringify(summary.memory)}`);
  if (grew.length) return fail(`memory grew over 3 round trips: ${grew.join(', ')}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  D.input('move', [0, 0]);
  return fail(String(e && e.message ? e.message : e));
}
