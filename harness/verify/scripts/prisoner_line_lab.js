// P6-019 mass escort on prisoner_lab: Haru leads eight prisoners through a squeeze, a 0.25 m hop and a conveyor ride. Page-side: the
// body of an async function. Rules (VERIFY.md autopilot): Haru is driven ONLY through window.__nezumi.debug.input; the script stages
// the cast once (region('prisoners', {op:'spawn'}), caged, then free), a staff member later (aiSpawn) and a real gas cloud.
//   1 The cages hold: a squeak calls nobody. `free`, and a squeak calls all eight (prisoners:called).
//   2 The 9 cm slot: each crawls it (verb squeeze), none crosses the wall anywhere else.
//   3 The 0.25 m step: up and down (verb jump, feet at 0.25).
//   4 The belt: Haru hops on and stands; each prisoner boards and comes off (prisoners:ride, 8 and 8) at the belt's speed.
//   5 All eight past the belt, none lost, none blocked. Shots from rat height and from the follow camera.
//   6 Sneaking 1.5 s sits all of them, a squeak gets them up (the chip stays 8 of 8).
//   7 Through the door: a kujo_staff member sees one and goes to grab it: escort:grabbed, pup_lost, count 7, never caught.
//   8 A gas cloud on the last rat: gas:contact from the hazard system, the rat runs back (follow > flee).
// Timing (P2-122): lockstep, the script steers once per render frame, waits are game conditions with sim second timeouts.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const line = () => D.region('prisoners');
const by = () => Object.fromEntries((line()?.pups ?? []).map((p) => [p.id, p]));
const fail = (reason) => ({ ok: false, reason, log, line: line() });
const now = () => S.clock().t;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const press = (action, frameCount = 5) => S.press(action, frameCount);
const camYaw = () => D.region('cameraYaw');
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
const why = () => {
  const l = line();
  return `haru ${JSON.stringify(r2(pos()))} ${player().mode}, sit ${JSON.stringify(l?.sit)}, ${l ? l.pups.map((p) => `${p.id} ${p.state}/${p.follower} ${p.verb} ${JSON.stringify(p.pos)} gap ${p.gap} ${p.blockedBy.join('|')}`).join('; ') : 'none'}`;
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: why });

