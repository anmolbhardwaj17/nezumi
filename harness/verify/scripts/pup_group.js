// P3-016 group escort on test_street_pups: four pups follow Haru's squeak in a line. Page-side: the body of an async
// function. Rules (VERIFY.md autopilot): Haru is driven ONLY through window.__nezumi.debug.input; the script stages the
// start once (respawn at pup_start, region('pupLine', {op: 'spawn'}) puts the four pups on their nests), reads state and
// events, and at the very end sends the gas contact and a grab through the same staging command (as P3-007's gas clouds
// and a guard's catch will).
//   1 Haru squeaks by the nests: all four come (nest > follow).
//   2 He leads them over 15 m: south along x 5, through the 9 cm notch under the board (squeeze), a turn west along z 2.2
//     and a turn south toward the back wall. Every pup crawls the notch, none crosses the board anywhere else, none climbs.
//     Shot pup_line_behind: a fixed camera behind the last pup on the last leg, looking along the line at Haru.
//   3 He stops: once caught up and still 1.5 s they sit (follow > sit), HUD chip "0 with you, 4 waiting" (shot pup_sit,
//     the line from behind; shot pup_hud_chip, the game camera). He walks on 2 m: they stay put.
//   4 He squeaks: they come (sit > follow) and catch up.
//   5 Gas on the last pup: it runs home through the notch to its nest (follow > flee > nest). A grab on another: lost
//     (HUD "1 lost", shot pup_hud_lost).
// Timing (P2-122): lockstep, the script steers once per render frame, waits are game conditions with sim second timeouts.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const line = () => D.region('pupLine');
const pupsBy = () => Object.fromEntries(line().pups.map((p) => [p.id, p]));
const hudPups = () => D.ui('state').hud.pups;
const fail = (reason) => ({ ok: false, reason, log, pups: line() });
const now = () => S.clock().t;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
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
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const why = () => {
  const l = line();
  return `sit ${JSON.stringify(l?.sit)} haru ${JSON.stringify(r2(pos()))} ${player().mode}, pups ${l ? l.pups.map((p) => `${p.id} ${p.state}/${p.follower} ${p.verb} ${JSON.stringify(p.pos)} gap ${p.gap}`).join('; ') : 'none'}`;
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: why });

