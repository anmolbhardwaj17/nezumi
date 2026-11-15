// P4-018: back_alley.roof_ladder to rooftops.ladder_top and back (P4-019: the alley's roof ladder is climbed, its link
// fires at the ladder's top, rooftops_ladder_climb; a trip back arrives at its foot; decisions.md). Page-side script (async function body), lockstep. Uses the real travel
// path (`region('travel')`, the same as a mission's walk-on link): arrives on ladder_top, then ladder_top (to the alley)
// arrives on roof_ladder. Two round trips: geometries, textures, programs and colliders after the second return to the
// alley must equal the first's (exact: a leak through the link fails).
const D = window.__nezumi.debug;
// P7-308: `window.__roofTravel = { negative: true }` leaks a texture in the second round trip and passes only when the compare sees it.
const NEG = !!(window.__roofTravel && window.__roofTravel.negative);
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const frames = (n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const near = (p, a, tol = 0.3) => p && a && Math.hypot(p[0] - a[0], p[2] - a[2]) < tol && Math.abs(p[1] - a[1]) < 0.1;
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds'];
// P7-276: a texture file can still be decoding after an arrival on a loaded machine (as in region_leak.js, P5-045), and its GPU
// upload then lands in one round's count and not the other (66 -> 70). Wait by frame until no texture file is loading, then
// until the texture count has held still for 90 frames (up to 1200), before sampling the memory.
const settle = async () => {
  await frames(30);
  // P7-308: count LOADED textures, not drawn ones (renderer.info counts only what a frame drew, which flipped 58 -> 66 under load).
  D.region('uploadSceneTextures');
  const loading = () => D.region('memory').textureFilesLoading || 0;
  for (let i = 0; i < 1800 && loading() > 0; i++) await frames(1);
  let last = D.region('memory').textures;
  let still = 0;
  for (let i = 0; i < 1200 && still < 90; i++) {
    await frames(1);
    const t = D.region('memory').textures;
    still = t === last ? still + 1 : 0;
    last = t;
  }
};
const grounded = () => D.state().player && D.state().player.grounded;
try {
  await D.loadRegion('back_alley', { time: 'night', weather: 'clear' });
  await S.until('in the alley', () => D.state().region === 'back_alley' && grounded(), 15);
  const links = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
  log.push(`alley links ${links.join(', ')}`);
  if (!links.includes('roof_ladder>rooftops')) return fail(`no roof_ladder > rooftops link (${links.join(', ')})`);
  const mems = [];
  for (let round = 0; round < 2; round++) {
    const up = await D.region('travel', { via: 'roof_ladder' });
    log.push(`up ${JSON.stringify(up)}`);
    if (!up || up.to !== 'rooftops' || up.spawn !== 'ladder_top') return fail(`bad travel up ${JSON.stringify(up)}`);
    await S.until('on the roof', () => D.state().region === 'rooftops' && grounded(), 15);
    const lt = D.region('anchorPos', { name: 'ladder_top' });
    if (!near(D.state().player.pos, lt)) return fail(`not at ladder_top: ${JSON.stringify(D.state().player.pos)}`);
    const rl = (D.region('links') || []).map((l) => `${l.via}>${l.to}`);
    if (!rl.includes('ladder_top>back_alley')) return fail(`no ladder_top > back_alley link (${rl.join(', ')})`);
    await frames(5);
    const down = await D.region('travel', { via: 'ladder_top', to: 'back_alley' });
    log.push(`down ${JSON.stringify(down)}`);
    if (!down || down.to !== 'back_alley' || down.spawn !== 'roof_ladder') return fail(`bad travel down ${JSON.stringify(down)}`);
    await S.until('back in the alley', () => D.state().region === 'back_alley' && grounded(), 15);
    const rl2 = D.region('anchorPos', { name: 'roof_ladder' });
    if (!near(D.state().player.pos, rl2)) return fail(`not at roof_ladder: ${JSON.stringify(D.state().player.pos)}`);
    await settle();
    D.region('uploadSceneTextures');
    if (NEG && round === 1) D.region('leakTexture');
    const mem = D.region('memory');
    try { mem.gpuTex = D.region('gpuTextures') || {}; } catch (e) { mem.gpuTex = {}; }
    mems.push(mem);
  }
  const [a, b] = mems;
  const grew = KEYS.filter((k) => (b[k] ?? 0) !== (a[k] ?? 0));
  log.push(`memory ${KEYS.map((k) => `${k} ${a[k]} -> ${b[k]}`).join(', ')}`);
  if (grew.length > 0) {
    const names = Object.keys({ ...a.gpuTex, ...b.gpuTex }).filter((x) => (a.gpuTex[x] || 0) !== (b.gpuTex[x] || 0)).map((x) => `${a.gpuTex[x] || 0}->${b.gpuTex[x] || 0} ${x}`);
    if (NEG) { D.region('leakTexture', { clear: true }); return { ok: true, log: [...log, 'texture negative control detected: ' + grew.join(',')] }; }
    return fail(`memory moved over a round trip: ${grew.map((k) => `${k} ${a[k]} -> ${b[k]}`).join(', ')} [${names.join('; ')}]`);
  }
  if (NEG) return fail('texture negative control: a leaked texture did not move any count, the check is blind');
  return { ok: true, log, summary: { memory: b } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
