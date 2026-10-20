// P3-023: the Golden Dragon's automatic glass doors (the pachinko_entrance link). Page-side: the body of an async function;
// the scenario runs in lockstep. Setup is one respawn and one staged walker (aiSpawn, blind and deaf so he only walks his
// beat); the rat is driven ONLY through window.__nezumi.debug.input after that.
//   1 the rat walks into the shut doors from the arcade and pushes 2.5 s: they stay shut (no world:door event, the rat stays
//     outside the glass);
//   2 a walker passes along the shop fronts: the doors open for him (world:door open, by human) and the rat slips in behind
//     him into the vestibule (the link's side);
//   3 the walker is gone: the rat in the vestibule keeps them open (the mat switch), walks out, and they close behind it
//     (world:door shut) within 4 s;
//   4 outside again, pushing at the glass: shut.
// Shots (rat height): sg_doors_shut, sg_doors_open, sg_doors_inside.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const camYaw = () => D.region('cameraYaw');
const doors = () => D.region('shotengaiDoors');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 12) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, doors ${JSON.stringify(doors())}` });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map((n) => +n.toFixed(3)))}`);
    D.input('sneak', !!o.sneak || d < 0.2);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  await S.waitSim(o.settle ?? 0.3);
};
const doorEvents = (i0) => D.events().slice(i0).filter((e) => e.type === 'world:door').map((e) => ({ t: +e.t.toFixed(2), open: e.data.open, by: e.data.by }));
const GLASS_Z = -3.86;
try {
  D.timeScale(1);
  if (D.state().region !== 'shotengai') return fail('region is not shotengai');
  if (!D.respawn('pachinko_front')) return fail('no pachinko_front anchor');
  await S.waitSim(0.6);
  // ---- 1: push at the shut doors from the arcade.
  const ev1 = D.events().length;
  await goto(26.0, -3.4, { tol: 0.05 });
  const t1 = now();
  while (now() - t1 < 2.5) {
    move(0, -1);
    await S.frames(1);
  }
  stop();
  await S.waitSim(0.3);
  const d1 = doors();
  note(`1 pushing at the glass: doors ${JSON.stringify(d1)}, rat z ${pos()[2].toFixed(3)}`);
  await S.shot('sg_doors_shut');
  if (d1.open > 0 || doorEvents(ev1).length > 0) return fail(`the doors opened for the rat outside: ${JSON.stringify(d1)} ${JSON.stringify(doorEvents(ev1))}`);
  if (pos()[2] < GLASS_Z + 0.03) return fail(`the rat got through the shut doors: z ${pos()[2]}`);
  // ---- 2: a walker passes; the rat slips in behind him.
  await goto(26.0, -3.35, { tol: 0.05 });
  const ev2 = D.events().length;
  if (!D.region('aiSpawn', { spec: { id: 'walker', archetype: 'shopkeeper', at: 'pachinko_walk_w', route: ['pachinko_walk_w', 'pachinko_walk_e'], mode: 'pingpong', overrides: { fillRate: 0, hearing: 0 } } })) return fail('the walker did not spawn');
  await until('the doors open for the walker', () => doorEvents(ev2).some((e) => e.open), 20);
  const opened = doorEvents(ev2).find((e) => e.open);
  note(`2 doors opened: ${JSON.stringify(opened)}`);
  if (!opened || opened.by !== 'human') return fail(`the doors opened, but not for the walker: ${JSON.stringify(opened)}`);
  await S.waitSim(0.3);
  await S.shot('sg_doors_open');
  // In through the opening (the stick toward the hall), into the vestibule.
  const t2 = now();
  while (pos()[2] > -4.2) {
    if (now() - t2 > 6) return fail(`could not slip in: z ${pos()[2].toFixed(3)}, doors ${JSON.stringify(doors())}`);
    move(0, -1);
    await S.frames(1);
  }
  stop();
  D.region('aiRemove', { id: 'walker' });
  await S.waitSim(2.5);
  const d3 = doors();
  note(`3 inside the vestibule, the walker gone: doors ${JSON.stringify(d3)}, rat z ${pos()[2].toFixed(3)}`);
  if (!(d3.open > 0.9) || d3.holder !== 'rat') return fail(`the mat switch did not hold the doors for the rat inside: ${JSON.stringify(d3)}`);
  await S.shot('sg_doors_inside');
  // ---- 3: out again; they close behind.
  const ev3 = D.events().length;
  await goto(26.0, -3.05, { tol: 0.08, timeout: 8 });
  await until('the doors close behind the rat', () => doorEvents(ev3).some((e) => !e.open), 4.5);
  note(`3 out: ${JSON.stringify(doorEvents(ev3))}`);
  // ---- 4: pushing again: shut.
  const ev4 = D.events().length;
  await goto(26.0, -3.4, { tol: 0.05 });
  const t4 = now();
  while (now() - t4 < 1.5) {
    move(0, -1);
    await S.frames(1);
  }
  stop();
  const d4 = doors();
  note(`4 pushing again: ${JSON.stringify(d4)}`);
  if (d4.open > 0 || doorEvents(ev4).some((e) => e.open)) return fail(`the doors opened for the rat outside: ${JSON.stringify(d4)}`);
  return { ok: true, log, events: doorEvents(0) };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.timeScale(1);
}