// Per frame watch: path length, each pup's verbs, where it crossed the board's line, the lowest and highest feet.
const B = { z0: 2.82, z1: 2.98, slotX: 5.0 };
let path = 0;
let lastP = null;
const seen = {};
const watch = () => {
  const p = pos();
  if (lastP) path += flat(p, lastP);
  lastP = [...p];
  for (const q of line().pups) {
    const w = (seen[q.id] ??= { verbs: [], crossX: [], prevZ: q.pos[2], maxY: -9, states: [] });
    if (w.verbs[w.verbs.length - 1] !== q.verb) w.verbs.push(q.verb);
    if (w.states[w.states.length - 1] !== q.state) w.states.push(q.state);
    w.maxY = Math.max(w.maxY, q.pos[1]);
    const mid = (B.z0 + B.z1) / 2;
    if ((w.prevZ - mid) * (q.pos[2] - mid) < 0) w.crossX.push(+q.pos[0].toFixed(3));
    w.prevZ = q.pos[2];
  }
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    move(x - p[0], z - p[2]);
    watch();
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
const shot = S.shot;
const followCam = async () => {
  D.region('cameraPlace', {});
  await S.frames(3);
};
const statesOf = () => line().pups.map((p) => `${p.id}:${p.state}`).join(' ');
const pupTransitions = (t) => since(t).filter((e) => e.type === 'pups:state').map((e) => `${e.data.id} ${e.data.from}>${e.data.to}`);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'test_street_pups') return fail('region is not test_street_pups');
  D.respawn('pup_start');
  await S.waitSim(0.4);
  const l0 = D.region('pupLine', { op: 'spawn' });
  if (!l0 || l0.pups.length !== 4) return fail(`no group of four pups spawned: ${JSON.stringify(l0)}`);
  note(`staged: Haru at ${JSON.stringify(r2(pos()))}, pups ${statesOf()}`);
  if (line().pups.some((p) => p.state !== 'nest')) return fail(`the pups should start in their nests: ${statesOf()}`);
  await S.waitSim(0.3);

  // ---- 1. The squeak calls all four.
  const e1 = mark();
  await press('squeak');
  await until('the pups come', () => line().counts.with === 4, 3);
  const called = since(e1).find((e) => e.type === 'pups:called');
  note(`squeak: ${statesOf()}; called ${JSON.stringify(called?.data.ids)}; transitions ${pupTransitions(e1).join(', ')}`);
  if (!called || called.data.ids.length !== 4) return fail('the squeak did not call all four pups');
  if (pupTransitions(e1).filter((s) => s.endsWith('nest>follow')).length !== 4) return fail(`expected four nest>follow transitions: ${pupTransitions(e1)}`);
  await standFor(0.6);

  // ---- 2. Lead them 15 m: south, the notch, west, south.
  await goto(5.0, 3.12, { tol: 0.03 });
  // Into the notch: push south until out the far side.
  for (let i = 0; i < 600 && !(player().mode === 'ground' && pos()[2] < 2.74); i++) {
    move(0, -1);
    watch();
    await S.frames(1);
  }
  if (pos()[2] > 2.74) return fail(`Haru did not squeeze through the notch (${why()})`);
  await goto(5.0, 2.2, { keepMoving: true });
  await goto(-2.3, 2.2, { keepMoving: true });
  // The last leg south toward the back wall; partway down, a fixed camera behind the last pup looks along the line.
  let shotLine = false;
  for (let i = 0; i < 2400 && pos()[2] > -1.9 + 0.08; i++) {
    const p = pos();
    move(-2.3 - p[0], -1);
    watch();
    const l = line();
    const lastId = l.order[3];
    const last = lastId ? pupsBy()[lastId] : null;
    if (!shotLine && last && p[2] < 0.2 && last.pos[0] < -2.1 && last.pos[2] < 2.0) {
      stop();
      // Low behind the last pup, a little to the east, looking down the line at Haru.
      D.setCamera({ pos: [last.pos[0] + 0.14, 0.17, last.pos[2] + 0.62], target: [(last.pos[0] + p[0]) / 2, 0.03, (last.pos[2] + p[2]) / 2] });
      await S.frames(2);
      note(`line shot: order ${l.order.join(' ')}, ${l.pups.map((q) => `${q.id} ${JSON.stringify(q.pos)} ${q.verb}`).join('; ')}`);
      await shot('pup_line_behind');
      shotLine = true;
      await followCam();
    }
    await S.frames(1);
  }
  stop();
  if (!shotLine) return fail(`no frame for the line shot (${why()})`);
  if (path < 15) return fail(`Haru led them only ${path.toFixed(2)} m (need 15)`);
  note(`route: Haru walked ${path.toFixed(2)} m`);

  // ---- 3. He stops: caught up and still 1.5 s, they sit.
  const eSit = mark();
  await until('all four sit', () => line().counts.waiting === 4, 12);
  const sitT = pupTransitions(eSit);
  note(`stopped: ${statesOf()}; transitions ${sitT.join(', ')}`);
  if (sitT.filter((s) => s.endsWith('follow>sit')).length !== 4) return fail(`expected four follow>sit transitions: ${sitT}`);
  // The line from behind, sitting, then the HUD chip in the game camera.
  const lS = line();
  const ahead = [pos(), ...lS.order.map((id) => pupsBy()[id].pos)];
  for (let i = 1; i < ahead.length; i++) {
    const d = flat(ahead[i], ahead[i - 1]);
    if (d < 0.2 || d > 0.95) return fail(`pup ${lS.order[i - 1]} sits ${d.toFixed(2)} m from the one ahead (want 0.2 to 0.95)`);
  }
  // From the side (east of the line, at rat height): the four sat up on their haunches behind Haru.
  const back = pupsBy()[lS.order[3]].pos;
  const zMid = (back[2] + pos()[2]) / 2;
  D.setCamera({ pos: [back[0] + 1.05, 0.2, zMid + 0.15], target: [back[0] - 0.05, 0.05, zMid] });
  await S.frames(3);
  await shot('pup_sit');
  await followCam();
  // The game camera turned to look east north east past Haru (the sat line on the left, the lit street behind): the HUD
  // chip and the pups together.
  await turnTo(1.2);
  await S.frames(4);
  const chipSit = hudPups();
  note(`HUD chip sitting: ${JSON.stringify(chipSit)}`);
  if (!chipSit || chipSit.with !== 0 || chipSit.waiting !== 4 || chipSit.lost !== 0) return fail(`HUD chip should read 0 with you, 4 waiting, 0 lost: ${JSON.stringify(chipSit)}`);
  await shot('pup_hud_chip');
  // Haru walks on 2 m: the pups stay where they sat.
  const sat = Object.fromEntries(line().pups.map((p) => [p.id, p.pos]));
  await goto(-0.3, -1.6, { tol: 0.06 });
  await standFor(0.3);
  for (const p of line().pups) {
    if (p.state !== 'sit') return fail(`${p.id} got up while Haru walked away: ${p.state}`);
    if (flat(p.pos, sat[p.id]) > 0.02) return fail(`${p.id} moved ${flat(p.pos, sat[p.id]).toFixed(3)} m while sitting`);
  }
  note(`walked 2 m on: pups still sitting (${statesOf()})`);

  // ---- 4. The squeak calls them: they come and catch up.
  const e4 = mark();
  await press('squeak');
  await until('they come', () => line().counts.with === 4, 3);
  const comeT = pupTransitions(e4);
  note(`squeak again: ${statesOf()}; transitions ${comeT.join(', ')}`);
  if (comeT.filter((s) => s.endsWith('sit>follow')).length !== 4) return fail(`expected four sit>follow transitions: ${comeT}`);
  await goto(0.5, -0.9, { tol: 0.06 });
  await until('the first pup catches up', () => {
    const f = pupsBy()[line().order[0]];
    return f && flat(f.pos, pos()) < 0.8;
  }, 10);

  // ---- 5. Gas on the last pup (the contact P3-007 clouds will send) and a grab on another.
  const eGas = mark();
  const gasId = line().order[3];
  D.region('pupLine', { op: 'gas', id: gasId });
  const nestAt = { pup1: [4.4, 7.15], pup2: [4.8, 7.15], pup3: [5.2, 7.15], pup4: [5.6, 7.15] }[gasId];
  const gw = (seen[gasId].crossX = []);
  await until(`${gasId} runs home`, () => {
    watch();
    return pupsBy()[gasId].state === 'nest';
  }, 40);
  const gp = pupsBy()[gasId];
  const gasT = pupTransitions(eGas).filter((s) => s.startsWith(gasId));
  note(`gas: ${gasId} ${gasT.join(', ')}, home at ${JSON.stringify(gp.pos)}, crossed the board at x ${JSON.stringify(gw)}`);
  if (gasT.join(',') !== `${gasId} follow>flee,${gasId} flee>nest`) return fail(`${gasId} should go follow>flee>nest: ${gasT}`);
  if (flat(gp.pos, [nestAt[0], 0, nestAt[1]]) > 0.05) return fail(`${gasId} ended ${flat(gp.pos, [nestAt[0], 0, nestAt[1]]).toFixed(2)} m from its nest`);
  if (gw.length !== 1 || Math.abs(gw[0] - B.slotX) > 0.07) return fail(`${gasId} ran home across the board at x ${JSON.stringify(gw)}, not through the notch`);
  note(`after the run home: ${why()}`);
  // Haru waited for it, so the three still with him sat down: a squeak brings them up again (the nest pup is out of earshot).
  if (line().counts.waiting !== 3) return fail(`the three left with Haru should sit while he waits: ${statesOf()}`);
  const eSq = mark();
  await press('squeak');
  await until('the three come', () => line().counts.with === 3, 3);
  if (since(eSq).find((e) => e.type === 'pups:called')?.data.ids.includes(gasId)) return fail(`${gasId} heard a squeak over 6 m from its nest`);
  const grabId = line().order[1];
  D.region('pupLine', { op: 'grab', id: grabId });
  await S.frames(8);
  const chipLost = hudPups();
  note(`grab: ${grabId} ${pupsBy()[grabId].state}; HUD ${JSON.stringify(chipLost)}`);
  if (pupsBy()[grabId].state !== 'lost') return fail(`${grabId} should be lost after the grab`);
  if (!chipLost || chipLost.lost !== 1 || chipLost.with !== 2 || chipLost.nest !== 1) return fail(`HUD chip should read 2 with you, 1 lost, 1 in a nest: ${JSON.stringify(chipLost)}`);
  await turnTo(-2.6);
  await S.frames(4);
  await shot('pup_hud_lost');

  // ---- The route proof per pup (squeeze, no climb, the board crossed only in the notch).
  for (const [id, w] of Object.entries(seen)) {
    if (id === gasId) continue;
    note(`${id}: verbs ${w.verbs.join('>')}, states ${w.states.join('>')}, crossed the board at x ${JSON.stringify(w.crossX)}, highest feet ${w.maxY.toFixed(3)}`);
    if (!w.verbs.includes('squeeze')) return fail(`${id} never crawled the notch: ${w.verbs.join('>')}`);
    if (w.verbs.some((v) => v === 'climb' || v === 'hang' || v === 'balance')) return fail(`${id} replayed a move a pup never makes: ${w.verbs.join('>')}`);
    if (w.crossX.some((x) => Math.abs(x - B.slotX) > 0.07)) return fail(`${id} crossed the board outside the notch at x ${JSON.stringify(w.crossX)}`);
    if (w.maxY > 0.08) return fail(`${id} rose ${w.maxY.toFixed(3)} m off the road`);
  }
  return { ok: true, log, path: +path.toFixed(2), chip: { sit: chipSit, lost: chipLost } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
}
