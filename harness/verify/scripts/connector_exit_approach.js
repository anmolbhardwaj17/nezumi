// P2-171: the den to kitchen connector's way up as Anmol plays it (M04, a repeat trip from the foot of the vent stack), with
// plain move input only, and the exit into the kitchen light approached the way a person does: walk toward the light and
// let go of the stick once the rat is in it. Page-side: the body of an async function. Setup only: load the den, mark the
// connector crossed (a short trip, as in M04), start the trip with region('travel', {style: 'walk'}); for the approaches
// the rat is also placed on the shelf with cameraPlace. Everything else is debug.input (move, look).
//   A. From the stack's foot with the camera side on (looking east, the stack to the left): the stick pushed RIGHT/LEFT, not
//      forward, takes the stack and climbs it to the shelf (P2-171: the climb's up is the stick that pushed into it), then
//      the walk west into the light hands over. The HUD hint reads "Push into the vent pipe to climb" at the foot and
//      "Walk into the light to climb out" on the shelf. The hand over must not fire before the rat is in the light.
//   B. Four approaches to the light along the shelf (east, west, south west, north east): steer toward the grate, let go
//      0.3 m from its middle (the edge of the bright patch); each must hand over to the kitchen.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const ID = 'conn_den_kitchen';
const player = () => D.state().player;
const pos = () => player().pos;
const now = () => S.clock().t;
const region = () => D.state().region;
const fail = (reason) => ({ ok: false, reason, log });
const r3 = (v) => v.map((n) => +n.toFixed(3));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const camYaw = () => D.region('cameraYaw');
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `region ${region()}, pos ${player() ? JSON.stringify(r3(pos())) : '-'}, mode ${player() ? player().mode : '-'}` });
/** Stick for a world direction, against the camera's move reference (what a player's stick does). */
const stickFor = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  return [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]];
};
const hint = () => {
  const h = D.ui('state').hud;
  return h && h.hint ? h.hint : '';
};
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(4);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(4);
};
const anchor = (name) => D.region('anchorPos', { name });

// The rat's last position in the connector (each frame): where the hand over started.
const track = { last: null, on: false };
const tick = () => {
  if (track.on && region() === ID && player()) track.last = [...pos()];
  if (!track.done) requestAnimationFrame(tick);
};
requestAnimationFrame(tick);

/** A fresh short trip up from the den (the M04 case): returns once the rat stands in the connector. */
const startTrip = async () => {
  if (region() !== 'den') {
    await D.loadRegion('den', { time: 'night', weather: 'rain' });
    await until('the den', () => region() === 'den' && player() && player().grounded, 12);
  }
  D.region('connectorSeen', { id: ID, seen: true });
  D.region('cameraPlace', { feet: anchor('kitchen_pipe'), yaw: Math.PI, pitch: 0.3 });
  await S.waitSim(0.3);
  D.region('travel', { via: 'kitchen_pipe', style: 'walk' });
  await until('the rat in the connector', () => region() === ID && player() && player().grounded, 10);
  const c = D.region('connector');
  if (!c.active || c.active.mode !== 'short') throw new Error(`expected a short trip, got ${JSON.stringify(c.active)}`);
  track.last = null;
  track.on = true;
  return c.active;
};
const arrived = async (what, simSec) => {
  await until(`${what}: the kitchen`, () => region() === 'ramen_kitchen' && player() && player().grounded, simSec);
  track.on = false;
};

