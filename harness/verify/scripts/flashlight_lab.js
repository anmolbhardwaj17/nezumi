// Flashlight lab (P2-020). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak); the script reads state, events and region('aiState'). The camera is
// placed only for the shots (setCamera, then cameraPlace without feet hands it back to the follow camera, rat untouched).
// Region stealth_lab_flashlight: a patrol officer with a flashlight at a post north of the table, facing the dark west wall
// and looking around, so his beam sweeps the wall strip. The rat sneaks north along that wall from the dark south west
// corner.
//   - the flashlight is a real light from the region's carrier pool, under 4 draw calls (torch and cone)
//   - before the beam reaches it the rat reads under 0.3 and the officer is calm
//   - the beam over the sneaking rat lifts its light (the 10 Hz player sample, the light gem) over 0.7
//   - the officer turns suspicious within 2.5 s of that (ai:state), with the rat inside his beam
// Shots: flashlight_lab_beam (rat in the beam, officer and cone in frame), flashlight_lab_overview.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const officer = () => {
  const g = D.region('aiState', { id: 'officer' });
  return Array.isArray(g) ? g[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const now = () => S.clock().t;
const r2 = (n) => Math.round(n * 100) / 100;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const why = () => {
  const g = officer();
  return `rat ${JSON.stringify(pos().map(r2))} light ${player().light}, officer ${g ? `${g.state} meter ${g.meter} beam ${g.beam}` : 'none'}`;
};
const until = (what, fn, simSec = 40) => S.until(what, fn, simSec, { ctx: why });

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_flashlight') return fail(`region is ${D.state().region}, not stealth_lab_flashlight`);
  const g0 = officer();
  if (!g0) return fail('no officer in the lab');
  if (!g0.flashlight || !g0.flashlight.on) return fail(`the officer has no flashlight on: ${JSON.stringify(g0.flashlight)}`);
  if (g0.flashlight.calls >= 4) return fail(`the flashlight adds ${g0.flashlight.calls} draw calls (want under 4)`);
  const info = D.region('lightInfo');
  const src = info.sources.find((s) => s.id === 'flashlight:officer');
  if (!src || src.kind !== 'spot') return fail(`the flashlight is not a registered spot light source: ${JSON.stringify(info.sources.map((s) => s.id))}`);
  note(`officer ${g0.state} at ${JSON.stringify(g0.pos)}, flashlight ${JSON.stringify(g0.flashlight)}, source ${src.intensity} cd`);
  const e0 = mark();

  // ---- Sneak north along the dark west wall until he turns suspicious.
  let darkMin = 1;
  let darkMax = 0;
  let firstLit = -1;
  let maxLight = 0;
  let suspiciousAt = -1;
  let beamAtSusp = 0;
  let calmBeforeLit = true;
  let shotTaken = false;
  const wallX = -2.5;
  const t0 = now();
  for (;;) {
    const p = pos();
    const g = officer();
    const l = player().light;
    if (firstLit < 0) {
      if (l <= 0.7) {
        darkMin = Math.min(darkMin, l);
        darkMax = Math.max(darkMax, l);
      }
      if (g.state !== 'patrol') calmBeforeLit = false;
    }
    if (l > 0.7 && firstLit < 0) {
      firstLit = now();
      note(`lit ${l} at ${JSON.stringify(p.map(r2))}, officer ${g.state} meter ${g.meter} beam ${g.beam}`);
    }
    maxLight = Math.max(maxLight, l);
    if (g.state !== 'patrol' && suspiciousAt < 0) {
      suspiciousAt = now();
      beamAtSusp = g.beam;
      note(`officer ${g.state} (meter ${g.meter}, beam ${g.beam}) with the rat at ${JSON.stringify(p.map(r2))}, light ${l}`);
    }
    if (l > 0.7 && !shotTaken) {
      shotTaken = true;
      stop();
      // From the south, low: the officer at his post, the beam down to the rat on the wall strip. Then back to the follow camera.
      const yaw0 = camYaw();
      D.setCamera({ pos: [-1.0, 0.75, -1.4], target: [-1.15, 0.45, 1.3] });
      await S.frames(2);
      await S.shot('flashlight_lab_beam');
      D.region('cameraPlace', { yaw: yaw0 });
      await S.frames(1);
    }
    if (suspiciousAt >= 0 && now() - suspiciousAt > 0.5) break;
    if (now() - t0 > 60) return fail(`no suspicious officer after 60 s of sim (${why()})`);
    if (p[2] > 2.4) return fail(`reached the north wall without a suspicious officer (${why()}, max light ${maxLight})`);
    D.input('sneak', true);
    move(wallX - p[0] + 0.0001, 1);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  note(`dark ${r2(darkMin)}..${r2(darkMax)}, first lit ${r2(firstLit)}, max ${maxLight}, suspicious ${r2(suspiciousAt)}, events ${aiEvents(e0)}`);
  if (darkMin >= 0.3) return fail(`the dark corner was not dark: light ${darkMin} (want under 0.3)`);
  if (firstLit < 0 || maxLight <= 0.7) return fail(`the beam never lifted the rat over 0.7 (max ${maxLight})`);
  if (!calmBeforeLit) return fail('the officer was no longer calm before the beam reached the rat');
  if (suspiciousAt < 0) return fail('the officer never turned suspicious');
  if (suspiciousAt - firstLit > 2.5 || suspiciousAt < firstLit - 0.05) return fail(`suspicious ${r2(suspiciousAt - firstLit)} s after the beam lit the rat (want 0 to 2.5)`);
  if (!(beamAtSusp > 0)) return fail('the rat was not inside his beam when he turned suspicious');
  if (!aiEvents(e0).some((e) => e.startsWith('patrol>suspicious') || e.startsWith('patrol>investigate'))) return fail(`no ai:state to suspicious: ${aiEvents(e0)}`);

  D.setCamera({ pos: [-1.0, 2.6, -2.2], target: [-1.2, 0.2, 1.0] });
  await S.frames(3);
  await S.shot('flashlight_lab_overview');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.timeScale(1);
}
