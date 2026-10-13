// M05 "Grates and Gutters" (P2-025): the street sweeper's hose is a moving water flow zone. Page-side: the body of an async
// function; lockstep. The scenario starts M05 from the beginning (the rat at the ramen noren, the sweeper spawned on his
// beat along the north half of the arcade, hosing the floor ahead of him).
// Setup: one debug place of the rat (cameraPlace) on the floor in front of the sweeper, inside his hose's running water,
// facing downstream (the camera aimed back at it and at him). After that nothing drives the rat: the stick stays released, the water alone moves it.
//   1 the hose is a `stream` flow zone (`region('water')` lists m05_hose) that starts ahead of his feet and moves with him;
//   2 standing in it, the rat is wading in m05_hose and is carried at least 0.8 m, along the stream (away from him);
//   3 the mission event hose_push and Haru's "Whoa! Rain AND a firehose?" (M05_050) follow.
// Shots: m05_hose (the rat in the running water, the sweeper and his jet behind), m05_hose_after.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const sweeper = () => {
  const g = D.region('aiState', { id: 'sweeper' });
  return Array.isArray(g) ? g[0] : undefined;
};
const ctx = () => {
  const g = sweeper();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} wading ${player().wading}, sweeper ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos.map((n) => +n.toFixed(2)))} hose ${g.hose ? g.hose.on : 'none'}` : 'none'}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const result = {};
try {
  D.input('move', [0, 0]);
  await until('the arcade and the sweeper on his beat', () => D.state().region === 'shotengai' && sweeper() && sweeper().hose, 15);
  // He walks west from the east end of his beat: wait until he is in the middle of his lane, walking, the hose on.
  await until('the sweeper mid lane, walking, hosing', () => {
    const g = sweeper();
    return g && g.hose && g.hose.on && g.state === 'patrol' && g.legs === 'walk' && g.pos[0] < 19 && g.pos[0] > 14;
  }, 30);
  const g0 = sweeper();
  const zones = D.region('water');
  const zone = zones && zones.zones.find((z) => z.id === 'm05_hose');
  note(`sweeper ${JSON.stringify(g0.pos)} yaw ${g0.bodyYaw}, hose ${JSON.stringify(g0.hose)}; zones ${JSON.stringify(zones && zones.zones.map((z) => z.id))}`);
  if (!zone || zone.shape.kind !== 'stream') return fail(`no m05_hose stream zone: ${JSON.stringify(zones)}`);
  const ahead = Math.hypot(zone.shape.from[0] - g0.pos[0], zone.shape.from[1] - g0.pos[2]);
  if (ahead < 0.6 || ahead > 1.6) return fail(`the stream starts ${ahead.toFixed(2)} m from his feet (expected about 1 m ahead)`);
  // It moves with him: a second later its start has moved too.
  await S.waitSim(0.5);
  const g1 = sweeper();
  const moved = Math.hypot(g1.hose.from[0] - g0.hose.from[0], g1.hose.from[1] - g0.hose.from[1]);
  note(`the stream start moved ${moved.toFixed(3)} m in 0.5 s (he walked ${Math.hypot(g1.pos[0] - g0.pos[0], g1.pos[2] - g0.pos[2]).toFixed(3)} m)`);
  if (!(moved > 0.15)) return fail(`the hose stream does not move with the sweeper (start moved ${moved.toFixed(3)} m in 0.5 s)`);

  // ---- Place the rat in the running water, a little past the landing, facing him; then nothing but the water.
  const h = sweeper().hose;
  const u = 0.22;
  const at = [h.from[0] + (h.to[0] - h.from[0]) * u, h.floorY, h.from[1] + (h.to[1] - h.from[1]) * u];
  const dir = [h.to[0] - h.from[0], h.to[1] - h.from[1]];
  const len = Math.hypot(dir[0], dir[1]);
  // Facing downstream (away from him), the camera turned round to look at the rat from in front, the sweeper behind it.
  const yawDown = Math.atan2(dir[0], dir[1]);
  const ev0 = D.events().length;
  D.region('cameraPlace', { feet: at, yaw: yawDown, pitch: 0.12 });
  D.region('cameraAim', { yaw: yawDown + Math.PI, pitch: 0.14 });
  await S.frames(1);
  const p0 = pos().slice();
  const t0 = now();
  let wadeSeen = false;
  let dry = 0;
  let shot = false;
  while (now() - t0 < 1.6) {
    if (player().wading === 'm05_hose') wadeSeen = true;
    if (wadeSeen && !player().wading) dry += 1;
    if (!shot && now() - t0 > 0.35) {
      shot = true;
      await S.shot('m05_hose');
    }
    await S.frames(1);
  }
  const p1 = pos();
  const dx = p1[0] - p0[0];
  const dz = p1[2] - p0[2];
  const pushed = Math.hypot(dx, dz);
  const along = (dx * dir[0] + dz * dir[1]) / len;
  result.push = { pushed: +pushed.toFixed(3), along: +along.toFixed(3), wadeSeen, sec: +(now() - t0).toFixed(2), sweeper: sweeper().state, meter: sweeper().meter };
  note(`push ${JSON.stringify(result.push)}`);
  if (!wadeSeen) return fail('the rat placed in the hose stream was never wading in m05_hose');
  if (!(pushed >= 0.8)) return fail(`standing in the hose stream moved the rat only ${pushed.toFixed(3)} m (needs 0.8 m)`);
  if (!(along > 0.6)) return fail(`the push was not along the stream (along ${along.toFixed(3)} m of ${pushed.toFixed(3)} m)`);

  // ---- The event and Haru's line.
  await until("Haru's hose line (after Ginko's brief)", () => D.events().slice(ev0).some((e) => e.type === 'dialogue:line' && e.data && e.data.line === 'M05_050'), 30);
  const evs = D.events().slice(ev0);
  const push = evs.find((e) => e.type === 'hose_push');
  note(`hose_push ${JSON.stringify(push && push.data)}; lines ${evs.filter((e) => e.type === 'dialogue:line').map((e) => e.data.line).join(',')}`);
  if (!push) return fail('no hose_push mission event');
  await S.shot('m05_hose_after');
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
}
