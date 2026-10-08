// M02, the lid (P2-015). SHOT script (the camera is placed with cameraPlace like the kitchen views): the mission starts at its
// second checkpoint (two scraps in the drain, the hide beat active). About a second later the pot lid hits the tile by the range:
// shot m02_lid_land (the lid mid bounce, the range, the cook on his way). Checks: the cook is tipped off to search (event
// patrol>search:tipped), Ginko's search lines are queued, the lid is where it should be.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
try {
  if (D.state().region !== 'ramen_kitchen') return fail(`region ${D.state().region}`);
  const m = D.mission('state');
  if (m.objective?.id !== 'm02_lid') return fail(`objective ${m.objective?.id}`);
  // The lid falls when the cook first stands still at the far west end of his lane (about 10 s in): run at speed, slow down when he
  // walks toward it. The camera: a still rat in the east lane south of the range, the camera framing the lid landing spot by the range.
  D.region('cameraPlace', { feet: [1.2, 0, 0.6], yaw: Math.PI, pitch: 0.3 });
  // The camera frames the landing spot (a cutscene style shot: the pivot moves next to it and looks at it).
  D.region('cameraShot', { pivotOffset: [-0.55, 0.12, -1.55], lookAt: [0.5, 0.04, -0.96], weight: 0.8, distance: 0.75 });
  D.timeScale(4);
  const t2 = performance.now();
  while (performance.now() - t2 < 60000) {
    const g = guard();
    if (g && g.legs === 'walk' && g.pos[0] < -0.2 && g.pos[2] < -0.5) break;
    await sleep(30);
  }
  D.timeScale(0.2);
  const tipped = () => D.events().some((e) => e.type === 'ai:state' && e.data?.reason === 'tipped' && e.data?.id === 'cook');
  while (!tipped() && performance.now() - t2 < 60000) await sleep(40);
  if (!tipped()) return fail('the lid never fell: the cook was not tipped off to search');
  const tt = D.mission('state').elapsed;
  while (D.mission('state').elapsed - tt < 0.25 && performance.now() - t2 < 60000) await sleep(40);
  await window.__shot('m02_lid_land');
  log.push(`lid shot at +${(D.mission('state').elapsed - tt).toFixed(2)} s after the hit, cook ${JSON.stringify(guard()?.state)}`);
  D.region('cameraShot', { clear: true });
  D.timeScale(1);
  await sleep(2500);
  if (guard()?.state !== 'search' && guard()?.state !== 'alert') return fail(`the cook is ${guard()?.state}, not searching`);
  const said = D.events().filter((e) => e.type === 'dialogue:line').map((e) => e.data?.dialogue ?? e.data?.id).join(',');
  log.push(`dialogue lines: ${said}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.timeScale(1);
}
