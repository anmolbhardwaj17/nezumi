// P7-108 checkpoint retries in one region: speed, reset and leaks. Page-side: the body of an async function; lockstep.
// The scenario starts a mission at a checkpoint (window.__retryReuse = {mission, region, retries}); the script fails the
// run `retries` times through the caught flow (debug.mission('fail', {reason: 'caught'}), the same flow a real catch
// runs) and after each one checks:
//   - control back: the reload's part (from the black to the first frame with control: loadMs + unmute to frame) and the
//     whole catch to control time (hold, catch cam, fade, reload) are logged per retry (result.retries);
//   - the reset: right after the reload, every actor, every moving physics body (props, doors, kinematic bodies) and the
//     interactables are where they were after the first retry (region('retryDigest'), 15 cm for actors and bodies that
//     moved the frame the reload ended), and the mission is back at the same checkpoint and objective. Between retries the
//     sim runs 2.5 s so the guards walk away from their posts (a retry that left them there would differ);
//   - leaks: GPU geometries, textures, programs, colliders, physics worlds, nav meshes and registry textures after the last
//     retry equal the counts after the first (no slack, region_leak's rule), and only 
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = Object.assign({ retries: 5 }, window.__retryReuse || {});
const log = [];
window.__scriptLog = log;
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log, result });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const result = { mission: cfg.mission, region: cfg.region, retries: [] };
const KEYS = ['liveGeometries', 'textures', 'programs', 'colliders', 'physicsWorlds', 'navMeshes', 'registryTextures', 'modelUsers', 'registryModels', 'modelTextures'];
const frames = (n) =>
  new Promise((resolve) => {
    let i = 0;
    const f = () => (++i >= n ? resolve() : requestAnimationFrame(f));
    requestAnimationFrame(f);
  });
const snapMemory = async () => {
  await S.holdNow();
  try {
    for (let f = 0; (D.region('memory').textureFilesLoading || 0) > 0 && f < 1200; f++) await frames(1);
    await frames(30);
    D.region('uploadSceneTextures');
    return D.region('memory', { owners: true });
  } finally {
    D.region('simHold', { release: true });
  }
};
const near = (a, b, tol) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tol);
const diffDigest = (a, b) => {
  const out = [];
  if (a.region !== b.region) out.push(`region ${a.region} -> ${b.region}`);
  const ids = (d) => d.actors.map((x) => x.id).join(',');
  if (ids(a) !== ids(b)) out.push(`actors [${ids(a)}] -> [${ids(b)}]`);
  else a.actors.forEach((x, i) => !near(x.pos, b.actors[i].pos, 0.15) && out.push(`actor ${x.id} ${JSON.stringify(x.pos)} -> ${JSON.stringify(b.actors[i].pos)}`));
  const kinds = (d) => d.bodies.map((x) => x.kind).sort().join(',');
  if (a.bodies.length !== b.bodies.length || kinds(a) !== kinds(b)) out.push(`moving bodies ${a.bodies.length} -> ${b.bodies.length}`);
  else {
    // Matched nearest first (sorting by x can swap two bodies that moved a few cm).
    const left = [...b.bodies];
    for (const x of a.bodies) {
      let best = -1;
      let bd = Infinity;
      left.forEach((y, j) => {
        const d = Math.hypot(x.pos[0] - y.pos[0], x.pos[1] - y.pos[1], x.pos[2] - y.pos[2]);
        if (y.kind === x.kind && d < bd) (bd = d), (best = j);
      });
      if (best < 0 || bd > 0.15) out.push(`${x.kind} body at ${JSON.stringify(x.pos)} moved ${bd.toFixed(2)} m`);
      if (best >= 0) left.splice(best, 1);
    }
  }
  if (a.fixedBodies !== b.fixedBodies) out.push(`fixed bodies ${a.fixedBodies} -> ${b.fixedBodies}`);
  if (a.colliders !== b.colliders) out.push(`colliders ${a.colliders} -> ${b.colliders}`);
  if (a.interactables.join() !== b.interactables.join()) out.push(`interactables [${a.interactables}] -> [${b.interactables}]`);
  if (a.children !== b.children) out.push(`region root children ${a.children} -> ${b.children}`);
  return out;
};

