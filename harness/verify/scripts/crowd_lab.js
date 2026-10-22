// Pedestrian crowds (P4-013, GAME.md "Chapter 3 systems": Crowds). Page-side: the body of an async function. Rules (VERIFY.md
// autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, sneak, sprint); the script reads state, events,
// region('crowd') and region('aiState') (read only), region('anchorPos'), region('lightAt') and region('cameraYaw'). Setups:
// respawn on an anchor, region('crowd', {op: 'spawn'}) (six walkers on the four sidewalk lanes), region('crowd', {op: 'stage'})
// (a walker at a place on his lane) and region('aiSpawn') (the officer at his post). The camera is placed only for the stills.
// Region test_street_long at dusk.
//   A  six walkers, both ways: three northbound, three southbound, each at 1.2 to 1.5 m/s (measured over 4 s), lanes quoted.
//   B  Haru stands in the east northbound lane; a walker comes up the lane: crowd:kick, the rat goes 0.4 m (+-0.1) aside, a
//      scuffle noise, no catch (no ai:caught, no caught event).
//   C  Haru walks up the lamp lit sidewalk just off the lane with a walker catching up: he notices within 1.5 m and shrieks
//      (crowd:shriek, his alert bark, a 4 m lure noise at the spot); the officer standing 3.3 m off with his back to the
//      sidewalk hears it and walks to the spot (ai:state to investigate, his goal within 0.6 m of the spot). The walker never
//      chases: he stands a moment and walks on along his lane.
// Shots: crowd_rat_height (the sidewalk from rat height, walkers both ways), crowd_kick (just after the kick), crowd_shriek.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log, summary: log.slice(-10).join(' | ') });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const crowd = () => D.region('crowd');
const walkers = () => crowd().walkers;
const walker = (id) => walkers().find((w) => w.id === id);
const officer = () => {
  const g = D.region('aiState', { id: 'officer' });
  return Array.isArray(g) ? g[0] : undefined;
};
const anchor = (name) => D.region('anchorPos', { name });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const now = () => S.clock().t;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const why = () => `rat ${JSON.stringify(pos().map(r2))}, walkers ${walkers().map((w) => `${w.id}@${w.lane} s ${r2(w.s)}${w.away ? ' away' : ''} m ${w.meter}`).join(', ')}`;
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const still = async (name, cam) => {
  const yaw0 = camYaw();
  D.hud(false);
  // The officer's floor wedge stays out of the stills (it is a gameplay overlay on the road).
  D.region('aiCones', { on: false });
  D.setCamera(cam);
  await S.frames(3);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  D.region('aiCones', { on: true });
  D.hud(true);
  await S.frames(1);
};

