// P7-202 quality_live_switch: a preset switch in the settings mid play applies in full, at once. Page-side script (the
// body of an async function); the scenario boots with ?quality=low (the stored setting stays Medium).
// 1. The query boot: a pick of Medium (the stored value already) must switch the running Low page to Medium.
// 2. In the ramen kitchen at night in the rain (the window shaft's motes, the floor's puddle set), Low -> High -> Low ->
//    High -> Low, all live: on High the motes draw and the puddle set has its planar reflection; on Low neither, and the
//    reflection's render target is freed (GPU texture MB back to the first Low count, live geometries back too).
// Shots: qls_low and qls_high, the same view (the window shaft and the puddles by the drain) after a live switch.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const applied = () => D.ui('state').applied.quality;

const pick = async (q) => {
  D.ui('setting', { path: 'graphics.quality', value: q });
  await S.until(`quality ${q} applied`, () => applied() === q, 2).catch(() => null);
  await S.waitSim(0.8); // frames on the rebuilt post stack (the motes ease in, the reflection renders)
  return applied();
};

if (new URLSearchParams(location.search).get('quality') !== 'low') return fail('the scenario must boot with ?quality=low');
if (applied() !== 'low') return fail(`booted on ${applied()}, not low`);
const stored = D.ui('state').settings.graphics.quality;
note(`boot: running low, stored ${stored}`);
if (stored === 'low') return fail('the stored setting is low: the query boot case needs another stored value');

await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'rain' });
await S.until('kitchen loaded', () => D.state().region === 'ramen_kitchen' && D.state().player && D.state().player.grounded, 20);

// 1. The query boot case.
const got = await pick(stored);
if (got !== stored) return fail(`quality ${stored} not applied after a ?quality=low boot (running ${got})`);
note(`query boot: picked ${stored}, running ${got}`);

// The view: the window shaft's motes over the far wall, the drain and the puddle set on the tile beside the rat.
const VIEW = { feet: [0.2, 0, -0.2], yaw: -0.95, pitch: 0.12 };
const place = async () => {
  if (!D.region('cameraPlace', VIEW)) throw new Error('cameraPlace failed');
  await S.waitSim(0.8);
};

const read = () => {
  const v = D.region('volumes', {});
  const r = D.region('reflections', {});
  const m = D.region('memory');
  return { motes: v.motes.drawn, puddles: r.puddles, geo: m.liveGeometries, texMB: m.textureMB, rbMB: m.renderbufferMB };
};

const rows = [];
let lowFirst = null;
const order = ['low', 'high', 'low', 'high', 'low'];
for (let i = 0; i < order.length; i++) {
  const q = order[i];
  const a = await pick(q);
  if (a !== q) return fail(`quality ${q} not applied (running ${a})`);
  await place();
  const r = read();
  rows.push({ q, ...r });
  note(`${q}: motes ${r.motes}, puddles ${JSON.stringify(r.puddles)}, live geometries ${r.geo}, texture MB ${r.texMB}, renderbuffer MB ${r.rbMB}`);
  if (!r.puddles) return fail('no puddle report from region(reflections)');
  if (q === 'high') {
    if (!(r.motes > 0)) return fail(`High after a live switch draws no motes (${r.motes})`);
    if (!(r.puddles.planar > 0)) return fail(`High after a live switch has no planar puddle reflection (${JSON.stringify(r.puddles)})`);
  } else {
    if (r.motes !== 0) return fail(`Low still draws ${r.motes} motes`);
    if (r.puddles.planar !== 0) return fail(`Low still has ${r.puddles.planar} planar puddle reflections`);
    if (lowFirst === null) lowFirst = r;
    else {
      // The reflection's target and geometry were freed: back to the first Low counts (a small slack for a texture
      // upload in flight would hide a 1024 px target, 4 MB: none allowed past 0.5 MB).
      if (r.geo > lowFirst.geo) return fail(`live geometries grew after High -> Low: ${r.geo} vs ${lowFirst.geo}`);
      if (lowFirst.texMB >= 0 && r.texMB > lowFirst.texMB + 0.5) return fail(`texture MB grew after High -> Low: ${r.texMB} vs ${lowFirst.texMB}`);
      if (lowFirst.rbMB >= 0 && r.rbMB > lowFirst.rbMB + 0.5) return fail(`renderbuffer MB grew after High -> Low: ${r.rbMB} vs ${lowFirst.rbMB}`);
    }
  }
  // The shots, once each: the same view on Low (the first) and on High (the first live switch up).
  if (i <= 1) {
    D.hud(false);
    D.region('visualClock', { at: 40 });
    await S.frames(2);
    await window.__shot(`qls_${q}`);
    D.region('visualClock', { at: null });
    D.hud(true);
  }
}
const highs = rows.filter((r) => r.q === 'high');
if (highs.length === 2 && highs[1].geo > highs[0].geo) return fail(`live geometries grew between the two High rounds: ${highs[1].geo} vs ${highs[0].geo}`);
if (highs.length === 2 && highs[0].texMB >= 0 && highs[1].texMB > highs[0].texMB + 0.5) return fail(`texture MB grew between the two High rounds: ${highs[1].texMB} vs ${highs[0].texMB}`);
return { ok: true, log, summary: { rows } };
