// The bicycle patrol in the arcade (P2-020, M04's officer). Page-side: the body of an async function, lockstep.
// Rules (VERIFY.md autopilot): one staged spawn (region('aiSpawn'): the officer with M04's 60 s period, lap 0 three seconds
// after the spawn) and one respawn of the rat at vending_row; after that the rat is driven ONLY through debug.input and
// the script reads state, events and region('aiState'). The camera is turned only for the two shots (cameraPlace without
// feet keeps the rat where it is).
//   A  the rat squeezes into the pocket under the second vending machine; laps 0 and 1 ride past: the officer passes the
//      vending row eastbound every 60 s (+-2 s), rings the bell (ai:bike bell, which plays sfx_bicycle_bell) before each entry, never notices the rat
//      (no ai:state, meter under 0.3)
//   B  after lap 1 the rat comes out and stands on the lane east of the vending row, facing the way he comes. Lap 2: the
//      headlight pool comes over it: its light reads at least 0.8 and he notices it (ai:state out of idle), brakes and steps
//      off (ai:bike brake, stopped, dismounted); the rat runs for the alley; he investigates on foot, and later gets back
//      on and rides the loop again (ai:bike mount, mounted, exit; ai:state ... return>idle)
// Shots: bike_approach (the officer riding at the rat, headlight on), bike_headlight_pool (the rat in the pool).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 4;
const PERIOD = 60;
const VENDING_X = 6.13;
const LANE_Z = 1.4;
const ID = 'bike_officer';
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const r2 = (n) => Math.round(n * 100) / 100;
const officer = () => {
  const g = D.region('aiState', { id: ID });
  return Array.isArray(g) ? g[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:state' && e.data.id === ID).map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const bikeEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:bike' && e.data.id === ID).map((e) => `${e.data.phase}${e.data.lap}`);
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
  return `rat ${JSON.stringify(pos().map(r2))} mode ${player().mode} light ${player().light}, officer ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)} bike ${JSON.stringify(g.bike)}` : 'none'}`;
};
const until = (what, fn, simSec = 40) => S.until(what, fn, simSec, { ctx: why });

// Every sim frame: the officer's eastbound passes of the vending row, the rat's light and his meter.
const passes = [];
let lastX = null;
let watchMeter = 0;
const watch = () => {
  const g = officer();
  if (!g) return;
  const riding = !g.away && g.bike && g.bike.phase === 'riding' && Math.abs(g.pos[2] - LANE_Z) < 0.25;
  if (riding && lastX !== null && lastX < VENDING_X && g.pos[0] >= VENDING_X) {
    passes.push(now());
    note(`pass ${passes.length} of the vending row (lap ${g.bike.lap})`);
  }
  lastX = riding ? g.pos[0] : null;
  watchMeter = Math.max(watchMeter, g.meter);
};
const waitWatching = async (what, fn, simSec) => {
  await until(what, () => {
    watch();
    return fn();
  }, simSec);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    watch();
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (o.stopIf && o.stopIf()) break;
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    D.input('sprint', !!o.sprint && d > 0.2);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sprint', false);
};

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'shotengai') return fail('region is not shotengai');
  // M04's patrol: the lane anchors of the arcade, a lap every 60 s.
  const lane = [];
  for (let i = 0; i < 64; i++) {
    const a = D.region('anchorPos', { name: `bike_lane_${i}` });
    if (!a) break;
    lane.push(`bike_lane_${i}`);
  }
  if (lane.length < 4) return fail(`the arcade has no bike lane anchors (${lane.length})`);
  if (!D.respawn('vending_row')) return fail('no vending_row anchor');
  await S.waitSim(0.5);
  const spawned = D.region('aiSpawn', { spec: { id: ID, archetype: 'officer', bike: { lane, period: PERIOD, offset: 3 } } });
  if (!spawned) return fail('the bike patrol did not spawn');
  const g0 = officer();
  if (!g0 || !g0.away || !g0.bike) return fail(`the officer is not waiting off stage: ${JSON.stringify(g0)}`);
  const lights = D.region('lightInfo').sources.map((s) => s.id);
  if (!lights.includes(`headlight:${ID}`)) return fail(`the headlight is not a registered light source: ${JSON.stringify(lights)}`);
  const e0 = mark();
  note(`officer off stage, lane ${g0.bike.length} m, next lap at ${g0.bike.nextStart} s`);

  // ---- A. Under the second vending machine (x 5.66): the slot mouth, then in.
  await goto(5.66, 2.95, { tol: 0.06 });
  {
    const t0 = now();
    while (pos()[2] < 3.32) {
      watch();
      if (now() - t0 > 8) return fail(`could not get under the vending machine (${why()})`);
      move(0, 1);
      await S.frames(1);
    }
    stop();
  }
  note(`under the vending machine at ${JSON.stringify(pos().map(r2))}, mode ${player().mode}, light ${player().light}`);
  // Laps 0 and 1 ride past.
  await waitWatching('lap 1 to end', () => bikeEvents(e0).includes('exit1'), 150);
  if (passes.length < 2) return fail(`the officer passed the vending row ${passes.length} times in laps 0 and 1 (${bikeEvents(e0)})`);
  if (aiEvents(e0).length > 0) return fail(`the rat under the vending machine was noticed: ${aiEvents(e0)}`);
  if (watchMeter >= 0.3) return fail(`his meter reached ${watchMeter} with the rat under the vending machine`);
  // sfx:play is not kept in the debug event log; the bell is the ai:bike 'bell' beat (it plays sfx_bicycle_bell, bikePatrol.test.ts).
  const bellTimes = since(e0).filter((e) => e.type === 'ai:bike' && e.data.id === ID && e.data.phase === 'bell').map((e) => e.t);
  const enterTimes = since(e0).filter((e) => e.type === 'ai:bike' && e.data.id === ID && e.data.phase === 'enter').map((e) => e.t);
  const bells = bellTimes.length;
  for (let k = 0; k < Math.min(bells, enterTimes.length); k++) if (!(enterTimes[k] - bellTimes[k] > 0.5)) return fail(`the bell did not ring before entry ${k}: bells ${bellTimes}, enters ${enterTimes}`);
  if (bells < 2) return fail(`the bell rang ${bells} times for 2 laps`);
  note(`laps 0 and 1 done: passes ${passes.map(r2)}, bells ${bells}, max meter ${watchMeter}`);

  // ---- B. Out, onto the lane east of the vending row, facing west (the way he comes).
  {
    const t0 = now();
    while (pos()[2] > 2.9) {
      watch();
      if (now() - t0 > 8) return fail(`could not get out from under the vending machine (${why()})`);
      move(0, -1);
      await S.frames(1);
    }
    stop();
  }
  const SPOT = [13.0, LANE_Z];
  await goto(SPOT[0], SPOT[1], { tol: 0.08 });
  await goto(SPOT[0] - 0.3, SPOT[1], { tol: 0.1 });
  stop();
  D.region('cameraPlace', { yaw: -Math.PI / 2, pitch: 0.32 });
  const e1 = mark();
  const darkLight = player().light;
  note(`standing on the lane at ${JSON.stringify(pos().map(r2))}, light ${darkLight}, waiting for lap 2`);
  await waitWatching('lap 2 to enter', () => bikeEvents(e0).includes('enter2'), 60);
  // The approach: he is about 6 m off.
  await waitWatching('the officer about 6 m away', () => {
    const g = officer();
    return g && !g.away && g.pos[0] > SPOT[0] - 6.5;
  }, 20);
  D.region('cameraPlace', { yaw: -Math.PI / 2, pitch: 0.32 });
  await S.frames(1);
  await S.shot('bike_approach');
  // The pool comes over the rat.
  let maxLight = 0;
  let poolShot = false;
  {
    const t0 = now();
    for (;;) {
      watch();
      const l = player().light;
      maxLight = Math.max(maxLight, l);
      if (l >= 0.8 && !poolShot) {
        poolShot = true;
        await S.shot('bike_headlight_pool');
      }
      const g = officer();
      const noticed = aiEvents(e1).length > 0;
      // He sees it from a few metres off and brakes; the pool rolls over the rat while he stops.
      const stopped = g && g.bike && (g.bike.phase === 'dismounting' || g.bike.phase === 'onfoot');
      if (noticed && (poolShot || stopped)) break;
      if (now() - t0 > 15) return fail(`the officer did not notice the rat in his headlight in 15 s (${why()}, max light ${maxLight})`);
      await S.frames(1);
    }
  }
  const g1 = officer();
  note(`noticed: ${aiEvents(e1)}, bike ${bikeEvents(e1)}, max light ${maxLight}, officer at ${JSON.stringify(g1.pos)}, ${g1.state}`);
  if (passes.length < 3) return fail(`lap 2 did not pass the vending row (${passes.length} passes)`);
  for (let k = 1; k < passes.length; k++) {
    const gap = passes[k] - passes[k - 1];
    if (Math.abs(gap - PERIOD) > 2) return fail(`passes ${k - 1} and ${k} of the vending row are ${r2(gap)} s apart (want 60 +- 2): ${passes.map(r2)}`);
  }
  if (darkLight >= 0.8) return fail(`the lane spot was already lit before the bike came (${darkLight})`);
  if (maxLight < 0.8) return fail(`the rat in the headlight pool read ${maxLight} (want at least 0.8)`);
  if (!poolShot) await S.shot('bike_headlight_pool');
  if (aiEvents(e1).length === 0) return fail('the officer did not notice the rat in his headlight');

  // He stops and steps off; the rat runs for the alley.
  await waitWatching('the officer to step off the bike', () => bikeEvents(e1).includes('dismounted2'), 10);
  D.region('cameraPlace', { yaw: Math.PI / 2, pitch: 0.2 });
  await goto(17.4, 3.4, { sprint: true, tol: 0.2, timeout: 20 });
  await goto(18.2, 5.6, { sprint: true, tol: 0.2, timeout: 20 });
  note(`rat in the alley at ${JSON.stringify(pos().map(r2))}: ${aiEvents(e1)}`);
  // He works on foot, then rides on.
  await waitWatching('the officer back on the bike', () => bikeEvents(e1).includes('mounted2'), 90);
  await waitWatching('the officer to ride off stage', () => bikeEvents(e1).includes('exit2'), 40);
  const states = aiEvents(e1);
  const bikes = bikeEvents(e1);
  note(`states ${states}; bike ${bikes}`);
  if (!states.some((s) => /investigate|alert|search/.test(s))) return fail(`he never investigated on foot: ${states}`);
  if (!states.some((s) => s.startsWith('return>idle'))) return fail(`he never came back calm to the bike: ${states}`);
  const order = ['brake2', 'stopped2', 'dismounted2', 'mount2', 'mounted2', 'exit2'].map((p) => bikes.indexOf(p));
  if (order.some((i) => i < 0) || order.some((i, k) => k > 0 && i < (order[k - 1] ?? 0))) return fail(`bike phases out of order: ${bikes}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.timeScale(1);
}
