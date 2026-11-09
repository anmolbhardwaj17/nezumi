// Morning crews (P6-038). Page-side, async body. The rat is driven only by input (move, sprint); staging: `cameraPlace` puts the
// rat in place, region('morning') reads what is laid. Shotengai, day clear: the morning is on by itself.
//  1. The sweeper and the shopkeeper are spawned (crew) and each walks his route over 14 s with a rat standing 3 m in front of
//     him (his sight sees it, the meter rises): no ai:state out of calm, no ai:attack, he keeps moving.
//  2. A rat that sprints into the sweeper's feet is caught (ai:caught, how grab): the plain catch.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const man = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const CALM = new Set(['idle', 'patrol', 'return']);
const watch = async (id) => {
  const m0 = man(id);
  if (!m0) return fail(`${id} is not in the arcade`);
  const yaw = m0.gaze ?? m0.yaw ?? 0;
  const spot = [m0.pos[0] + Math.sin(yaw) * 3, 0, m0.pos[2] + Math.cos(yaw) * 3];
  // Keep the rat on the arcade's floor, inside the pillars.
  spot[2] = Math.max(-3.4, Math.min(3.4, spot[2]));
  D.region('cameraPlace', { feet: spot, yaw: yaw + Math.PI, pitch: 0.2 });
  const t0 = S.clock().t;
  let top = 0;
  let saw = 0;
  let furthest = 0;
  while (S.clock().t - t0 < 14) {
    await S.frames(3);
    const m = man(id);
    if (!m) return fail(`${id} vanished`);
    if (!CALM.has(m.state)) return fail(`${id} left calm: ${m.state}, meter ${m.meter}`);
    if (m.attack && m.attack !== 'none') return fail(`${id} attacks: ${m.attack}`);
    top = Math.max(top, m.meter);
    if (m.sees) saw++;
    furthest = Math.max(furthest, Math.hypot(m.pos[0] - m0.pos[0], m.pos[2] - m0.pos[2]));
    const p = player().pos;
    if (Math.hypot(p[0] - spot[0], p[2] - spot[2]) > 0.8) return fail(`the rat left its spot: ${JSON.stringify(p)}`);
    D.region('cameraPlace', { feet: spot, yaw: yaw + Math.PI, pitch: 0.2 });
  }
  const events = D.events().filter((e) => (e.type === 'ai:state' || e.type === 'ai:attack' || e.type === 'ai:caught') && e.data?.id === id && e.t >= t0);
  note(`${id}: 14 s with a rat 3 m ahead: top meter ${r2(top)}, seen in ${saw} samples, walked ${r2(furthest)} m, state ${man(id).state}, events ${JSON.stringify(events.map((e) => [e.type, e.data.to ?? e.data.phase ?? e.data.how]))}`);
  if (events.length) return fail(`${id} raised events ${JSON.stringify(events.map((e) => e.type))}`);
  if (top <= 0.02 && saw === 0) return fail(`${id} never saw the rat (top meter ${r2(top)}), ${JSON.stringify({ blind: man(id).blind, rate: man(id).rate, yaw: man(id).yaw, pos: man(id).pos, rat: player().pos, state: man(id).state })}`);
  if (furthest < 0.8) return fail(`${id} did not work his route (moved ${r2(furthest)} m)`);
  return null;
};
try {
  D.region('aiCones', { on: false });
  const mo = D.region('morning');
  if (!mo) return fail('the morning is not on in the arcade by day');
  note(`morning: ${JSON.stringify(mo)}`);
  if (!mo.humans.includes('morning_sweeper') || !mo.humans.includes('morning_shopkeeper')) return fail('the crew is missing');
  for (const id of ['morning_sweeper', 'morning_shopkeeper']) {
    const r = await watch(id);
    if (r) return r;
  }
  // The plain catch: sprint into the sweeper's feet.
  const m1 = man('morning_sweeper');
  D.region('cameraPlace', { feet: [m1.pos[0] + 1.6, 0, m1.pos[2]], yaw: -Math.PI / 2, pitch: 0.2 });
  await S.frames(4);
  const t1 = S.clock().t;
  D.input('sprint', true);
  let caught = null;
  for (let i = 0; i < 600 && !caught; i++) {
    const m = man('morning_sweeper');
    const p = player().pos;
    move(m.pos[0] - p[0], m.pos[2] - p[2]);
    await S.frames(1);
    caught = D.events().find((e) => e.type === 'ai:caught' && e.t >= t1 && e.data?.id === 'morning_sweeper') ?? null;
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
  if (!caught) return fail('a rat sprinting into his feet was never caught', { man: man('morning_sweeper') });
  note(`the plain catch: ${JSON.stringify(caught.data)} at t ${r2(caught.t - t1)} s after the sprint began`);
  const errs = D.events().filter((e) => e.type === 'ai:state' && e.t >= t1 && e.data?.id?.startsWith('morning_') && !['return', 'idle', 'patrol'].includes(e.data.to));
  note(`non calm states after the catch: ${JSON.stringify(errs.map((e) => e.data.to))}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack : e));
}
