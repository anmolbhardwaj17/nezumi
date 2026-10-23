// P4-027 M22: a galloping rat on the cable bridge in a gust falls and restarts at the checkpoint. Page-side: the body of an
// async function (lockstep). Rules (VERIFY.md autopilot): M22 starts at its third checkpoint (cp_bridge, the cable bridge's
// west end on the machine room roof); the rat is moved ONLY through window.__nezumi.debug.input (move, sprint); staging:
// region('gusts', {seek: 'gust'}) moves the region clock to the next gust once the rat is on the wire (a seek, the schedule runs
// on). Steps:
//   1 east onto the cable bridge (a balance line over the 3 m street gap), then a gallop along it (sprint held)
//   2 the gust blows: player:gust thrown (shot m22_gust_thrown), the rat falls into the street, player:knockout
//   3 the knock out flow puts the rat back at cp_bridge (the mission's restart, its retries counted), on the machine room roof
//     at the cable_bridge anchor, the objective still the bridge (shot m22_gust_restart)
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log });
const player = () => D.state().player;
const pos = () => player().pos;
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
const zone = () => (D.region('gusts').zones || [])[0];
const why = () => `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, mission ${D.mission('state').status} retries ${D.mission('state').retries}, gust ${zone() ? `${zone().phase} ${zone().level}` : '-'}`;
const until = (what, fn, sec = 20) => S.until(what, fn, sec, { ctx: why });
const since = (t) => D.events().filter((e) => e.t > t);

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.startMission('M22', { checkpoint: 3 });
  await until('M22 running at the cable bridge', () => D.mission('state').status === 'running' && D.state().region === 'rooftops' && player() && player().grounded, 30);
  await S.waitSim(0.5);
  if (!String(D.state().objective || '').startsWith('m22_bridge')) return fail(`not on the bridge objective: ${D.state().objective}`);
  const cp = D.region('anchorPos', { name: 'cable_bridge' });
  const retries0 = D.mission('state').retries || 0;
  note(`start ${JSON.stringify(pos().map(r2))}, anchor ${JSON.stringify(cp.map(r2))}, retries ${retries0}`);
  // Out of a gust first: a quiet start on the wire.
  D.region('gusts', { seek: 'quiet', offset: 0.2 });
  const t0 = S.clock().t;

  // 1: east onto the wire, then the gallop.
  for (let i = 0; i < 600 && player().mode !== 'balance'; i++) {
    move(1, (cp[2] - pos()[2]) * 3);
    await S.frames(1);
  }
  if (player().mode !== 'balance') return fail(`never on the cable bridge (${player().mode} at ${JSON.stringify(pos().map(r2))})`);
  note(`on the wire at ${JSON.stringify(pos().map(r2))}`);
  D.input('sprint', true);
  for (let i = 0; i < 24; i++) {
    move(1, (cp[2] - pos()[2]) * 3);
    await S.frames(1);
  }
  // 2: the gust blows on the galloping rat.
  D.region('gusts', { seek: 'gust', offset: 0.05 });
  let thrown = null;
  for (let i = 0; i < 400; i++) {
    thrown = since(t0).find((e) => e.type === 'player:gust' && e.data.what === 'thrown');
    if (thrown) break;
    move(1, 0);
    await S.frames(1);
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
  if (!thrown) return fail('the gust never threw the galloping rat off the cable');
  note(`thrown at ${JSON.stringify(thrown.data.pos.map(r2))} speed ${r2(thrown.data.speed)} style ${thrown.data.style}`);
  await S.shot('m22_gust_thrown');
  await until('the knock out', () => since(t0).some((e) => e.type === 'player:knockout'), 6);
  const ko = since(t0).find((e) => e.type === 'player:knockout');
  note(`knocked out: fell ${r2(ko.data.height)} m at ${JSON.stringify(ko.data.pos.map(r2))}`);

  // 3: back at the checkpoint.
  await until('the restart at the checkpoint', () => D.mission('state').status === 'running' && (D.mission('state').retries || 0) > retries0 && player() && player().grounded && Math.abs(pos()[1] - cp[1]) < 0.05, 20);
  await S.waitSim(1.0);
  const p = pos();
  const d = Math.hypot(p[0] - cp[0], p[2] - cp[2]);
  note(`restarted at ${JSON.stringify(p.map(r2))} (${r2(d)} m from cable_bridge), checkpoint ${JSON.stringify(D.mission('state').checkpoint)}, objective ${D.state().objective}`);
  if (d > 0.15) return fail(`the restart is not at the cable_bridge anchor (${r2(d)} m off)`);
  if (!String(D.state().objective || '').startsWith('m22_bridge')) return fail(`the objective after the restart is ${D.state().objective}`);
  await S.shot('m22_gust_restart');
  return { ok: true, log, summary: { thrown: thrown.data.pos.map(r2), fell: r2(ko.data.height), restart: p.map(r2), retries: [retries0, D.mission('state').retries] } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
}
