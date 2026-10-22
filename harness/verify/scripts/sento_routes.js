// P4-024: the sento's routes (regions.json sento notes, layout.ts ROUTES A and B), one per scenario (window.__sentoRoute =
// 'A' | 'B'), driven end to end with real input only. Page-side: the body of an async function; the scenario runs in
// lockstep. Rules (VERIFY.md autopilot): the setup takes the humans out (the attendant would hear the wet tile sprint; the
// stealth is the unit test's) and respawns at entrance_shoes; after that the script drives the game ONLY through
// window.__nezumi.debug.input and reads state, events and probes (moveMetrics for the wet flag under the feet, slide).
//   A "locker tops, the wall pipe and the towel rail" (quiet and hidden, slow, dry): entrance_shoes, the noren, the towel on
//     the lockers' west end (climb), the locker tops (lockers), the hot water pipe (balance) through the east wall, off its end
//     onto the boiler, down the firewood (drops), boiler_room, down the sump steps, drain_channel.
//   B "bucket stacks, stools and the drain slide" (fast, loud and exposed, wet): entrance_shoes, a sprint through the changing
//     room (changing_room) and the glass door, over the wet tiles to the stool (bucket_stack), hops onto the stool, the bucket
//     stack and the bath's rim (bath_edge), along the wet rim, a drop onto the floor, the drain channel slide, drain_channel.
// FAILS when the route does not reach drain_channel, a move of the route does not happen, the rat falls off where the route is
// off the floor, (A) a wet floor is touched or a noise after the noren is louder than 1.5 m, (B) no wet floor is touched or the
// slide's top speed is outside 2.5 to 3.2 m/s. Quotes the loudest noise, the slide numbers and the time (summary). Shots (rat
// height): sento_route_<a|b>_<n> and sento_route_<a|b>_end at drain_channel.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__sentoRoute || 'A').toUpperCase();
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const summary = { route: R };
const fail = (reason) => ({ ok: false, reason, log, summary });
const now = () => S.clock().t;
const P = Math.PI;
const anchor = (name) => D.region('anchorPos', { name });
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  return [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]];
};
const move = (dx, dz) => D.input('move', stick(dx, dz));
const stop = () => D.input('move', [0, 0]);
let lookSign = 0;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
/** Brings the camera pitch back to about `target` with the look stick (a drop leaves the view looking steeply down). */
const levelCamera = async (target = 0.2) => {
  for (let i = 0; i < 240; i++) {
    const p = D.region('cameraInfo')?.pitch;
    if (typeof p !== 'number' || Math.abs(p - target) < 0.05) break;
    D.input('look', [0, Math.max(-1, Math.min(1, (target - p) * 2))]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(6);
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${mode()}` });
/** Steers once per render frame toward (x, z); `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.stopIf && o.stopIf()) break;
    if (o.minY !== undefined && p[1] < o.minY) throw new Error(`fell at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()} (going to ${x}, ${z})`);
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 40} s of sim at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${mode()}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.3);
    move(dx, dz);
    await S.frames(1);
  }
  if (!o.keep) stop();
  D.input('sneak', false);
  D.input('sprint', false);
  if (!o.keep) await S.waitSim(o.settle ?? 0.24);
};
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[2] - b[2]) <= tol;
/** Player noises (steps, landings, climbing) after an event time: the loudest radius and its surface. */
const loudest = (t0) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events()) {
    if (e.t <= t0 || e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos.map((n) => +n.toFixed(2)) };
  }
  return best;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const onTop = (h, tol = 0.05) => () => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