try {
  D.timeScale(SCALE);
  D.ui('setting', { path: 'access.subtitles', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'test_street_long') return fail(`region is ${D.state().region}, not test_street_long`);
  if (!D.respawn('crowd_rat')) return fail('no anchor crowd_rat');
  const made = D.region('crowd', { op: 'spawn', count: 6 }).ids;
  if (!made || made.length !== 6) return fail(`spawned ${JSON.stringify(made)}, not six walkers`);
  const post = anchor('guard_post');
  if (!D.region('aiSpawn', { spec: { id: 'officer', archetype: 'officer', route: [{ anchor: 'guard_post', wait: 600, yaw: -Math.PI / 2 }] } })) return fail('the officer did not spawn');

  // ---- A: six walkers both ways at 1.2 to 1.5 m/s.
  await S.waitSim(0.5);
  const w0 = walkers();
  const north = w0.filter((w) => /_n$/.test(w.lane));
  const south = w0.filter((w) => /_s$/.test(w.lane));
  note(`A lanes: ${w0.map((w) => `${w.id} ${w.look} ${w.lane} s ${r2(w.s)} ${w.speed} m/s`).join(', ')}`);
  if (north.length !== 3 || south.length !== 3) return fail(`A: ${north.length} northbound and ${south.length} southbound, not 3 and 3`);
  const t0 = now();
  const s0 = Object.fromEntries(w0.map((w) => [w.id, { s: w.s, pos: w.pos }]));
  await S.waitSim(4);
  const dt = now() - t0;
  const speeds = [];
  for (const w of walkers()) {
    const a = s0[w.id];
    if (!a || w.away || w.s < a.s) continue; // wrapped round to the lane start in the window: not measured
    speeds.push({ id: w.id, lane: w.lane, v: (w.s - a.s) / dt, dz: w.pos[2] - a.pos[2] });
  }
  note(`A measured over ${r2(dt)} s: ${speeds.map((x) => `${x.id} ${x.lane} ${r3(x.v)} m/s (dz ${r2(x.dz)})`).join(', ')}`);
  if (speeds.length < 4) return fail(`A: only ${speeds.length} walkers measured`);
  for (const x of speeds) {
    if (x.v < 1.18 || x.v > 1.52) return fail(`A: ${x.id} walks ${r3(x.v)} m/s`);
  }
  if (!speeds.some((x) => x.dz > 3) || !speeds.some((x) => x.dz < -3)) return fail('A: not both ways');
  // The sidewalk from rat height: stage two walkers coming at the camera and one going away, then the still.
  // On the east sidewalk: one walker 3 m ahead coming at the camera, one 2 m ahead going away (the doorway's diagonal is the
  // first 1.34 m of the northbound lane, 1.9 m of the southbound one).
  const eastN = w0.find((w) => w.lane === 'east_n');
  const eastS = w0.find((w) => w.lane === 'east_s');
  const camZ = 11.2;
  D.region('crowd', { op: 'stage', id: eastN.id, s: 1.34 + (camZ + 1.4 - 10.3) });
  D.region('crowd', { op: 'stage', id: eastS.id, s: 1.9 + (42.1 - (camZ + 4.2)) });
  await S.waitSim(0.6);
  await still('crowd_rat_height', { pos: [5.25, 0.15, camZ], target: [5.25, 0.62, camZ + 8] });

  // ---- B: the kick. Haru stands in the east northbound lane; one walker comes up it from 4 m behind, the other east walkers are
  // sent off the near end first.
  const lane = crowd().lanes.find((l) => l.id === 'east_n');
  // Distance along the lane to the point level with z (the lane's first leg is the doorway's diagonal).
  const p0 = lane.points[0];
  const p1 = lane.points[1];
  const laneS = (z) => Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) + (z - p1[2]);
  const spotB = anchor('crowd_walk');
  for (const w of walkers()) if (w.lane === 'east_s' || w.lane === 'east_n') D.region('crowd', { op: 'stage', id: w.id, s: w.id === eastN.id ? Math.max(0.5, laneS(spotB[2] - 4)) : 999 });
  const eB = mark();
  if (!D.respawn('crowd_walk')) return fail('no anchor crowd_walk');
  const ratB = pos();
  note(`B the rat at ${JSON.stringify(ratB.map(r2))}, ${eastN.id} 4 m behind it in the lane`);
  await until('the kick', () => since(eB, 'crowd:kick').length > 0, 12);
  const kick = since(eB, 'crowd:kick')[0];
  await S.waitSim(0.5);
  const after = pos();
  const moved = flat(after, kick.data.at);
  const side = (after[0] - kick.data.at[0]) * kick.data.dir[0] + (after[2] - kick.data.at[2]) * kick.data.dir[1];
  note(`B @${kick.t.toFixed(2)}s crowd:kick by ${kick.data.id} at ${JSON.stringify(kick.data.at.map(r2))} dir ${JSON.stringify(kick.data.dir.map(r2))}: the rat moved ${r3(moved)} m (${r3(side)} m along the kick), now ${JSON.stringify(after.map(r2))}`);
  const scuffle = since(eB, 'noise:emit').find((e) => e.data.kind === 'scuffle' && String(e.data.source).startsWith('kick:'));
  if (!scuffle) return fail('B: no scuffle noise from the kick');
  note(`B noise: ${scuffle.data.kind} ${scuffle.data.radius} m from ${scuffle.data.source}`);
  const caughtB = since(eB).filter((e) => e.type === 'ai:caught' || (e.type === 'mission:event' && e.data.type === 'caught'));
  if (caughtB.length > 0) return fail(`B: a catch after the kick: ${JSON.stringify(caughtB)}`);
  if (Math.abs(side - 0.4) > 0.1 || Math.abs(moved - 0.4) > 0.1) return fail(`B: kicked ${r3(side)} m, not 0.4 (+-0.1)`);
  await still('crowd_kick', { pos: [after[0] - 0.9, 0.3, after[2] - 1.1], target: [after[0] + 0.1, 0.25, after[2] + 0.6] });

  // ---- C: the shriek. Haru walks north up the lamp lit sidewalk 0.4 m off the lane; a walker catches up from behind.
  if (!D.respawn('crowd_lamp')) return fail('no anchor crowd_lamp');
  for (const w of walkers()) if (w.lane === 'east_n' || w.lane === 'east_s') D.region('crowd', { op: 'stage', id: w.id, s: 999 });
  await S.waitSim(0.6);
  const ratC = pos();
  const lightC = D.region('lightAt', { pos: [ratC[0], ratC[1], ratC[2] + 1.5] });
  note(`C light on the sidewalk by the lamp: ${typeof lightC === 'number' ? r3(lightC) : JSON.stringify(lightC)}`);
  await until('a northbound walker back on the lane', () => walkers().some((w) => w.lane === 'east_n' && !w.away), 8);
  const ped = walkers().find((w) => w.lane === 'east_n' && !w.away);
  D.region('crowd', { op: 'stage', id: ped.id, s: Math.max(0.3, laneS(ratC[2] - 1.75)) });
  const eC = mark();
  let shrieked = null;
  let ahead = null;
  const zEnd = ratC[2] + 6;
  for (;;) {
    if (since(eC, 'crowd:shriek').length > 0) {
      shrieked = since(eC, 'crowd:shriek')[0];
      break;
    }
    if (pos()[2] > zEnd || now() - eC > 12) break;
    const w = walker(ped.id);
    if (w && ahead === null) ahead = r2(pos()[2] - w.pos[2]);
    move((5.15 - pos()[0]) * 4, 1);
    await S.frames(1);
  }
  stop();
  if (!shrieked) return fail(`C: no shriek (walker ${JSON.stringify(walker(ped.id))})`);
  const spot = shrieked.data.at;
  note(`C @${shrieked.t.toFixed(2)}s crowd:shriek by ${shrieked.data.id} at meter ${shrieked.data.meter}, ${r2(flat(shrieked.data.pos, spot))} m from the rat (the walker started ${ahead} m behind)`);
  await S.waitSim(0.4);
  // From the road, square on to the pair: the walker stopped short of the rat, staring at it.
  const wp = walker(shrieked.data.id)?.pos ?? shrieked.data.pos;
  const mid = [(wp[0] + spot[0]) / 2, 0, (wp[2] + spot[2]) / 2];
  await still('crowd_shriek', { pos: [mid[0] - 1.7, 0.3, mid[2] - 0.15], target: [mid[0] + 0.3, 0.52, mid[2] + 0.05] });
  const shout = since(eC, 'noise:emit').find((e) => e.data.kind === 'shout' && e.data.source === `human:${shrieked.data.id}`);
  if (!shout || shout.data.radius !== 4 || shout.data.lure !== true) return fail(`C: the shriek noise is ${JSON.stringify(shout && shout.data)}`);
  const bark = since(eC, 'ai:state').find((e) => e.data.id === shrieked.data.id && e.data.to === 'alert' && e.data.archetype === 'pedestrian');
  if (!bark) return fail('C: no pedestrian alert state (the bark)');
  note(`C noise ${shout.data.kind} ${shout.data.radius} m lure at ${JSON.stringify(shout.data.pos.map(r2))}, ${r2(flat(shout.data.pos, post))} m from the officer`);
  await until('the officer goes to the spot', () => officer() && officer().state === 'investigate', 4);
  const gEv = since(eC, 'ai:state').filter((e) => e.data.id === 'officer');
  for (const e of gEv) note(`C @${e.t.toFixed(2)}s officer ${e.data.from} > ${e.data.to} (${e.data.reason})`);
  if (!gEv.some((e) => e.data.to === 'investigate' && e.data.reason === 'heard')) return fail(`C: the officer did not investigate on hearing it: ${JSON.stringify(gEv.map((e) => e.data))}`);
  const goal = officer().goal;
  if (!goal || flat(goal, spot) > 0.6) return fail(`C: the officer's goal ${JSON.stringify(goal)} is not the spot ${JSON.stringify(spot)}`);
  const g0 = officer().pos;
  await S.waitSim(2.5);
  const g1 = officer().pos;
  note(`C officer walks to the spot: ${r2(flat(g0, spot))} m > ${r2(flat(g1, spot))} m in 2.5 s`);
  if (flat(g1, spot) >= flat(g0, spot) - 0.5) return fail('C: the officer did not walk toward the spot');
  // The walker never chases: he stands a moment, then walks on along his lane (north, away from the spot).
  await S.waitSim(1.5);
  const wAfter = walker(shrieked.data.id);
  note(`C the walker after: ${wAfter ? `${wAfter.lane} s ${r2(wAfter.s)} at ${JSON.stringify(wAfter.pos.map(r2))} startled ${wAfter.startled}` : 'away'}`);
  if (wAfter && !wAfter.away && wAfter.pos[2] < shrieked.data.pos[2] + 0.5) return fail('C: the walker did not walk on');
  const caughtC = since(eC).filter((e) => e.type === 'ai:caught' && e.data.id === shrieked.data.id);
  if (caughtC.length > 0) return fail('C: the walker caught the rat');

  return { ok: true, log, summary: log.filter((l) => /^\S+ [ABC] /.test(l)).join(' | ') };
} catch (e) {
  stop();
  return fail(String(e && e.message ? e.message : e));
}