try {
  D.mission('resetSave');
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await until('the den', () => region() === 'den' && player() && player().grounded, 12);

  // ---- A. The stack with the camera side on, then the light.
  const trip = await startTrip();
  const exit = trip.exit;
  const exitR = trip.exitRadius;
  note(`short trip at ${JSON.stringify(r3(pos()))}, exit ${JSON.stringify(r3(exit))} radius ${exitR}`);
  if (!(exitR >= 0.3)) return fail(`the kitchen exit zone is ${exitR} m round (wanted the lit patch, 0.3 m or more)`);
  await S.waitSim(0.3);
  await until('the stack hint', () => /climb/i.test(hint()), 1.5).catch(() => null);
  const stackHint = hint();
  note(`hint at the stack's foot: "${stackHint}"`);
  if (!/Push into the vent pipe to climb/.test(stackHint)) return fail(`no climb hint at the stack's foot (hint "${stackHint}")`);
  await S.shot('conn_exit_stack_foot');
  // Camera side on: looking east along the step, the stack (north) to one side.
  await turnTo(Math.PI / 2);
  const stack = anchor('a_stack');
  const p0 = pos();
  const stick = stickFor(0, 1);
  note(`camera yaw ${camYaw().toFixed(2)}: pushing into the stack (north) is the stick ${JSON.stringify(r3(stick))}`);
  if (Math.abs(stick[1]) > 0.3) return fail(`the camera is not side on (stick ${JSON.stringify(stick)})`);
  D.input('move', stick);
  await until('climbing the stack', () => player().mode === 'climb', 3);
  note(`took the stack at ${JSON.stringify(r3(pos()))} (from ${JSON.stringify(r3(p0))}, a_stack ${JSON.stringify(r3(stack))})`);
  await until('half way up', () => pos()[1] > 1.1, 5);
  await S.shot('conn_exit_climb_side_on');
  await until('on the shelf', () => player().mode === 'ground' && player().grounded && pos()[1] > 1.7, 8);
  D.input('move', [0, 0]);
  await S.waitSim(0.3);
  if (region() !== ID) return fail(`the hand over fired at the stack's top (${JSON.stringify(track.last && r3(track.last))})`);
  note(`up on the shelf at ${JSON.stringify(r3(pos()))}, still in the connector`);
  await until('the grate hint', () => /light/i.test(hint()), 1.5).catch(() => null);
  const grateHint = hint();
  note(`hint on the shelf: "${grateHint}"`);
  if (!/Walk into the light to climb out/.test(grateHint)) return fail(`no exit hint on the shelf (hint "${grateHint}")`);
  // West along the shelf toward the light, steered every frame, let go at its edge.
  await turnTo(-Math.PI / 2);
  {
    const t0 = now();
    for (;;) {
      if (region() !== ID) break;
      const p = pos();
      const d = Math.hypot(exit[0] - p[0], exit[2] - p[2]);
      if (d <= 0.3) break;
      if (now() - t0 > 8) return fail(`walking to the light timed out at ${JSON.stringify(r3(p))}`);
      D.input('move', stickFor(exit[0] - p[0], exit[2] - p[2]));
      await S.frames(1);
    }
    D.input('move', [0, 0]);
  }
  await arrived('route A', 3);
  {
    const p = track.last;
    const d = Math.hypot(exit[0] - p[0], exit[2] - p[2]);
    note(`route A handed over at ${JSON.stringify(r3(p))}, ${d.toFixed(3)} m from the light's middle`);
    if (d > exitR + 0.02 || Math.abs(p[1] - exit[1]) > 0.1) return fail(`the hand over started outside the light (${d.toFixed(3)} m, y ${p[1].toFixed(2)})`);
  }

  // ---- B. Approaches to the light from several sides along the shelf.
  // Connector coordinates (denKitchenLayout.ts: a_shelf_east is where the stack's climb lands on the shelf).
  const approaches = [
    ['east, from the stack top', [3.34, 1.75, 2.88]],
    ['west, from the shelf end', [2.42, 1.75, 2.9]],
    ['south west, the shelf front', [2.42, 1.75, 2.78]],
    ['north east, by the wall', [3.2, 1.75, 3.0]],
  ];
  const results = [];
  for (const [name, start] of approaches) {
    await startTrip();
    await until('the kitchen ready in the background', () => {
      const c = D.region('connector');
      return !!(c.active && c.active.ready);
    }, 15);
    const yaw = Math.atan2(exit[0] - start[0], exit[2] - start[2]);
    // Low, as a player looks along the shelf at the light (the rat height shot of the way out, from the plank).
    D.region('cameraPlace', { feet: start, yaw, pitch: 0.08 });
    await S.waitSim(0.3);

    const d0 = Math.hypot(exit[0] - pos()[0], exit[2] - pos()[2]);
    if (region() !== ID) return fail(`${name}: handed over at the start, ${d0.toFixed(3)} m from the light (the start must be outside it)`);
    if (d0 <= exitR) return fail(`${name}: the start is inside the zone (${d0.toFixed(3)} m)`);
    const t0 = now();
    for (;;) {
      if (region() !== ID) break;
      const p = pos();
      if (Math.hypot(exit[0] - p[0], exit[2] - p[2]) <= 0.3) break;
      if (now() - t0 > 6) return fail(`${name}: walking to the light timed out at ${JSON.stringify(r3(p))}`);
      D.input('move', stickFor(exit[0] - p[0], exit[2] - p[2]));
      await S.frames(1);
    }
    D.input('move', [0, 0]);
    const t1 = now();
    await arrived(name, 3);
    const p = track.last;
    const d = Math.hypot(exit[0] - p[0], exit[2] - p[2]);
    results.push(`${name}: from ${d0.toFixed(2)} m, handed over ${d.toFixed(2)} m from the middle, ${(now() - t1).toFixed(2)} s after letting go`);
    note(results[results.length - 1]);
  }
  // The rat height view from the plank (the shelf) toward the light, as Anmol saw it: a staged camera (shots may place the
  // camera last), the rat standing 0.38 m east of the light's middle, facing it.
  await startTrip();
  D.region('cameraPlace', { feet: [3.2, 1.75, 2.9], yaw: -Math.PI / 2, pitch: 0.1 });
  await S.waitSim(0.2);
  D.setCamera({ pos: [3.47, 1.86, 2.84], target: [2.75, 1.86, 2.92] });
  await S.frames(3);
  await S.shot('conn_exit_from_plank');
  if (region() !== ID) return fail('handed over from 0.38 m off the light (outside the zone)');
  track.done = true;
  return { ok: true, log, data: { stackHint, grateHint, exitRadius: exitR, approaches: results } };
} catch (e) {
  track.done = true;
  for (const a of ['move', 'look']) D.input(a, [0, 0]);
  return fail(String(e && e.message ? e.message : e));
}
