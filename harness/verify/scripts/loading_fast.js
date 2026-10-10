// P2-112: a load predicted under 250 ms shows no loading screen, and the screen never adds more than 0.6 s to a load. Warm
// cache: the TEST mission (test_room) is started three times; the first start is cold (module, textures and shaders: the
// screen shows), the later ones are warm and quick. Then a walk through the test_room door to test_course and back (cold,
// then warm). The screen state is sampled every frame of each load, so a screen that flashes up for a frame is caught too.
// P2-125: the checks are on the policy's prediction and decision (loadingLast: estimateMs, predictedQuick, upfront, late,
// shown), never on the wall time of a load: under load a cold test_room load can take over 1 s, so the next one is rightly
// predicted long and gets the screen even if it then takes 196 ms. A quick prediction must show nothing unless the load
// ran late (past 250 ms at a progress step); every estimate must come from the measured loads before it.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const watch = async (what, run) => {
  let seen = false;
  let alive = true;
  const poll = () => { if (ui().loading.visible) seen = true; if (alive) requestAnimationFrame(poll); };
  requestAnimationFrame(poll);
  await run();
  await S.frames(2);
  alive = false;
  const r = ui().loadingLast;
  note(`${what}: load ${r.loadMs} ms (estimate ${r.estimateMs}, ${r.predictedQuick ? 'quick' : 'long'}${r.late ? ', late' : ''}), screen ${r.shown ? 'shown' : 'not shown'} (seen ${seen}), added ${r.addedMs} ms`);
  return { r, seen };
};
try {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    runs.push(await watch(`TEST start ${i + 1}`, () => D.startMission('TEST')));
    await S.until('the screen gone', () => !ui().loading.visible, 5, { paused: true, wallMs: 10000 });
    await S.waitSim(0.3);
  }
  D.mission('abandon');
  runs.push(await watch('walk to test_course', () => D.region('travel', { via: 'door_course' })));
  await S.until('the screen gone', () => !ui().loading.visible, 5, { paused: true, wallMs: 10000 });
  await S.waitSim(0.3);
  runs.push(await watch('walk back to test_room', () => D.region('travel', { via: 'door_room' })));
  await S.until('the screen gone', () => !ui().loading.visible, 5, { paused: true, wallMs: 10000 });
  runs.push(await watch('walk to test_course again', () => D.region('travel', { via: 'door_course' })));
  // More warm TEST starts when the loaded machine made fewer than two warm loads predict quick (each measured warm load
  // becomes the next prediction).
  const quickOk = () => runs.filter(({ r }) => r.predictedQuick && !r.late).length;
  for (let i = 0; i < 5 && quickOk() < 2; i++) {
    runs.push(await watch(`extra TEST start ${i + 1}`, () => D.startMission('TEST')));
    await S.until('the screen gone', () => !ui().loading.visible, 5, { paused: true, wallMs: 10000 });
    await S.waitSim(0.3);
  }
  // Every estimate comes from the loads measured before it (policy.ts: cold x 0.25, then the last warm time), over every
  // load of the page (loadingLog), not only the ones watched here.
  const seenLoads = new Map();
  for (const r of ui().loadingLog) {
    const prev = seenLoads.get(r.region) || [];
    const want = prev.length === 0 ? null : prev.length === 1 ? prev[0] * 0.25 : prev[prev.length - 1];
    if (want === null ? r.estimateMs !== null : r.estimateMs === null || Math.abs(r.estimateMs - want) > 1.5) {
      return fail(`${r.region}: estimate ${r.estimateMs} ms, the measured loads before it (${prev.map(Math.round).join(', ')}) give ${want === null ? 'none (cold)' : Math.round(want)}`);
    }
    prev.push(r.loadMs);
    seenLoads.set(r.region, prev);
  }
  for (const { r, seen } of runs) {
    if (r.addedMs > 600) return fail(`${r.region}: the screen added ${r.addedMs} ms (limit 600)`);
    const quickByEstimate = r.estimateMs !== null && r.estimateMs < 250;
    if (r.estimateMs !== null && Math.abs(r.estimateMs - 250) > 1 && r.predictedQuick !== quickByEstimate) {
      return fail(`${r.region}: estimate ${r.estimateMs} ms but predictedQuick ${r.predictedQuick}`);
    }
    if (r.predictedQuick) {
      if (r.upfront) return fail(`${r.region}: predicted quick (${r.estimateMs} ms) but the screen went up before the load`);
      if (!r.late && (r.shown || seen)) return fail(`${r.region}: predicted quick (${r.estimateMs} ms), not late, yet the loading screen showed`);
      if (r.late && r.loadMs < 250) return fail(`${r.region}: marked late but the load took only ${r.loadMs} ms`);
    } else if (!r.upfront || !r.shown) {
      return fail(`${r.region}: predicted long (${r.estimateMs === null ? 'never loaded' : `${r.estimateMs} ms`}) but the screen did not go up first`);
    }
  }
  if (quickOk() < 2) return fail(`only ${quickOk()} warm loads predicted quick in ${runs.length} loads: the warm cache case was not tested`);
  if (!runs[0].r.shown || !runs[0].r.upfront) return fail('the cold first TEST load did not show the screen first');
  return { ok: true, log, summary: { loads: runs.map(({ r }) => ({ kind: r.kind, region: r.region, loadMs: r.loadMs, estimateMs: r.estimateMs, predictedQuick: r.predictedQuick, late: r.late, shown: r.shown, addedMs: r.addedMs })) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
