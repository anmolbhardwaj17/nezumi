// P7-381 quality_live_rain: the effects a region chose per preset at build time switch live (the rest of P7-202's work).
// Page-side script (async function body); the scenario boots with ?quality=low.
//   kurosawa_hq (storm): the parapet spray is not built on Low, built and thrown on High, freed on the way back to Low.
//   kujo_facility (storm, sprinklers staged): the sprinkler streaks and the dock's rain column follow the preset in place.
//   facility_lab (sprinklers staged): the sprinkler streaks follow the preset.
// Each region goes Low -> High -> Low; geometry and texture counts after the way down are back to the first Low.
// Shots: qlr_kurosawa_high (the roof's spray after a live switch), qlr_kujo_high (the rain after a live switch).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const applied = () => D.ui('state').applied.quality;
const pick = async (q) => {
  D.ui('setting', { path: 'graphics.quality', value: q });
  await S.until(`quality ${q} applied`, () => applied() === q, 2).catch(() => null);
  await S.waitSim(2.5);
  return applied();
};
const mem = () => {
  const m = D.region('memory');
  return { geo: m.liveGeometries, texMB: m.textureMB };
};
const sameCounts = (what, now, first) => {
  if (now.geo > first.geo) return `${what}: live geometries grew after High -> Low: ${now.geo} vs ${first.geo}`;
  if (first.texMB >= 0 && now.texMB > first.texMB + 0.5) return `${what}: texture MB grew after High -> Low: ${now.texMB} vs ${first.texMB}`;
  return null;
};
const load = async (id, v) => {
  await D.loadRegion(id, v);
  await S.until(`${id} loaded`, () => D.state().region === id && D.state().player && D.state().player.grounded, 20);
  await S.waitSim(1);
};

if (new URLSearchParams(location.search).get('quality') !== 'low') return fail('the scenario must boot with ?quality=low');
const rows = {};

// ---- kurosawa_hq
await load('kurosawa_hq', { time: 'night', weather: 'storm' });
if ((await pick('low')) !== 'low') return fail('could not hold low');
const sp = () => D.region('spray');
let first = null;
for (const q of ['low', 'high', 'low']) {
  if ((await pick(q)) !== q) return fail(`quality ${q} not applied`);
  const s = sp();
  const m = mem();
  note(`kurosawa_hq ${q}: spray ${JSON.stringify(s)}, live geometries ${m.geo}, texture MB ${m.texMB}`);
  rows[`kurosawa_${q}${first && q === 'low' ? '_again' : ''}`] = { spray: s, ...m };
  if (!s || !s.stormy) return fail('kurosawa_hq is not stormy: no spray to read');
  if (q === 'high') {
    if (!s.built || !s.inScene) return fail(`High after a live switch has no spray in the scene (${JSON.stringify(s)})`);
    if (!(s.thrown > 0)) return fail(`High's spray threw no burst in 2.5 s of sim (${JSON.stringify(s)})`);
    D.hud(false);
    D.region('cameraPlace', { feet: [17.4, 0, 9.5], yaw: Math.PI / 2, pitch: 0.15 }); // the lee side's coping, the spray blown east
    await S.waitSim(1.2);
    await window.__shot('qlr_kurosawa_high');
    D.hud(true);
  } else {
    if (s.built) return fail(`Low still has the spray (${JSON.stringify(s)})`);
    if (first === null) first = m;
    else {
      const bad = sameCounts('kurosawa_hq', m, first);
      if (bad) return fail(bad);
    }
  }
}

// ---- kujo_facility and facility_lab
for (const id of ['kujo_facility', 'facility_lab']) {
  await load(id, { time: 'night', weather: id === 'kujo_facility' ? 'storm' : 'clear' });
  if ((await pick('low')) !== 'low') return fail('could not hold low');
  D.region('facility', { stage: { sprinklers: true } });
  await S.waitSim(1);
  const read = () => {
    const f = D.region('facility', {});
    const r = f.sprinklers.rain;
    const st = id === 'kujo_facility' ? D.region('storm', {}) : null;
    const dock = st && st.columns ? st.columns.find((c) => c.id === 'kujo_dock_rain') : null;
    return { on: r.on, want: r.want, drawn: r.streaks, built: r.built, dock: dock ? dock.count : null };
  };
  let firstL = null;
  let lowWant = null;
  let highWant = null;
  for (const q of ['low', 'high', 'low']) {
    if ((await pick(q)) !== q) return fail(`quality ${q} not applied`);
    const r = read();
    const m = mem();
    note(`${id} ${q}: ${JSON.stringify(r)}, live geometries ${m.geo}, texture MB ${m.texMB}`);
    rows[`${id}_${q}${firstL && q === 'low' ? '_again' : ''}`] = { ...r, ...m };
    if (!r.on) return fail(`${id}: the sprinklers are not raining after the stage`);
    if (r.drawn !== r.want) return fail(`${id} ${q}: drawn ${r.drawn} is not the share for the preset ${r.want}`);
    if (q === 'high') {
      highWant = r.want;
      if (!(r.want > (lowWant ?? Infinity))) return fail(`${id}: High's streaks ${r.want} not above Low's ${lowWant}`);
      if (r.want > r.built) return fail(`${id}: High wants ${r.want} but only ${r.built} are built`);
      if (id === 'kujo_facility' && r.dock !== 320) return fail(`kujo_facility High: the dock rain column draws ${r.dock}, not 320`);
      if (id === 'kujo_facility') {
        D.hud(false);
        D.region('cameraPlace', { feet: [13.2, 0, 13.4], yaw: Math.PI / 2 + 0.2, pitch: 0.1 }); // the hall under the sprinklers
        await S.waitSim(1);
        await window.__shot('qlr_kujo_high');
        D.hud(true);
      }
    } else if (firstL === null) {
      firstL = m;
      lowWant = r.want;
      if (id === 'kujo_facility' && r.dock !== 140) return fail(`kujo_facility Low: the dock rain column draws ${r.dock}, not 140`);
    } else {
      if (r.want !== lowWant) return fail(`${id}: Low's streaks after High -> Low are ${r.want}, not ${lowWant}`);
      if (id === 'kujo_facility' && r.dock !== 140) return fail(`kujo_facility Low again: the dock rain column draws ${r.dock}, not 140`);
      const bad = sameCounts(id, m, firstL);
      if (bad) return fail(bad);
    }
  }
}
return { ok: true, log, summary: { rows } };