/** A jump onto a top `h` m high toward (tx, tz) from where the rat stands. */
const hop = async (tx, tz, h, o = {}) => {
  const p0 = pos();
  let pressed = false;
  let released = false;
  let tRel = 0;
  const t0 = now();
  for (let i = 0; i < 900; i++) {
    const p = pos();
    if (onTop(h, 0.04)() && pressed && now() - t0 > 0.15) break;
    if (now() - t0 > (o.t ?? 4)) break;
    // Let the stick go over the target (a narrow top: the bath's rim), so the landing does not run on over it.
    if (o.brake && pressed && Math.hypot(tx - p[0], tz - p[2]) < o.brake) stop();
    else move(tx - p[0], tz - p[2]);
    const run = Math.hypot(p[0] - p0[0], p[2] - p0[2]);
    if (!pressed && run >= (o.at ?? 0)) {
      D.input('jump', true);
      pressed = true;
      tRel = now() + (o.hold ?? 0.28);
    } else if (pressed && !released && now() >= tRel) {
      D.input('jump', false);
      released = true;
    }
    await S.frames(1);
  }
  D.input('jump', false);
  stop();
  await S.waitSim(0.3);
  return onTop(h, 0.05)();
};
const modeLog = (t0) => D.events().filter((e) => e.t > t0 && e.type === 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);
/** Hops up `h` toward (tx, tz), retrying from (bx, bz) up to 3 times. */
const hopTo = async (what, bx, bz, tx, tz, h, o = {}) => {
  for (let tr = 0; tr < 3; tr++) {
    if (tr > 0 || o.walkFirst) await goto(bx, bz, { tol: 0.03, timeout: 6, sneak: true });
    if (await hop(tx, tz, h, { at: o.at ?? 0.02, hold: o.hold ?? 0.22, t: 3, ...(o.brake ? { brake: o.brake } : {}) })) {
      note(`${what} at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
      return null;
    }
    if (o.lost && o.lost()) return `${what}: fell (${mode()} at ${JSON.stringify(pos())})`;
  }
  return `not up on ${what} (${mode()} at ${JSON.stringify(pos())})`;
};
/** Straight along z = `z` (east, +1, or west, -1) until `done`, steering back onto the line; fails if the rat drops under `minY`. */
const along = async (dir, z, done, o = {}) => {
  const t0 = now();
  for (;;) {
    const p = pos();
    if (done(p)) break;
    if (now() - t0 > (o.timeout ?? 20)) return `along z ${z} timed out at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${mode()}`;
    if (o.minY !== undefined && p[1] < o.minY) return `fell at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`;
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint);
    move(dir, (z - p[2]) * (o.gain ?? 3));
    if (o.each) await o.each(p);
    await S.frames(1);
  }
  D.input('sneak', false);
  D.input('sprint', false);
  return null;
};
/** Steers into a climbable (the towel's face) until the climb, then holds up until it stands on a top over `minTop`. */
const climbUp = async (what, px, pz, minTop, o = {}) => {
  for (let i = 0; i < 600 && mode() !== 'climb'; i++) {
    const p = pos();
    move(px - p[0], pz - p[2]);
    await S.frames(1);
  }
  await until(`${what}: climb start`, () => mode() === 'climb', 2);
  note(`${what}: climb start at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
  let shot = false;
  const tC = now();
  for (;;) {
    const p = pos();
    if (mode() === 'ground' && player().grounded && p[1] > minTop) break;
    if (now() - tC > (o.timeout ?? 14)) throw new Error(`${what}: up and over the top timed out at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${mode()}`);
    D.input('move', [0, 1]);
    if (!shot && o.shot && p[1] > o.shotAt && mode() === 'climb') {
      shot = true;
      stop();
      await S.waitSim(0.2);
      await S.shot(o.shot);
      D.input('move', [0, 1]);
    }
    await S.frames(1);
  }
  stop();
  await S.waitSim(0.3);
};

try {
  D.timeScale(1);
  if (D.state().region !== 'sento') return fail('region is not sento');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  for (const id of ['attendant', 'bather_bench', 'bather_bath', 'mori']) D.region('aiRemove', { id });
  if (!D.respawn('entrance_shoes')) return fail('no start anchor');
  await S.waitSim(0.6);
  D.region('moveMetrics', { start: true });
  const tStart = mark();
  const t0 = now();
  const pre = R.toLowerCase();
  await turnTo(P / 2);
  await levelCamera(0.12);
  await S.shot(`sento_route_${pre}_1`);
  if (R === 'A') {
    // ================= A: the noren, the towel, the locker tops, the pipe, the boiler, the firewood, the sump.
    await goto(2.6, 2.2, { tol: 0.06, timeout: 10, sneak: true, keep: true });
    const tQuiet = mark();
    await goto(3.15, 2.2, { tol: 0.06, timeout: 6, sneak: true, keep: true });
    const tw = anchor('a_towel');
    await goto(tw[0], tw[2], { tol: 0.03, timeout: 14, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.15);
    await S.shot('sento_route_a_2');
    const tC = mark();
    await climbUp('the towel', 4.0, 0.25, 1.75, { timeout: 16, shot: 'sento_route_a_3', shotAt: 0.9 });
    if (!modeLog(tC).some((x) => x.startsWith('climb:'))) return fail(`A: no climb up the towel (modes ${modeLog(tC).join(' ')})`);
    if (!onTop(1.8, 0.03)()) return fail(`A: not on the locker tops (${JSON.stringify(pos())} ${mode()})`);
    note(`A: on the locker tops at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
    await goto(4.4, 0.25, { tol: 0.04, timeout: 6, sneak: true, minY: 1.7 });
    await turnTo(P / 2);
    await levelCamera(0.15);
    // Along the tops (over locker 12), onto the pipe, along it through the wall, off its end onto the boiler.
    let lineSeen = false;
    let topShot = false;
    let pipeShot = false;
    let why = await along(1, 0.25, (p) => lineSeen && mode() === 'ground' && player().grounded && p[0] > 12.6 && p[1] < 1.78, {
      sneak: true,
      minY: 1.6,
      timeout: 90,
      each: async (p) => {
        if (mode() === 'balance') lineSeen = true;
        if (!topShot && p[0] > 6.2) {
          topShot = true;
          stop();
          await S.waitSim(0.25);
          await S.shot('sento_route_a_4');
        }
        if (!pipeShot && lineSeen && p[0] > 9.8) {
          pipeShot = true;
          stop();
          await S.waitSim(0.25);
          await levelCamera(0.15);
          await S.shot('sento_route_a_5');
        }
      },
    });
    if (why) return fail(`A: the locker tops and the pipe: ${why}`);
    stop();
    await S.waitSim(0.3);
    if (!lineSeen) return fail(`A: never on the pipe (balance) (modes ${modeLog(tC).join(' ')})`);
    note(`A: on the boiler at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
    // Across the boiler's top, north down the firewood stack to the floor.
    await goto(12.95, 1.0, { tol: 0.05, timeout: 8, sneak: true });
    await goto(12.95, 3.5, { tol: 0.06, timeout: 20, sneak: true });
    if (Math.abs(pos()[1]) > 0.03) return fail(`A: not down the firewood (${JSON.stringify(pos())} ${mode()})`);
    const br = anchor('boiler_room');
    await goto(br[0], br[2], { tol: 0.06, timeout: 8, sneak: true });
    // North to the sump's steps and down them.
    const st = anchor('a_steps_top');
    await goto(st[0], st[2], { tol: 0.05, timeout: 20, sneak: true });
    await goto(12.75, 9.6, { tol: 0.06, timeout: 14, sneak: true });
    if (pos()[1] > -1.05) return fail(`A: not down the sump steps (${JSON.stringify(pos())} ${mode()})`);
    const top = loudest(tQuiet);
    if (top.radius > 1.5) return fail(`A: too loud for the quiet route: ${JSON.stringify(top)}`);
    const raw = modeLog(tStart);
    for (const k of ['climb', 'balance']) if (!raw.some((x) => x.startsWith(`${k}:`))) return fail(`A: no ${k} (modes ${raw.join(' ')})`);
    Object.assign(summary, { loudest: top });
  } else {
    // ================= B: the sprint through the changing room, the wet tiles, the stool, the stack, the rim, the slide.
    await goto(2.6, 2.2, { tol: 0.15, timeout: 10, sprint: true, keep: true });
    const cr = anchor('changing_room');
    await goto(cr[0], cr[2], { tol: 0.15, timeout: 10, sprint: true, keep: true });
    await goto(7.0, 5.5, { tol: 0.15, timeout: 8, sprint: true, keep: true });
    await goto(8.1, 7.7, { tol: 0.15, timeout: 8, sprint: true, keep: true });
    const bs = anchor('bucket_stack');
    await goto(bs[0], bs[2] + 0.2, { tol: 0.04, timeout: 10, slow: true });
    await turnTo(0);
    await levelCamera(0.12);
    await S.shot('sento_route_b_2');
    let why = await hopTo('the stool', 8.4, 8.95, 8.4, 9.3, 0.2, { walkFirst: true });
    if (why) return fail(`B: ${why}`);
    why = await hopTo('the bucket stack', 8.4, 9.33, 8.4, 9.56, 0.42, { lost: () => pos()[1] < 0.15 });
    if (why) return fail(`B: ${why}`);
    why = await hopTo("the bath's rim", 8.4, 9.56, 8.4, 9.84, 0.5, { lost: () => pos()[1] < 0.3, hold: 0.12, brake: 0.12 });
    if (why) return fail(`B: ${why}`);
    await turnTo(P / 2);
    await levelCamera(0.15);
    await S.shot('sento_route_b_3');
    // Along the wet rim (a sneak: a gallop stop on a wet rim slips into the bath), round its corner to the north.
    await goto(9.05, 9.85, { tol: 0.04, timeout: 10, sneak: true, minY: 0.45 });
    await goto(9.05, 10.6, { tol: 0.04, timeout: 10, sneak: true, minY: 0.45 });
    await turnTo(P / 2);
    // East off the rim onto the wet floor, on east into the drain channel: the slide down into the sump.
    const tS = mark();
    let vmax = 0;
    let tOn = null;
    let t25 = null;
    let slideShot = false;
    const tL = now();
    for (;;) {
      const p = pos();
      const sl = D.region('slide') || {};
      if (mode() === 'slide') {
        if (tOn === null) tOn = now();
        vmax = Math.max(vmax, sl.v || 0);
        if (t25 === null && (sl.v || 0) >= 2.5) t25 = now();
        if (!slideShot && (sl.s || 0) > 0.55) {
          slideShot = true;
          await S.shot('sento_route_b_4');
        }
        if (!summary.underShot && (sl.s || 0) > 1.45) {
          summary.underShot = true;
          await S.shot('sento_route_b_5');
        }
      }
      if (tOn !== null && mode() === 'ground' && player().grounded && p[1] < -1.05) break;
      if (now() - tL > 12) return fail(`B: no slide into the sump (${JSON.stringify(p.map((n) => +n.toFixed(3)))} ${mode()} modes ${modeLog(tS).join(' ')})`);
      move(1, (10.6 - p[2]) * 3);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.4);
    Object.assign(summary, { slide: { vmax: +vmax.toFixed(3), to25: t25 !== null && tOn !== null ? +(t25 - tOn).toFixed(3) : null } });
    note(`B: slide top speed ${vmax.toFixed(2)} m/s, 2.5 m/s after ${summary.slide.to25} s`);
    if (vmax < 2.5 || vmax > 3.2 + 1e-6) return fail(`B: slide top speed ${vmax}`);
    const raw = modeLog(tStart);
    if (!raw.some((x) => x.startsWith('slide:'))) return fail(`B: no slide (modes ${raw.join(' ')})`);
    Object.assign(summary, { loudest: loudest(tStart) });
  }
  // Both: to drain_channel.
  const dc = anchor('drain_channel');
  await goto(dc[0], dc[2], { tol: 0.05, timeout: 8, sneak: true });
  await turnTo(P / 2);
  await levelCamera(0.2);
  await S.shot(`sento_route_${pre}_end`);
  if (!near(pos(), dc, 0.1) || Math.abs(pos()[1] - dc[1]) > 0.04) return fail(`${R}: not at drain_channel: ${JSON.stringify(pos())}`);
  const rec = D.region('moveMetrics', { stop: true }) || {};
  const samples = rec.samples || [];
  const wet = samples.filter((s) => s.wet).length;
  Object.assign(summary, { wetSamples: wet, samples: samples.length });
  if (R === 'A' && wet > 0) return fail(`A: the dry route touched a wet floor (${wet} samples)`);
  if (R === 'B' && wet === 0) return fail(`B: never on a wet floor (${samples.length} samples)`);
  Object.assign(summary, { seconds: +(now() - t0).toFixed(1), modes: [...new Set(modeLog(tStart).map((m) => m.split(':')[0]))] });
  note(`${R}: at drain_channel after ${summary.seconds} s, loudest ${JSON.stringify(summary.loudest)}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