try {
  await S.waitSim(1);
  const m0 = M();
  if (m0.id !== cfg.mission || m0.status !== 'running') return fail(`mission not running: ${JSON.stringify({ id: m0.id, status: m0.status })}`);
  let first = null;
  let firstMem = null;
  for (let i = 1; i <= cfg.retries; i++) {
    // Let the region run so the actors leave their posts (a retry must put them back).
    await S.waitSim(2.5);
    const before = M();
    if (before.status !== 'running') return fail(`retry ${i}: mission ${before.status} before the fail`);
    const lastBefore = ui().retry.last;
    // Every frame's start through the flow: the longest frame gaps in the hold, the light half of the fade and the rest.
    const stamps = [];
    let stamping = true;
    const tick = () => {
      stamps.push(performance.now());
      if (stamping) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    D.mission('fail', { reason: 'caught' });
    // The digest the moment the reload ends (the unmute), before the restarted run has stepped more than a frame.
    let digest = null;
    let mFacts = null;
    for (let f = 0; f < 6000 && !digest; f++) {
      const rec = ui().retry.last;
      if (rec && rec !== lastBefore && rec.startAt !== lastBefore?.startAt && rec.unmutedAt !== null) {
        digest = D.region('retryDigest');
        mFacts = M();
      } else await frames(1);
      if (f % 300 === 299) S.progress(`retry ${i} waiting for the reload`);
    }
    if (!digest) return fail(`retry ${i}: the reload never ended`);
    await S.until('the caught flow to end', () => ui().retry.phase === 'idle' && M().status === 'running', 15);
    stamping = false;
    const rec = ui().retry.last;
    const maxGap = (from, to) => {
      let m = 0;
      for (let k = 1; k < stamps.length; k++) if (stamps[k] > from && stamps[k - 1] < to) m = Math.max(m, stamps[k] - stamps[k - 1]);
      return Math.round(m * 10) / 10;
    };
    const gaps = { hold: maxGap(rec.startAt, rec.fadeStartAt), fadeLight: maxGap(rec.fadeStartAt, rec.fadeStartAt + 225), fadeDark: maxGap(rec.fadeStartAt + 225, rec.fadeEndAt), reload: maxGap(rec.loadStartAt, rec.controlFrameAt) };
    const prof = D.region('loadProfile') || {};
    const parts = S.retryParts(rec);
    const row = {
      i,
      toControlMs: rec.toControlMs,
      reloadToControlMs: Math.round(((rec.controlFrameAt ?? NaN) - rec.loadStartAt) * 10) / 10,
      loadMs: Math.round(rec.loadMs * 10) / 10,
      holdWallMs: parts.holdWallMs,
      fadeWallMs: parts.fadeWallMs,
      ahead: prof.retryAhead ?? null,
      aheadMs: prof.retryAheadMs ?? null,
      flowAhead: rec.ahead === true,
      gaps,
      buildMs: prof.buildMs ?? null,
      warm: prof.warm ?? null,
      checkpoint: mFacts.checkpoint,
      objective: mFacts.objective && mFacts.objective.id,
    };
    result.retries.push(row);
    note(`retry ${i}: ${JSON.stringify(row)} profile ${JSON.stringify(prof).slice(0, 600)}`);
    S.progress(`retry ${i} done`);
    if (rec.error) return fail(`retry ${i}: the reload threw ${rec.error}`);
    if (i <= 2) {
      // Where the build ahead spent its longest stretches between frames (the build's stages, the compile's slices).
      const bl = (D.region('buildLog') || []).filter((b) => b.id === cfg.region).slice(-1)[0];
      const pw = (D.region('connector') || {}).prewarm || null;
      note(`retry ${i} build ahead: build gaps ${JSON.stringify(bl ? [...bl.gaps].sort((a, b) => b.ms - a.ms).slice(0, 4) : null)} compile longest ${JSON.stringify(pw && pw.longest)} overSlices ${JSON.stringify(pw && pw.overSlices)} marks ${JSON.stringify(((D.region('connector') || {}).marks || []).slice(0, 40))}`);
    }
    if (i === 1) {
      first = { digest, checkpoint: mFacts.checkpoint, objective: row.objective };
      note(`after retry 1: ${digest.actors.length} actors, ${digest.bodies.length} moving bodies, ${digest.colliders} colliders, ${digest.interactables.length} interactables`);
      firstMem = await snapMemory();
      note(`memory after retry 1: ${KEYS.map((k) => `${k}=${firstMem[k]}`).join(' ')} regions=${firstMem.regions.join('+')}`);
      continue;
    }
    if (mFacts.checkpoint !== first.checkpoint || row.objective !== first.objective) return fail(`retry ${i}: back at ${mFacts.checkpoint}/${row.objective}, retry 1 was ${first.checkpoint}/${first.objective}`);
    const d = diffDigest(first.digest, digest);
    if (d.length > 0) return fail(`retry ${i}: the region is not as retry 1 left it: ${d.slice(0, 8).join('; ')}`);
  }
  const lastMem = await snapMemory();
  note(`memory after retry ${cfg.retries}: ${KEYS.map((k) => `${k}=${lastMem[k]}`).join(' ')} regions=${lastMem.regions.join('+')}`);
  for (const k of KEYS) {
    if (lastMem[k] === firstMem[k]) continue;
    const norm = (x) => x.replace(/^[^|]*\|\d+,\d+,/, 'custom|').slice(0, 90);
    const count = (a) => a.reduce((o, x) => ((o[norm(x)] = (o[norm(x)] || 0) + 1), o), {});
    const b = count(firstMem.programKeys || []);
    const n = count(lastMem.programKeys || []);
    const diff = Object.keys({ ...b, ...n }).filter((x) => b[x] !== n[x]).map((x) => `${b[x] || 0}->${n[x] || 0} ${x}`);
    return fail(`leak over ${cfg.retries - 1} retries: ${k} ${firstMem[k]} -> ${lastMem[k]}${k === 'programs' ? ' ' + JSON.stringify(diff) : ''}`);
  }
  // Only the regions retry 1 left resident (the region and a neighbour the mission keeps built): no copy built ahead lingers.
  if (lastMem.regions.join(',') !== firstMem.regions.join(',')) return fail(`resident regions after the retries: ${lastMem.regions.join(',')} (after retry 1: ${firstMem.regions.join(',')})`);
  const reload = result.retries.map((r) => r.reloadToControlMs);
  result.reloadToControlMs = { min: Math.min(...reload), max: Math.max(...reload), median: [...reload].sort((a, b) => a - b)[Math.floor(reload.length / 2)] };
  const host = typeof window.__hostLoad === 'function' ? await window.__hostLoad().catch(() => null) : null;
  result.host = host ? `load ${host.avg1.toFixed(1)} on ${host.cores} cores` : 'load unknown';
  note(`reload to control ${JSON.stringify(result.reloadToControlMs)} ms (${result.host})`);
  return { ok: true, log, result };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
