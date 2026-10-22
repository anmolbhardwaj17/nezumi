// P4-018: a walk off a roof edge is knocked out and restarts. Page-side script (async function body), lockstep. Setup: the
// flying crows out, a respawn at ladder_top; then input only: the rat walks south out through the ladder's gap in roof A's
// south parapet and falls 7.6 m to the alley (TECH.md "Landings and falls": over 6 m knocks out). Asserts from the event
// log: player:knockout (cause fall, height over 6 m), then the rat back at ladder_top (the anchor it arrived on) within 2.5 s
// of sim, standing and not knocked out. Shot rt_fall_restart.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const player = () => D.state().player;
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const yaw = camYaw();
  const len = Math.hypot(dx, dz) || 1;
  return [(dx / len) * -Math.cos(yaw) + (dz / len) * Math.sin(yaw), (dx / len) * Math.sin(yaw) + (dz / len) * Math.cos(yaw)];
};
try {
  if (D.state().region !== 'rooftops') return fail('region is not rooftops');
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const id of ['crow_a', 'crow_b']) D.region('crows', { op: 'remove', id });
  if (!D.respawn('ladder_top')) return fail('no ladder_top anchor');
  await S.waitSim(0.6);
  const lt = D.region('anchorPos', { name: 'ladder_top' });
  const t0 = S.clock().t;
  // Walk south (out through the gap between the ladder's grab rails) until the rat is off the roof.
  let ko = null;
  for (let i = 0; i < 900 && !ko; i++) {
    const p = player().pos;
    if (p[1] > -0.5) D.input('move', stick(2.0 - p[0], -1));
    else D.input('move', [0, 0]);
    ko = D.events().find((e) => e.type === 'player:knockout' && e.t >= t0) || null;
    if (S.clock().t - t0 > 8) break;
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  if (!ko) return fail(`no knock out (pos ${JSON.stringify(player().pos)}, mode ${player().mode})`);
  log.push(`knockout ${JSON.stringify(ko.data)} at ${ko.t.toFixed(2)}`);
  if (ko.data.cause !== 'fall') return fail(`knocked out by ${ko.data.cause}, not a fall`);
  if (!(ko.data.height > 6)) return fail(`fall height ${ko.data.height} is not over 6 m`);
  const land = D.events().find((e) => e.type === 'player:land' && e.t >= t0);
  log.push(`landing ${JSON.stringify(land && land.data)}`);
  await S.until('back at ladder_top', () => {
    const p = player();
    return p && !p.knockedOut && p.grounded && Math.hypot(p.pos[0] - lt[0], p.pos[2] - lt[2]) < 0.15 && Math.abs(p.pos[1] - lt[1]) < 0.05;
  }, 6);
  const back = S.clock().t - ko.t;
  log.push(`restarted at ladder_top ${back.toFixed(2)} s after the knock out`);
  if (back > 2.5) return fail(`restart took ${back.toFixed(2)} s of sim (over 2.5)`);
  await S.waitSim(0.5);
  await S.shot('rt_fall_restart');
  return { ok: true, log, summary: { height: +ko.data.height.toFixed(2), restart: +back.toFixed(2) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
}
