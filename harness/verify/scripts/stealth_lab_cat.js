// Stealth lab with the sleeping alley cat (P2-023). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat
// is driven ONLY through window.__nezumi.debug.input (move, sneak, sprint, look, squeak); the script reads state, events, region('catState')
// and the HUD facts. One staged step, marked below: region('catWake') wakes the cat while the rat sits in the squeeze slot
// (a rat in the slot makes no noise the cat can hear, and the check is that it is safe there, not how it got woken).
// Mission CATLAB (stealth_lab_cat: the cat on a 0.3 m crate at (1.8, 0.3, -1.15), a lane 0.6 m north of it at z -0.55).
//   A  sneak along the lane past the cat (0.6 m) and back: no cat:state event, the wake meter never moves
//   B  walk the lane past it: it stirs (head up, ears to the noise) and never wakes; it settles back to sleep
//   C  sprint the lane: it wakes; walk back toward it and stand in the open 0.7 m from it: crouch and wiggle, pounce, caught;
//      the caught flow (toast "The cat pounced" (P5-054), back at cp_lane, the cat asleep again, no results page)
//   D  sneak to the squeeze slot and crawl into it; the cat is woken (staged): no crouch, no pounce, no catch while the rat is
//      in the slot, and with nothing perceived it goes back to sleep after its 8 s attention span
//   E  (attempt 2) out of the slot, sneak to 0.5 m in front of the cat (0.25 m off the crate's edge, on the floor), squeak:
//      it wakes, crouches, leaps over the edge and catches the rat (one detected event); front shots of crouch and leap
//   F  the same 0.85 m north east of it (it turns to the squeak, sees the rat, crouches, leaps, catches)
//   G  sneak to the squeeze slot's mouth (0.9 m, in reach), squeak, and duck into the slot as it crouches: the crouch is
//      called off, no leap, no detected event, the HUD eye never red
// Timing (P2-122): lockstep, the script steers once per render frame and every wait is a game condition or sim time.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const cat = () => {
  const c = D.region('catState', { id: 'cat' });
  return Array.isArray(c) ? c[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const catEvents = (t = 0) => since(t).filter((e) => e.type === 'cat:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const ui = () => D.ui('state');
const M = () => D.mission('state');
const now = () => S.clock().t;
const r2 = (n) => Math.round(n * 100) / 100;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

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
// Turns the camera (look input only) to a world yaw; the first call measures which way a positive look turns it.
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(6);
    D.input('look', [0, 0]);
    await S.frames(4);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 300; i++) {
    const diff = wrap(target - camYaw());
    if (lookSign !== 0 && Math.abs(diff) < 0.06 && i === 0) break;
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(4);
};
const why = () => {
  const c = cat();
  return `rat ${JSON.stringify(pos().map(r2))} mode ${player().mode}, cat ${c ? `${c.state} wake ${c.wake} sight ${c.sight} at ${JSON.stringify(c.pos)}` : 'none'}, mission ${M().status}, paused ${ui().paused}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
/** Steers once per render frame toward (x, z); `o.watch()` runs every frame (sampling). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 50)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 50} s of sim (${why()})`);
    if (o.watch) await o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    // Hold the lane: a pull back onto its line while running along it.
    const pull = o.lane === undefined ? 0 : Math.max(-0.4, Math.min(0.4, (o.lane - p[2]) * 6));
    move(x - p[0], z - p[2] + pull * Math.hypot(x - p[0], z - p[2]));
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    D.input('sneak', false);
    D.input('sprint', false);
    await S.waitSim(o.settle ?? 0.2);
  }
};
const LANE = D.region('anchorPos', { name: 'cat_lane_w' })[2];
const W = 0.35;
const E = 2.75;

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().mission !== 'CATLAB') return fail(`mission is ${D.state().mission}, not CATLAB`);
  const c0 = cat();
  if (!c0) return fail('the region has no cat');
  if (c0.state !== 'asleep') return fail(`the cat starts ${c0.state}, not asleep`);
  const catPos = c0.pos;

  // ---- To the lane's west end (sneaking the last stretch so the cat sleeps on): objective reach_lane, checkpoint cp_lane.
  await goto(-2.45, LANE, { tol: 0.12, timeout: 30 });
  await goto(-0.6, LANE, { tol: 0.12, timeout: 30, lane: LANE });
  await goto(W, LANE, { sneak: true, tol: 0.08, timeout: 30, lane: LANE });
  await until('the checkpoint cp_lane', () => M().checkpoint === 'cp_lane', 10);
  await until('the cat asleep with a quiet meter', () => cat().state === 'asleep' && cat().wake < 0.05, 20);
  note(`at the lane: rat ${JSON.stringify(pos().map(r2))}, checkpoint ${M().checkpoint}, cat ${cat().state} wake ${cat().wake}`);

  // Which way a positive look turns the camera (measured once, before the passes).
  await turnTo(camYaw());
  // ---- A. Sneak past at 0.6 m, there and back.
  let eA = mark();
  let maxWake = 0;
  let closest = 9;
  const sample = () => {
    maxWake = Math.max(maxWake, cat().wake);
    closest = Math.min(closest, flat(pos(), catPos));
  };
  await goto(E, LANE, { sneak: true, tol: 0.08, timeout: 40, lane: LANE, watch: sample });
  await goto(W, LANE, { sneak: true, tol: 0.08, timeout: 40, lane: LANE, watch: sample });
  const evA = catEvents(eA);
  note(`A sneak: closest ${closest.toFixed(2)} m, max wake ${maxWake}, cat events ${JSON.stringify(evA)}`);
  if (closest > 0.68 || closest < 0.5) return fail(`A: the sneak passed ${closest.toFixed(2)} m from the cat, not about 0.6`);
  if (evA.length > 0 || maxWake > 0) return fail(`A: sneaking past at 0.6 m disturbed the cat (events ${evA}, max wake ${maxWake})`);

  // ---- B. Walk past at 0.6 m: stirs, never wakes, settles back.
  const eB = mark();
  maxWake = 0;
  closest = 9;
  let shotStir = false;
  // Ends 0.55 m past it (not at the east wall), so the camera has room to swing round to it for the shot.
  await goto(catPos[0] + 0.55, LANE, {
    tol: 0.08,
    timeout: 40,
    lane: LANE,
    watch: () => {
      sample();
      // Once it stirs, swing the camera round to it while walking on (look input only; the walk is camera relative).
      if (cat().state === 'stirred' || shotStir) {
        shotStir = true;
        const p = pos();
        const diff = wrap(Math.atan2(catPos[0] - p[0], catPos[2] - p[2]) - camYaw());
        D.input('look', [(lookSign || 1) * Math.max(-3, Math.min(3, diff * 4)), 0]);
      }
    },
  });
  D.input('look', [0, 0]);
  const evB = catEvents(eB);
  note(`B walk: closest ${closest.toFixed(2)} m, max wake ${maxWake}, cat events ${JSON.stringify(evB)}`);
  if (!evB.some((s) => s.startsWith('asleep>stirred'))) return fail(`B: walking past at 0.6 m did not stir the cat (max wake ${maxWake}, events ${evB})`);
  if (evB.some((s) => s.includes('>awake'))) return fail(`B: walking past at 0.6 m woke the cat (${evB})`);
  if (cat().state === 'stirred') {
    const c = cat();
    note(`stirred: attend ${JSON.stringify(c.attend)}, rat ${JSON.stringify(pos().map(r2))}`);
    // Look back at it (look input only) for the shot: its head is up and turned to where the steps were.
    const p = pos();
    await turnTo(Math.atan2(catPos[0] - p[0], catPos[2] - p[2]));
    if (cat().state === 'stirred') await S.shot('stealth_lab_cat_stirred');
  }
  await until('the cat back asleep after the walk', () => cat().state === 'asleep', 12);
  const evB2 = catEvents(eB);
  if (evB2.some((s) => s.includes('>awake'))) return fail(`B: the cat woke after the walk (${evB2})`);
  note(`B settled: ${JSON.stringify(evB2)}`);
  await until('the wake meter to drain', () => cat().wake < 0.05, 10);

  // ---- C. Sprint past: it wakes. Then walk toward it and stand in the open in its reach: crouch, pounce, caught.
  const eC = mark();
  await goto(W + 0.3, LANE, { sprint: true, tol: 0.15, timeout: 30, lane: LANE });
  const evC = catEvents(eC);
  note(`C sprint: cat events ${JSON.stringify(evC)}, cat ${cat().state}`);
  if (!evC.some((s) => s.endsWith('>awake:woke'))) return fail(`C: sprinting past did not wake the cat (${evC}, wake ${cat().wake})`);
  // Back toward it along the lane (walking, in its view), then stand still in the open in its reach. It may already go for the
  // rat on the way: every attack since the turn counts.
  const eW = mark();
  let windShot = false;
  // P2-065: cats see in the dark, so while the cat has the rat in sight the light gem says "Cat sees you" (not a plain Hidden).
  let gemAtCrouch = null;
  const watchWind = async () => {
    const c = cat();
    if (!windShot && c.state === 'crouch' && c.stateTime >= 0.2) {
      windShot = true;
      gemAtCrouch = { catSees: ui().hud.catSees, label: ui().hud.lightLabel, light: player().light };
      await S.shot('stealth_lab_cat_windup');
    }
  };
  const stand = [catPos[0] - 0.35, LANE];
  if (!since(eW).some((e) => e.type === 'retry')) await goto(stand[0], stand[1], { tol: 0.08, timeout: 20, lane: LANE, watch: watchWind, keep: true });
  stop();
  note(`standing in the open ${flat(pos(), catPos).toFixed(2)} m from the cat (light ${player().light.toFixed(2)}), cat ${cat().state} sight ${cat().sight}`);
  const w0 = now();
  let lastCat = null;
  while (now() - w0 < 12) {
    const c = cat();
    lastCat = c;
    if (!windShot && c.state === 'crouch' && c.stateTime >= 0.2) {
      windShot = true;
      gemAtCrouch = { catSees: ui().hud.catSees, label: ui().hud.lightLabel, light: player().light };
      await S.shot('stealth_lab_cat_windup');
    }
    if (since(eW).some((e) => e.type === 'retry')) break;
    await S.frames(1);
  }
  const attacks = since(eW)
    .filter((e) => e.type === 'ai:attack' && e.data.id === 'cat')
    .map((e) => `${e.data.phase}${e.data.hit !== undefined ? `:${e.data.hit}` : ''}`);
  const retry = since(eW).find((e) => e.type === 'retry');
  note(`C attack: ${JSON.stringify(attacks)}, cat events ${JSON.stringify(catEvents(eW))}, retry ${retry ? JSON.stringify(retry.data) : 'none'}, last cat ${lastCat?.state}`);
  if (!attacks.includes('windup') || !attacks.includes('pounce') || !attacks.includes('contact:true')) return fail(`C: no crouch, pounce and hit on the rat standing in the open (${attacks})`);
  note(`C gem in the crouch: ${JSON.stringify(gemAtCrouch)}`);
  if (!gemAtCrouch || gemAtCrouch.catSees !== true || gemAtCrouch.label !== 'Cat sees you') return fail(`C: the light gem did not show the cat state in the crouch (${JSON.stringify(gemAtCrouch)})`);
  const caughtEv = since(eW).find((e) => e.type === 'mission:event' && e.data.type === 'caught');
  if (!caughtEv || caughtEv.data.data?.how !== 'pounce') return fail('C: no caught mission event from the pounce');
  if (!retry || retry.data.reason !== 'caught') return fail(`C: the catch did not start the caught flow (${retry ? retry.data.reason : 'no retry'})`);
  // The wind up that led to the leap: the last windup before the pounce.
  const pounceAt = since(eW).find((e) => e.type === 'ai:attack' && e.data.id === 'cat' && e.data.phase === 'pounce');
  const windupAt = since(eW).filter((e) => e.type === 'ai:attack' && e.data.id === 'cat' && e.data.phase === 'windup' && e.t <= pounceAt.t).at(-1);
  const wind = pounceAt.t - windupAt.t;
  note(`wind up ${wind.toFixed(3)} s of sim`);
  if (wind < 0.45 || wind > 0.56) return fail(`C: the crouch and wiggle took ${wind.toFixed(3)} s, not 0.5`);
  // The caught flow: no results page, the toast names it, back at the checkpoint with control.
  let resultsSeen = false;
  await until(
    'the caught flow to end',
    () => {
      const u = ui();
      if (u.results !== null || u.screen === 'results') resultsSeen = true;
      return u.retry.phase === 'idle' && M().status === 'running' && since(eW).some((e) => e.type === 'restart');
    },
    20,
  );
  // P2B-107: the toast is wall clock (1.5 s) and can be gone before a read at a fixed sim time on a loaded page: wait for
  // the HUD's own `hud:toast` event after the catch (by wall time, so a shifted event log is fine).
  const toastEv = await until('the reason toast (hud:toast after the catch)', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= retry.w), 5);
  await S.waitSim(0.2);
  const cp = D.region('anchorPos', { name: 'cat_lane_w' });
  const m1 = M();
  note(`after the catch: rat ${flat(pos(), cp).toFixed(3)} m from cat_lane_w, checkpoint ${m1.checkpoint}, timesCaught ${m1.timesCaught}, toast ${JSON.stringify(toastEv.data.text)}, cat ${cat().state}`);
  if (resultsSeen) return fail('C: the results page opened on the catch');
  if (toastEv.data.text !== 'The cat pounced') return fail(`C: the toast reads ${JSON.stringify(toastEv.data.text)}, not The cat pounced`);
  if (flat(pos(), cp) > 0.12 || m1.checkpoint !== 'cp_lane' || m1.timesCaught !== 1) return fail('C: not back at cp_lane after the catch');
  if (cat().state !== 'asleep') return fail(`C: the cat is ${cat().state} after the checkpoint reload, not asleep`);
  await S.shot('stealth_lab_cat_caught');

  // ---- D. The squeeze slot: sneak to its mouth (the cat sleeps), crawl in, then the cat is woken (staged).
  await until('the cat asleep with a quiet meter', () => cat().state === 'asleep' && cat().wake < 0.05, 20);
  const eD = mark();
  const gap = D.region('anchorPos', { name: 'pocket_out' });
  await goto(E - 0.15, LANE, { sneak: true, tol: 0.1, timeout: 40, lane: LANE });
  await goto(gap[0] + 0.2, -1.6, { sneak: true, tol: 0.08, timeout: 30 });
  await goto(gap[0], -1.9, { sneak: true, tol: 0.05, timeout: 30 });
  // Into the slot: push south until the crawl starts and the rat is a few cm inside (z -2.05 is mid partition).
  const tq = now();
  while (now() - tq < 10 && !(player().mode === 'squeeze' && pos()[2] < -2.04)) {
    D.input('sneak', false);
    move(gap[0] - pos()[0], -1);
    await S.frames(1);
  }
  stop();
  await S.waitSim(0.3);
  note(`in the slot: rat ${JSON.stringify(pos().map(r2))} mode ${player().mode}, ${flat(pos(), catPos).toFixed(2)} m from the cat, cat ${cat().state} wake ${cat().wake}`);
  if (player().mode !== 'squeeze') return fail(`D: the rat is not in the squeeze slot (mode ${player().mode})`);
  if (catEvents(eD).some((s) => s.includes('>awake'))) return fail(`D: the sneak to the slot woke the cat (${catEvents(eD)})`);
  // STAGED (flow check only): wake the cat now, as if the rat had made a loud noise.
  const eD2 = mark();
  if (!D.region('catWake', { id: 'cat' })) return fail('D: could not wake the cat');
  const tw = now();
  let sawAwake = false;
  while (now() - tw < 14) {
    const c = cat();
    if (c.state === 'awake') sawAwake = true;
    if (since(eD2).some((e) => e.type === 'retry' || (e.type === 'mission:event' && e.data.type === 'caught'))) return fail('D: the rat was caught inside the squeeze slot');
    if (sawAwake && c.state === 'asleep') break;
    await S.frames(1);
  }
  const evD = catEvents(eD2);
  const attD = since(eD2).filter((e) => e.type === 'ai:attack' && e.data.id === 'cat').map((e) => e.data.phase);
  note(`D: cat events ${JSON.stringify(evD)}, attacks ${JSON.stringify(attD)}, rat mode ${player().mode}`);
  if (!sawAwake) return fail('D: the cat never woke');
  if (attD.length > 0) return fail(`D: the cat went for a rat in the squeeze slot (${attD})`);
  const bored = evD.find((s) => s.startsWith('awake>settle:bored'));
  if (!bored || cat().state !== 'asleep') return fail(`D: the cat did not go back to sleep after its attention span (${evD}, now ${cat().state})`);
  const tAwake = since(eD2).find((e) => e.type === 'cat:state' && e.data.to === 'awake')?.t;
  const tBored = since(eD2).find((e) => e.type === 'cat:state' && e.data.to === 'settle')?.t;
  if (typeof tAwake !== 'number' || typeof tBored !== 'number') return fail(`D: no awake or settle event to time the attention span (${evD})`);
  note(`attention: awake to settle ${(tBored - tAwake).toFixed(2)} s of sim`);
  if (Math.abs(tBored - tAwake - 8) > 0.1) return fail(`D: the attention span was ${(tBored - tAwake).toFixed(2)} s, not 8`);

  // ---- E and F (P2-023 attempt 2): an awake cat on its crate sees and pounces on a rat on the floor right in front of the
  // crate (E: 0.5 m west of the cat, 0.25 m off the crate's edge) and to the north east (F: 0.85 m). The rat sneaks to the
  // spot while the cat sleeps, faces it (look input) and squeaks: the cat wakes, crouches, leaps and catches it. Front play
  // camera shots of the crouch and the leap.
  const attacksSince = (t) => since(t).filter((e) => e.type === 'ai:attack' && e.data.id === 'cat').map((e) => `${e.data.phase}${e.data.hit !== undefined ? `:${e.data.hit}` : ''}`);
  const detectedSince = (t) => since(t).filter((e) => e.type === 'mission:event' && e.data.type === 'detected').length;
  const standAndSqueak = async (label, spot, shots) => {
    await until(`${label}: the cat asleep before the squeak`, () => cat().state === 'asleep', 20);
    const p = pos();
    await turnTo(Math.atan2(catPos[0] - p[0], catPos[2] - p[2]));
    const e0 = mark();
    note(`${label}: rat ${JSON.stringify(pos().map(r2))}, ${flat(pos(), catPos).toFixed(2)} m from the cat (target ${spot}), cat ${cat().state} wake ${cat().wake}`);
    await S.press('squeak');
    let crouchShot = false;
    let pounceShot = false;
    const t0 = now();
    while (now() - t0 < 8) {
      const c = cat();
      if (shots && !crouchShot && c.state === 'crouch' && c.stateTime >= 0.3) {
        crouchShot = true;
        await S.shot(`${shots}_crouch`);
      }
      if (shots && !pounceShot && c.state === 'pounce' && c.leap && c.stateTime >= c.leap.time * 0.5) {
        pounceShot = true;
        await S.shot(`${shots}_pounce`);
      }
      if (since(e0).some((e) => e.type === 'retry')) break;
      D.input('move', [0, 0]);
      await S.frames(1);
    }
    const att = attacksSince(e0);
    const retry = since(e0).find((e) => e.type === 'retry');
    note(`${label}: attacks ${JSON.stringify(att)}, cat events ${JSON.stringify(catEvents(e0))}, detected ${detectedSince(e0)}, retry ${retry ? retry.data.reason : 'none'}`);
    if (!att.includes('windup') || !att.includes('pounce') || !att.includes('contact:true')) return `${label}: no crouch, pounce and catch on a rat standing ${spot} (${att}; cat events ${catEvents(e0)})`;
    if (catEvents(e0).some((x) => x === 'crouch>awake:lost')) return `${label}: a crouch was called off (${catEvents(e0)})`;
    if (detectedSince(e0) !== 1) return `${label}: ${detectedSince(e0)} detected events for one committed pounce (want 1)`;
    if (!retry || retry.data.reason !== 'caught') return `${label}: the catch did not start the caught flow`;
    await until(`${label}: the caught flow to end`, () => ui().retry.phase === 'idle' && M().status === 'running' && since(e0).some((e) => e.type === 'restart'), 20);
    await S.waitSim(0.3);
    return null;
  };

  // E: out of the slot, sneak round the south side of the crate to 0.5 m west of the cat.
  const tOut = now();
  while (now() - tOut < 10 && !(player().mode === 'ground' && pos()[2] > -1.85)) {
    D.input('sneak', false);
    move(gap[0] - pos()[0], 1);
    await S.frames(1);
  }
  stop();
  await goto(gap[0], -1.72, { sneak: true, tol: 0.08, timeout: 20 });
  await goto(catPos[0] - 0.5, -1.72, { sneak: true, tol: 0.08, timeout: 30 });
  await goto(catPos[0] - 0.5, catPos[2], { sneak: true, tol: 0.05, timeout: 30 });
  const errE = await standAndSqueak('E', '0.5 m in front of the crate (west)', 'stealth_lab_cat_front');
  if (errE) return fail(errE);
  if (cat().state !== 'asleep') return fail(`E: the cat is ${cat().state} after the checkpoint reload, not asleep`);

  // F: from the checkpoint, sneak the lane to 0.85 m north east of the cat.
  const ne = [catPos[0] + 0.85 * Math.SQRT1_2, catPos[2] + 0.85 * Math.SQRT1_2];
  await goto(ne[0], ne[1], { sneak: true, tol: 0.05, timeout: 40, lane: LANE });
  const errF = await standAndSqueak('F', '0.85 m north east', 'stealth_lab_cat_ne');
  if (errF) return fail(errF);

  // G: a crouch called off at once costs nothing. Sneak to the squeeze slot's mouth (0.9 m from the cat, in its reach) and
  // squeak: it wakes, turns and crouches; the rat ducks into the slot at once. The crouch is called off (cats cannot
  // squeeze), no leap, no detected event, and the HUD eye never turns red (in the crouch the cat's eye is orange).
  await goto(E - 0.15, LANE, { sneak: true, tol: 0.1, timeout: 40, lane: LANE });
  await goto(gap[0] + 0.2, -1.6, { sneak: true, tol: 0.08, timeout: 30 });
  await goto(gap[0], -1.9, { sneak: true, tol: 0.04, timeout: 30 });
  await until('G: the cat asleep', () => cat().state === 'asleep', 20);
  const eG = mark();
  await S.press('squeak');
  let red = false;
  let crouchedAt = null;
  let crouchT = null;
  const tG = now();
  while (now() - tG < 8) {
    const c = cat();
    if (c.eye.state === 'alert') red = true;
    if (c.state === 'crouch' && crouchedAt === null) {
      crouchedAt = flat(pos(), catPos);
      crouchT = now();
    }
    // Into the slot the moment it crouches; until then keep still.
    if (crouchedAt !== null) {
      D.input('sneak', false);
      move(gap[0] - pos()[0], -1);
      if (player().mode === 'squeeze' && pos()[2] < -2.04) break;
    } else stop();
    if (since(eG).some((e) => e.type === 'retry')) return fail('G: the rat was caught');
    await S.frames(1);
  }
  stop();
  const inSlotAfter = crouchT === null ? null : now() - crouchT;
  const tEnd = now();
  while (now() - tEnd < 1.5) {
    if (cat().eye.state === 'alert') red = true;
    await S.frames(1);
  }
  const evG = catEvents(eG);
  const attG = attacksSince(eG);
  note(`G: crouched with the rat ${crouchedAt === null ? 'never' : crouchedAt.toFixed(2)} m away, in the slot ${inSlotAfter === null ? '-' : inSlotAfter.toFixed(2)} s later (mode ${player().mode}), attacks ${JSON.stringify(attG)}, cat events ${JSON.stringify(evG)}, detected ${detectedSince(eG)}, eye red ${red}`);
  if (crouchedAt === null) return fail('G: the woken cat never crouched at the rat by the slot');
  if (!evG.includes('crouch>awake:lost')) return fail(`G: the crouch was not called off when the rat ducked into the slot (${evG})`);
  if (attG.includes('pounce')) return fail(`G: the cat leapt after all (${attG})`);
  if (detectedSince(eG) > 0) return fail(`G: a crouch called off sent ${detectedSince(eG)} detected events`);
  if (red) return fail('G: the HUD eye turned red for a crouch that was called off');

  if (since(eA).some((e) => e.type === 'mission:results')) return fail('a results page was sent');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