// Per frame watch: each rat's verbs, where it crossed the slot wall, the highest feet, the states.
const WALL = { x: 3.68, slotHalf: 0.07 };
const seen = {};
const watch = () => {
  for (const q of line().pups) {
    const w = (seen[q.id] ??= { verbs: [], crossZ: [], prevX: q.pos[0], maxY: -9, states: [] });
    if (w.verbs[w.verbs.length - 1] !== q.verb) w.verbs.push(q.verb);
    if (w.states[w.states.length - 1] !== q.state) w.states.push(q.state);
    w.maxY = Math.max(w.maxY, q.pos[1]);
    if ((w.prevX - WALL.x) * (q.pos[0] - WALL.x) < 0) w.crossZ.push(+q.pos[2].toFixed(3));
    w.prevX = q.pos[0];
  }
};
// One still of a rat half through the slot, from the far side at rat height: the crawl under the lintel.
let slotShotDone = false;
const slotShot = async () => {
  if (slotShotDone || !line().pups.some((p) => p.verb === 'squeeze' && Math.abs(p.pos[0] - 3.68) < 0.05)) return;
  slotShotDone = true;
  const yaw0 = camYaw();
  D.setCamera({ pos: [4.25, 0.1, 0.42], target: [3.76, 0.05, 0] });
  await S.frames(2);
  await S.shot('prisoner_slot');
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    move(x - p[0], z - p[2]);
    watch();
    await slotShot();
    await S.frames(1);
  }
  if (!o.keepMoving) stop();
};
const standFor = async (sec) => {
  const t0 = now();
  stop();
  while (now() - t0 < sec) {
    watch();
    await S.frames(1);
  }
};
const shot = async (name, cam) => {
  if (cam) {
    D.setCamera(cam);
    await S.frames(3);
  }
  await S.shot(name);
};
const followCam = async () => {
  D.region('cameraPlace', {});
  await S.frames(3);
};
const states = () => line().pups.map((p) => `${p.id}:${p.state}`).join(' ');
const transitions = (t) => since(t, 'prisoners:state').map((e) => `${e.data.id} ${e.data.from}>${e.data.to}`);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'prisoner_lab') return fail('region is not prisoner_lab');
  D.respawn('start');
  await S.waitSim(0.4);
  const l0 = D.region('prisoners', { op: 'spawn', caged: true });
  if (!l0 || l0.pups.length !== 8) return fail(`no line of eight: ${JSON.stringify(l0)}`);
  await S.waitSim(0.5);
  const e0 = mark();
  await press('squeak');
  await S.waitSim(0.6);
  if (since(e0, 'prisoners:called').length > 0 || line().counts.with !== 0) return fail(`a squeak called a caged prisoner: ${states()}`);
  note('caged: a squeak calls nobody');
  const freed = D.region('prisoners', { op: 'free' });
  if (freed.length !== 8) return fail(`free let out ${JSON.stringify(freed)}`);

  // ---- 1. The squeak calls all eight.
  await shot('prisoner_cells', { pos: [2.5, 0.3, -1.2], target: [1.4, 0.05, 0.1] });
  await followCam();
  await S.waitSim(1.6); // the squeak's cooldown
  const e1 = mark();
  await press('squeak');
  await until('all eight come', () => line().counts.with === 8, 4);
  const called = since(e1, 'prisoners:called')[0];
  note(`squeak: called ${JSON.stringify(called?.data.ids)}; transitions ${transitions(e1).filter((s) => s.endsWith('nest>follow')).length} nest>follow`);
  if (!called || called.data.ids.length !== 8) return fail('the squeak did not call all eight');
  await standFor(0.5);

  // ---- 2. The slot. Haru crawls through and waits past it long enough for a shot of the crawl.
  await goto(3.42, 0, { tol: 0.03 });
  for (let i = 0; i < 900 && !(player().mode === 'ground' && pos()[0] > 3.9); i++) {
    move(1, 0);
    watch();
    await S.frames(1);
  }
  if (pos()[0] < 3.9) return fail(`Haru did not squeeze through (${why()})`);
  await goto(4.72, 0, { keepMoving: true, tol: 0.03 });

  // ---- 3. The step: a jump from just short of it onto the top.
  let hopped = false;
  D.input('jump', true);
  for (let i = 0; i < 40; i++) {
    move(1, 0);
    watch();
    await S.frames(1);
  }
  D.input('jump', false);
  await until('on the step', () => {
    move(1, 0);
    watch();
    const p = pos();
    hopped = player().mode === 'ground' && p[1] > 0.2;
    return hopped || player().mode === 'hang' || player().mode === 'mantle';
  }, 3);
  if (!hopped) return fail(`Haru did not land on the step cleanly: ${player().mode}`);
  note(`on the step at ${JSON.stringify(r2(pos()))}`);
  await goto(6.72, 0, { keepMoving: true, tol: 0.05 });
  note(`off the step at ${JSON.stringify(r2(pos()))} ${player().mode}`);

  // ---- 4. The belt: a jump onto its end, then he stands and rides.
  const eB = mark();
  D.input('jump', true);
  let rode = null;
  for (let i = 0; i < 120 && !rode; i++) {
    move(1, 0);
    watch();
    await S.frames(1);
    if (i === 16) D.input('jump', false);
    rode = since(eB, 'belt:ride').find((e) => e.data.phase === 'board') ?? null;
  }
  D.input('jump', false);
  if (!rode) return fail(`Haru never boarded (${why()})`);
  await goto(7.9, 0, { tol: 0.1, timeout: 6 });
  note(`boarded: Haru at ${JSON.stringify(r2(pos()))}`);
  // He stands and rides; the line comes after him. Shots while the first rats are on the belt.
  let ridden = false;
  const tRide = now();
  let shotRide = false;
  let shotFollow = false;
  while (now() - tRide < 40) {
    stop();
    watch();
    if (since(eB, 'prisoners:ride').filter((e) => e.data.phase === 'board').length >= 3 && !shotRide) {
      shotRide = true;
      const p = pos();
      note(`mid ride: ${states()}`);
      await shot('prisoner_belt_ride', { pos: [p[0] - 1.4, 0.34, 1.0], target: [p[0] - 1.2, 0.2, 0] });
      await followCam();
    }
    // The follow camera turned back along the belt: Haru in front, the line riding after him.
    if (since(eB, 'prisoners:ride').filter((e) => e.data.phase === 'board').length >= 6 && !shotFollow) {
      shotFollow = true;
      D.region('cameraPlace', { yaw: -Math.PI / 2 });
      await S.frames(6);
      await shot('prisoner_line_follow');
      D.region('cameraPlace', { yaw: Math.PI / 2 });
      await S.frames(3);
    }
    if (pos()[0] > 12.05) {
      ridden = true;
      break;
    }
    await S.frames(1);
  }
  if (!ridden) return fail(`Haru never reached the belt's end (${why()})`);
  if (!slotShotDone) return fail('no shot of a rat in the slot');
  if (!shotFollow) return fail(`no follow camera shot: ${since(eB, 'prisoners:ride').length} ride events`);
  if (line().counts.with !== 8) return fail(`the line sat down behind a riding Haru: ${states()}`);

  // ---- 5. Off the end, through the door and round the wall (the line needs about 3.3 m past the belt's end, or its tail stands on
  // the running belt): all eight must come off the belt.
  await goto(14.7, 0, { tol: 0.1, keepMoving: true });
  await goto(15.7, 0, { tol: 0.1, keepMoving: true });
  await goto(17.6, 1.0, { tol: 0.12 });
  const ride = since(eB, 'prisoners:ride');
  const allOff = () => since(eB, 'prisoners:ride').filter((e) => e.data.phase === 'off').length >= 8;
  await until('all eight off the belt', () => {
    watch();
    return allOff();
  }, 30);
  const boards = since(eB, 'prisoners:ride').filter((e) => e.data.phase === 'board');
  const offs = since(eB, 'prisoners:ride').filter((e) => e.data.phase === 'off');
  note(`belt: ${boards.length} boards ${JSON.stringify(boards.map((e) => e.data.id))}; ${offs.length} offs at x ${JSON.stringify(offs.map((e) => +e.data.pos[0].toFixed(2)))}`);
  if (new Set(boards.map((e) => e.data.id)).size !== 8 || new Set(offs.map((e) => e.data.id)).size !== 8) return fail(`not all eight rode: ${ride.length}`);
  await until('the line has stopped', () => {
    watch();
    return line().pups.every((p) => p.pos[0] > 12.3 && p.speed < 0.05);
  }, 20);
  const c5 = line().counts;
  note(`arrived: ${JSON.stringify(c5)}, ${line().pups.map((p) => `${p.id} ${JSON.stringify(r2(p.pos))} gap ${p.gap}`).join('; ')}`);
  if (c5.line !== 8 || c5.lost !== 0) return fail(`not all arrived: ${JSON.stringify(c5)}`);
  for (const [id, w] of Object.entries(seen)) {
    note(`${id}: verbs ${w.verbs.join('>')} crossed the wall at z ${JSON.stringify(w.crossZ)} highest ${w.maxY.toFixed(3)} states ${w.states.join('>')}`);
    if (!w.verbs.includes('squeeze')) return fail(`${id} never crawled: ${w.verbs}`);
    if (!w.verbs.includes('jump')) return fail(`${id} never hopped: ${w.verbs}`);
    if (w.crossZ.length !== 1 || Math.abs(w.crossZ[0]) > WALL.slotHalf) return fail(`${id} crossed the wall at z ${w.crossZ}`);
    if (w.maxY < 0.24 || w.maxY > 0.5) return fail(`${id} highest feet ${w.maxY}`);
    if (w.states.includes('lost') || w.verbs.includes('climb') || w.verbs.includes('balance')) return fail(`${id} ${w.verbs} ${w.states}`);
  }
  const blocked = line().pups.filter((p) => p.follower === 'blocked');
  if (blocked.length) return fail(`blocked at the end: ${why()}`);

  // Rat height along the stopped line, and the follow camera.
  const lS = line();
  const order = lS.order.map((id) => by()[id]);
  const ahead = [pos(), ...order.map((p) => p.pos)];
  for (let i = 1; i < ahead.length; i++) {
    const d = flat(ahead[i], ahead[i - 1]);
    if (d < 0.2 || d > 1.0) return fail(`${lS.order[i - 1]} stands ${d.toFixed(2)} m from the one ahead (want 0.2 to 1.0)`);
  }
  const lastP = order[7].pos;
  const firstP = order[0].pos;
  D.setCamera({ pos: [(lastP[0] + firstP[0]) / 2 + 0.2, 0.16, 1.05], target: [(lastP[0] + firstP[0]) / 2, 0.07, 0] });
  await S.frames(4);
  await shot('prisoner_line_side');
  D.setCamera({ pos: [lastP[0] - 0.6, 0.12, lastP[2] + 0.28], target: [lastP[0] + 0.7, 0.06, lastP[2] - 0.02] });
  await S.frames(4);
  await shot('prisoner_line_rat_height');
  await followCam();
  await S.frames(10);

  // ---- 6. Sneaking 1.5 s sits them all, even moving; a squeak gets them up.
  // (They sat already while Haru stood waiting for them: a squeak gets them up first.)
  await press('squeak');
  await until('they stand', () => line().counts.with === 8, 4);
  await standFor(0.3);
  const e6 = mark();
  D.input('sneak', true);
  const t6 = now();
  while (now() - t6 < 2.2 && line().counts.waiting < 8) {
    move(Math.sin(now() * 2), Math.cos(now() * 2));
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  await until('all eight sit', () => line().counts.waiting === 8, 6);
  const sitAt = transitions(e6).filter((s) => s.endsWith('follow>sit')).length;
  note(`sneak: ${sitAt} follow>sit`);
  if (sitAt !== 8) return fail(`expected eight follow>sit: ${transitions(e6)}`);
  const chipSit = D.ui('state').hud.prisoners;
  note(`HUD sitting: ${JSON.stringify(chipSit)}`);
  if (chipSit?.text !== '8 of 8 with you') return fail(`chip ${JSON.stringify(chipSit)}`);
  await shot('prisoner_sit_chip');
  await S.waitSim(0.3);
  const e6b = mark();
  await press('squeak');
  await until('they get up', () => line().counts.with === 8, 4);
  note(`squeak: ${transitions(e6b).filter((s) => s.endsWith('sit>follow')).length} sit>follow`);

  // ---- 7. The staff member comes up behind the last rats in the hall; Haru is out of his sight behind the door wall.
  await standFor(0.6);
  const tailId = line().order[7];
  const tail = by()[tailId];
  note(`line before the staff: ${line().pups.map((p) => `${p.id} ${JSON.stringify(r2(p.pos))}`).join('; ')}`);
  const eG = mark();
  if (!D.region('aiSpawn', { spec: { id: 'staff_grab', archetype: 'kujo_staff', at: 'staff_post', overrides: { hearing: 0 } } })) return fail('no staff spawned');
  D.region('aiStage', { id: 'staff_grab', at: [tail.pos[0] - 1.6, 0, tail.pos[2] + 1.0], yaw: Math.atan2(1.6, -1.0) });
  await until('escort:grabbed', () => {
    watch();
    return since(eG, 'escort:grabbed').length > 0;
  }, 30);
  const grabbed = since(eG, 'escort:grabbed')[0];
  note(`grabbed: ${JSON.stringify(grabbed.data)}`);
  await S.waitSim(0.2);
  const c7 = line().counts;
  const lostE = since(eG, 'mission:event').filter((e) => e.data.type === 'pup_lost').map((e) => e.data.data);
  const caught = since(eG, 'mission:event').filter((e) => e.data.type === 'caught');
  note(`after the grab: ${JSON.stringify(c7)}, pup_lost ${JSON.stringify(lostE)}, caught ${caught.length}, chip ${JSON.stringify(D.ui('state').hud.prisoners)}`);
  if (c7.lost !== 1 || c7.line !== 7) return fail(`a grab should leave 7 in the line: ${JSON.stringify(c7)}`);
  if (lostE.length !== 1 || lostE[0].id !== grabbed.data.id) return fail(`pup_lost ${JSON.stringify(lostE)}`);
  if (caught.length) return fail('Haru was caught');
  if (D.ui('state').hud.prisoners?.text !== '7 of 8 with you') return fail('chip did not fall to 7');
  await shot('prisoner_grabbed_chip');
  D.region('aiRemove', { id: 'staff_grab' });

  // ---- 8. A real gas cloud on the last rat of the line: the hazard system's contact.
  const gasId = line().order[line().order.length - 1];
  const gasRat = by()[gasId];
  const eGas = mark();
  D.region('hazards', { spawn: { pos: gasRat.pos, radius: 0.5, drift: [0, 0], life: 12 } });
  await until('gas:contact', () => since(eGas, 'gas:contact').some((e) => e.data.actorId === gasId), 4);
  await S.waitSim(0.2);
  const contact = since(eGas, 'gas:contact').find((e) => e.data.actorId === gasId);
  note(`gas: ${JSON.stringify(contact.data)}, ${gasId} ${by()[gasId].state}, transitions ${transitions(eGas).filter((s) => s.startsWith(gasId))}`);
  if (by()[gasId].state !== 'flee') return fail(`${gasId} should run from the gas: ${by()[gasId].state}`);
  D.region('hazards', { clear: true });

  const counts = D.region('prisoners', { op: 'count' });
  D.region('prisoners', { op: 'remove' });
  if (D.region('prisoners') !== null) return fail('remove left a line');
  note(`end: ${JSON.stringify(counts)}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e?.stack ?? e));
}
