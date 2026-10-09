// P2-112: a load under 250 ms shows no loading screen, and the screen never adds more than 0.6 s to a load. Warm cache: the
// TEST mission (test_room) is started three times; the first start is cold (module, textures and shaders: the screen shows),
// the later ones are warm and quick. Then a walk through the test_room door to test_course and back (cold, then warm). The
// screen state is sampled every frame of each load, so a screen that flashes up for a frame is caught too.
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
  note(`${what}: load ${r.loadMs} ms (estimate ${r.estimateMs}), screen ${r.shown ? 'shown' : 'not shown'} (seen ${seen}), added ${r.addedMs} ms`);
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
  let quick = 0;
  for (const { r, seen } of runs) {
    if (r.addedMs > 600) return fail(`${r.region}: the screen added ${r.addedMs} ms (limit 600)`);
    if (r.loadMs < 250) {
      quick++;
      if (r.shown || seen) return fail(`${r.region}: a ${r.loadMs} ms load showed the loading screen`);
    }
  }
  if (quick < 2) return fail(`only ${quick} quick loads: the warm cache case was not tested`);
  if (!runs[0].r.shown) return fail('the cold first TEST load did not show the screen');
  return { ok: true, log, summary: { loads: runs.map(({ r }) => ({ kind: r.kind, region: r.region, loadMs: r.loadMs, shown: r.shown, addedMs: r.addedMs })) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
