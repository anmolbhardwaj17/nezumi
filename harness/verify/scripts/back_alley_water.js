// Back alley flood (P2-022): the heavy rain floor is a water flow zone. Page-side: the body of an async function; lockstep.
// Rules (VERIFY.md autopilot): each part is set up with one respawn (or one debug place for the sweep), then only
// debug.input drives the rat; state and events are read.
//   1 push: off the kitchen's back stoop into the flood, stick released: in 3 s of sim the water carries the rat at least
//     1 m downstream (+x, toward the street), and it is wading (`state().player.wading`);
//   2 wading: 1.5 s walking upstream covers less ground than 1.5 s walking downstream (the flow and the wade slow);
//   3 sweep: a rat left in the water near the curb is swept off it and carried to the reset anchor (w_reset, the stairs'
//     first step), with a `water:swept` event.
// Shots: ba_water_wading (side view of the rat in the flood), ba_water_reset.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const until = (what, fn, simSec = 10) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode}, wading ${player().wading}` });
const result = {};
try {
  await until('player on the ground', () => player() && player().grounded, 16);
  const info = D.region('backAlleyInfo') || {};
  if (!info.flood) return fail(`the alley is not flooded (weather ${info.weather})`);
  const zones = D.region('water');
  if (!zones || zones.zones.length !== 1) return fail(`expected one flow zone, got ${JSON.stringify(zones && zones.zones.map((z) => z.id))}`);

  // ---- 1 push: step off the stoop into the water, let go, 3 s.
  if (!D.respawn('kitchen_back_door')) return fail('no kitchen_back_door anchor');
  await S.waitSim(0.5);
  if (player().wading) return fail('wading on the kitchen stoop (it is over the water)');
  for (let i = 0; i < 600 && !player().wading; i++) {
    move(0, 1);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  if (!player().wading) return fail(`never stepped into the flood: ${JSON.stringify(pos())}`);
  // Out of the walk's own momentum first (a Weighty stop slides a few cm), then 3 s of nothing but the water.
  await S.waitSim(0.15);
  const p0 = pos().slice();
  const t0 = now();
  let shot = false;
  while (now() - t0 < 3.0) {
    if (!shot && now() - t0 > 1.5) {
      shot = true;
      D.region('cameraAim', { yaw: Math.PI + 0.35, pitch: 0.15 });
      await S.shot('ba_water_wading');
    }
    await S.frames(1);
  }
  const p1 = pos();
  result.push = { dx: +(p1[0] - p0[0]).toFixed(3), dz: +(p1[2] - p0[2]).toFixed(3), sec: +(now() - t0).toFixed(2), wading: player().wading, depth: player().waterDepth, carry: player().waterCarry };
  note(`push ${JSON.stringify(result.push)}`);
  if (!(result.push.dx >= 1.0)) return fail(`the flood carried the rat only ${result.push.dx} m downstream in ${result.push.sec} s (needs 1 m)`);
  if (Math.abs(result.push.dz) > 0.25) return fail(`the flood pushed the rat sideways ${result.push.dz} m`);

  // ---- 2 wading: upstream against downstream, 1.5 s each, from a still start in the middle of the alley.
  const walk = async (dir) => {
    if (!D.respawn('w_flood')) throw new Error('no w_flood anchor');
    await S.waitSim(0.2);
    const a = pos().slice();
    const t = now();
    while (now() - t < 1.5) {
      move(dir, 0);
      await S.frames(1);
    }
    D.input('move', [0, 0]);
    return Math.abs(pos()[0] - a[0]);
  };
  const down = await walk(1);
  const up = await walk(-1);
  result.wade = { down: +down.toFixed(3), up: +up.toFixed(3) };
  note(`wade ${JSON.stringify(result.wade)}`);
  if (!(up < down * 0.75)) return fail(`walking upstream (${up.toFixed(2)} m) is not clearly slower than downstream (${down.toFixed(2)} m)`);

  // ---- 3 sweep: left in the water near the curb, the rat is carried off and climbs out at w_reset.
  D.region('cameraPlace', { feet: [23.15, 0, 0.2], yaw: Math.PI / 2, pitch: 0.25 });
  const ev0 = D.events().length;
  await until('swept off the curb', () => D.events().slice(ev0).some((e) => e.type === 'water:swept'), 6);
  const ev = D.events().slice(ev0).find((e) => e.type === 'water:swept');
  await S.waitSim(0.3);
  const reset = D.region('anchorPos', { name: 'w_reset' });
  const p = pos();
  result.sweep = { event: ev && ev.data, at: p.map((n) => +n.toFixed(3)) };
  note(`sweep ${JSON.stringify(result.sweep)}`);
  if (!ev || ev.data.anchor !== 'w_reset' || ev.data.zone !== 'alley_flood') return fail(`bad water:swept event ${JSON.stringify(ev && ev.data)}`);
  if (Math.hypot(p[0] - reset[0], p[2] - reset[2]) > 0.15 || Math.abs(p[1] - reset[1]) > 0.05) return fail(`not at w_reset after the sweep: ${JSON.stringify(p)} vs ${JSON.stringify(reset)}`);
  if (player().wading) return fail('still wading at the reset anchor');
  await S.shot('ba_water_reset');
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e)), result };
} finally {
  D.input('move', [0, 0]);
}
