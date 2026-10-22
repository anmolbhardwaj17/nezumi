// P4-022: inari_shrine.roof_eaves to rooftops.antenna and back. Page-side script (async function body), lockstep. Uses the
// real travel path (`region('travel')`, the same as a mission's walk-on link): roof_eaves (the link fires up the eave's
// old cable, `linkAt` eaves_cable_top: a climb and a cable, not a connector) arrives on the rooftops' antenna, then antenna
// (to the shrine) arrives back on roof_eaves. Two round trips: geometries, textures, programs and colliders after the
// second return to the shrine must equal the first's (exact: a leak through the link fails).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const near = (p, a, tol = 0.3) => p && a && Math.hypot(p[0] - a[0], p[2] - a[2]) < tol && Math.abs(p[1] - a[1]) < 0.1;
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds'];
const grounded = () => D.state().player && D.state().player.grounded;
try {
  await D.loadRegion('inari_shrine', { time: 'night', weather: 'fog' });
  await S.until('at the shrine', () => D.state().region === 'inari_shrine' && grounded(), 15);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`shrine links ${links.join(', ')}`);
  if (!links.includes('roof_eaves>rooftops')) return fail(`no roof_eaves > rooftops link (${links.join(', ')})`);
  // The walk-on spot of the link is up the eave cable (linkAt), not on the eave itself.
  const spots = D.region('linkSpots') || [];
  const spot = spots.find((s) => s.via === 'roof_eaves');
  const top = D.region('anchorPos', { name: 'eaves_cable_top' });
  log.push(`link spot ${JSON.stringify(spot)}`);
  if (!spot || !near(spot.pos, top, 0.01)) return fail(`the roof_eaves link does not fire on the eave cable (${JSON.stringify(spot)} vs ${JSON.stringify(top)})`);
  const mems = [];
  for (let round = 0; round < 2; round++) {
    const up = await D.region('travel', { via: 'roof_eaves' });
    log.push(`up ${JSON.stringify(up)}`);
    if (!up || up.to !== 'rooftops' || up.spawn !== 'antenna') return fail(`bad travel up ${JSON.stringify(up)}`);
    await S.until('on the rooftops', () => D.state().region === 'rooftops' && grounded(), 15);
    const an = D.region('anchorPos', { name: 'antenna' });
    if (!near(D.state().player.pos, an)) return fail(`not at antenna: ${JSON.stringify(D.state().player.pos)}`);
    const rl = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
    if (!rl.includes('antenna>inari_shrine')) return fail(`no antenna > inari_shrine link (${rl.join(', ')})`);
    await frames(5);
    const down = await D.region('travel', { via: 'antenna', to: 'inari_shrine' });
    log.push(`down ${JSON.stringify(down)}`);
    if (!down || down.to !== 'inari_shrine' || down.spawn !== 'roof_eaves') return fail(`bad travel down ${JSON.stringify(down)}`);
    await S.until('back at the shrine', () => D.state().region === 'inari_shrine' && grounded(), 15);
    const re = D.region('anchorPos', { name: 'roof_eaves' });
    if (!near(D.state().player.pos, re)) return fail(`not at roof_eaves: ${JSON.stringify(D.state().player.pos)}`);
    await frames(30);
    mems.push(D.region('memory'));
  }
  const [a, b] = mems;
  const grew = KEYS.filter((k) => (b[k] ?? 0) !== (a[k] ?? 0));
  log.push(`memory ${KEYS.map((k) => `${k} ${a[k]} -> ${b[k]}`).join(', ')}`);
  if (grew.length > 0) return fail(`memory moved over a round trip: ${grew.map((k) => `${k} ${a[k]} -> ${b[k]}`).join(', ')}`);
  return { ok: true, log, summary: { memory: b } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
