// P4-019: the back alley's roof ladder is climbed (decisions.md 2026-10-22 P4-019). Page-side script (async function body),
// back alley at dusk, real input only: from roof_ladder (the ladder's foot, facing the wall) the rat pushes into the ladder,
// climbs the 7.4 m wall behind its rungs and mantles onto the wall's top, inside the link spot the runtime gives a mission
// (`region('linkSpots')`: the roof ladder's spot is its top, roof_ladder_top). Then the link's trip (`region('travel')`, what
// the mission's trigger runs) arrives on the rooftops' ladder_top. FAILS when there is no climb, the rat leaves the ladder
// before the top, the top is not inside the link spot, the foot is, or the trip does not arrive. Shots rt_ladder_1 (the foot),
// rt_ladder_2 (half way up), rt_ladder_3 (the top), rt_ladder_roof (arrived on the roof).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (n) => Math.round(n * 100) / 100;
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  return [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]];
};
const inSpot = (p, s) => Math.hypot(p[0] - s.pos[0], p[2] - s.pos[2]) <= (s.radius ?? 0.3) && Math.abs(p[1] - s.pos[1]) <= 0.3;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.loadRegion('back_alley', { time: 'dusk', weather: 'clear' });
  await S.until('in the alley', () => D.state().region === 'back_alley' && player() && player().grounded, 15);
  D.region('aiCones', { on: false });
  if (!D.respawn('roof_ladder')) return fail('no roof_ladder anchor');
  await S.waitSim(0.6);
  const spot = (D.region('linkSpots') || []).find((l) => l.via === 'roof_ladder');
  if (!spot) return fail(`no roof_ladder link spot (${JSON.stringify(D.region('linkSpots'))})`);
  note(`link spot ${JSON.stringify({ to: spot.to, pos: spot.pos.map(r2), radius: spot.radius ?? 0.3 })}, the rat at ${JSON.stringify(pos().map(r2))}`);
  if (inSpot(pos(), spot)) return fail('the foot is inside the link spot (a walk-on link)');
  D.region('cameraPlace', { yaw: Math.PI, pitch: 0.2 });
  await S.waitSim(0.4);
  await S.shot('rt_ladder_1');
  const ev0 = D.events().length;
  let climbed = false;
  let mid = false;
  let reached = null;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    D.input('move', stick(21.5 - p[0], -1.6 - p[2]));
    if (mode() === 'climb') climbed = true;
    if (climbed && !mid && p[1] > 3.6) {
      mid = true;
      D.input('move', [0, 0]);
      await S.waitSim(0.3);
      await S.shot('rt_ladder_2');
    }
    if (climbed && p[1] < 0.5 && S.clock().t - t0 > 3) return fail(`fell off the ladder at ${JSON.stringify(p.map(r2))} (${mode()})`);
    if (inSpot(p, spot)) {
      reached = [...p];
      break;
    }
    if (S.clock().t - t0 > 40) return fail(`the climb timed out at ${JSON.stringify(p.map(r2))} (${mode()})`);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  const modes = D.events().slice(ev0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);
  note(`in the link spot after ${r2(S.clock().t - t0)} s at ${JSON.stringify(reached.map(r2))}, modes ${modes.join(' ')}`);
  if (!climbed) return fail(`no climb (modes ${modes.join(' ')})`);
  await S.waitSim(0.4);
  await S.shot('rt_ladder_3');
  const up = await D.region('travel', { via: 'roof_ladder', to: 'rooftops' });
  await S.until('on the roof', () => D.state().region === 'rooftops' && player() && player().grounded, 20);
  const lt = D.region('anchorPos', { name: 'ladder_top' });
  note(`trip ${JSON.stringify(up)}, arrived at ${JSON.stringify(pos().map(r2))} (ladder_top ${JSON.stringify(lt)})`);
  if (Math.hypot(pos()[0] - lt[0], pos()[2] - lt[2]) > 0.3) return fail('the trip did not arrive at ladder_top');
  await S.waitSim(0.5);
  await S.shot('rt_ladder_roof');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
}
