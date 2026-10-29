// P4-026: the region links in the past era (M24's way out, M28's way to the alley), as young Tetsu. Page-side script (async
// function body), lockstep. Uses the real travel path (`region('travel')`, the same as a mission's walk-on link):
//   A  ramen_kitchen past day rain: back_door_gap arrives on back_alley.kitchen_back_door, and kitchen_back_door back on
//      ramen_kitchen.back_door_gap. Twice.
//   B  den past night storm: drain_exit arrives on back_alley.drain_entrance (the alley floods in the storm), and
//      drain_entrance (to the den) back on den.drain_exit. Twice.
// Every arrival must still be the past era with the flashback look (the variant rides along the link), its time and weather
// kept, the past slot's bake applied, the player young Tetsu, and the rat on the arrival anchor. Region leak exact: after
// the second round trip the geometries, textures, programs and colliders back in the start region equal the first's.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log, summary: { log } });
const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const near = (p, a, tol = 0.3) => p && a && Math.hypot(p[0] - a[0], p[2] - a[2]) < tol && Math.abs(p[1] - a[1]) < 0.15;
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds'];
/** The entries of two gpuTextures summaries that differ (`+n key` more now, `-n key` fewer). */
const texDiff = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].map((k) => [k, (y[k] ?? 0) - (x[k] ?? 0)]).filter(([, d]) => d !== 0).map(([k, d]) => `${d > 0 ? '+' : ''}${d} ${k}`).sort();
const grounded = () => D.state().player && (D.state().player.grounded || D.state().player.mode === 'swim');

const arrived = async (region, anchor, variant) => {
  await S.until(`in ${region}`, () => D.state().region === region && grounded(), 20);
  await frames(5);
  const at = D.region('anchorPos', { name: anchor });
  const p = D.state().player.pos;
  const look = D.region('flashbackLook') || {};
  const bake = D.region('bake') || {};
  const pl = D.region('playerLoadout') || {};
  log.push(`${region}.${anchor}: at ${p.map((x) => +x.toFixed(2)).join(',')}, era ${look.era}, grade ${look.grade}, bake ${bake.time} ${bake.state}, rat ${pl.variant}`);
  if (!near(p, at)) return `not on ${region}.${anchor}: ${JSON.stringify(p)} vs ${JSON.stringify(at)}`;
  if (look.era !== 'past' || !look.flashback || look.grade !== 'flashback') return `${region}: the flashback look was lost over the link ${JSON.stringify(look)}`;
  const di = region === 'den' ? D.region('denInfo') : region === 'back_alley' ? D.region('backAlleyInfo') : D.region('kitchenInfo');
  if (!di || di.era !== 'past' || di.time !== variant.time || di.weather !== variant.weather) return `${region}: built as ${JSON.stringify(di && { era: di.era, time: di.time, weather: di.weather })}, want past ${variant.time} ${variant.weather}`;
  if (bake.state !== 'applied' || bake.time !== `past_${variant.time}`) return `${region}: bake ${bake.time} ${bake.state}`;
  if (pl.variant !== 'young_tetsu') return `${region}: the player is ${pl.variant}`;
  return null;
};

const roundTrips = async (start, startAnchor, via, other, otherAnchor, back, variant) => {
  await D.loadRegion(start, { ...variant, era: 'past' });
  await S.until(`at ${start}`, () => D.state().region === start && grounded(), 20);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`${start} links ${links.join(', ')}`);
  if (!links.includes(`${via}>${other}`)) return `no ${via} > ${other} link in ${start} (${links.join(', ')})`;
  const mems = [];
  const texs = [];
  for (let round = 0; round < 2; round++) {
    const out = await D.region('travel', { via, to: other });
    log.push(`out ${JSON.stringify(out)}`);
    if (!out || out.to !== other || out.spawn !== otherAnchor) return `bad travel ${start}.${via}: ${JSON.stringify(out)}`;
    const e1 = await arrived(other, otherAnchor, variant);
    if (e1) return e1;
    const ol = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
    if (!ol.includes(`${back}>${start}`)) return `no ${back} > ${start} link in ${other} (${ol.join(', ')})`;
    const home = await D.region('travel', { via: back, to: start });
    log.push(`back ${JSON.stringify(home)}`);
    if (!home || home.to !== start || home.spawn !== startAnchor) return `bad travel ${other}.${back}: ${JSON.stringify(home)}`;
    const e2 = await arrived(start, startAnchor, variant);
    if (e2) return e2;
    await frames(30);
    mems.push(D.region('memory'));
    texs.push(D.region('gpuTextures') || {});
  }
  const [a, b] = mems;
  const moved = KEYS.filter((k) => (b[k] ?? 0) !== (a[k] ?? 0));
  log.push(`${start} memory ${KEYS.map((k) => `${k} ${a[k]} -> ${b[k]}`).join(', ')}`);
  // P4-092: a moved texture count names the textures (gpuTextures by type, name and size) that came or went.
  const tdiff = texDiff(texs[0], texs[1]);
  if (tdiff.length) log.push(`${start} textures that moved: ${tdiff.join('; ')}`);
  if (moved.length > 0) return `memory moved over a round trip from ${start}: ${moved.map((k) => `${k} ${a[k]} -> ${b[k]}`).join(', ')}${tdiff.length ? ` (${tdiff.join('; ')})` : ''}`;
  return null;
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('playAs', { variant: 'young_tetsu' });
  const a = await roundTrips('ramen_kitchen', 'back_door_gap', 'back_door_gap', 'back_alley', 'kitchen_back_door', 'kitchen_back_door', { time: 'day', weather: 'rain' });
  if (a) return fail(a);
  const b = await roundTrips('den', 'drain_exit', 'drain_exit', 'back_alley', 'drain_entrance', 'drain_entrance', { time: 'night', weather: 'storm' });
  if (b) return fail(b);
  D.region('playAs', { variant: null });
  return { ok: true, log, summary: { log } };
} catch (e) {
  try { D.region('playAs', { variant: null }); } catch (_) { /* ignore */ }
  return fail(String(e && e.message ? e.message : e));
}
