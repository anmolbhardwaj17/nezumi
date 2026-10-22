// P4-022: the Inari shrine's routes (regions.json inari_shrine notes, layout.ts ROUTES A and B), one per scenario
// (window.__ishRoute = 'A' | 'B'), driven end to end with real input only. Page-side: the body of an async function; the
// scenario runs in lockstep. Rules (VERIFY.md autopilot): the setup takes the priest out (he would hear the gravel sprint
// and come over; the stealth is the unit test's and the noise probe's) and respawns at steps_bottom; after that the script
// drives the game ONLY through window.__nezumi.debug.input and reads state, events and probes.
//   A "stepping slabs, torii bases and crossbeams" (quiet and hidden, slow): steps_bottom, five jumps up the stone steps,
//     the sando to torii_tunnel_start, sneak along the stepping slabs, a jump onto the torii bases' sill along the south
//     wall, along it, a jump onto the wooden lantern's foot in the break, a climb up its side onto its cap, a jump onto the
//     second section's crossbeam tops, along them, a drop onto the ema rack's rail (balance), along it, a drop onto the
//     offering table's cloth, a drop onto the rain chain's basin, up the chain (pole), the mantle onto the eaves, roof_eaves.
//   B "festival lanterns and the shimenawa" (fast, loud and exposed): steps_bottom, five jumps up the steps, a sprint over the
//     gravel to the festival lantern pole, up it (pole) and the mantle onto its cap, the lantern string (balance), the east
//     pole's cap, the shimenawa (balance) up onto the eave, roof_eaves.
// FAILS when the route does not reach roof_eaves, a move of the route does not happen, the rat falls off where the route is
// off the floor, or (A) a step after the stairs is louder than 1.5 m (a walk on gravel is 2.52 m). Quotes the loudest step
// and the time (summary). Shots (rat
// height): ish_route_<a|b>_<n> and ish_route_<a|b>_end at roof_eaves.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__ishRoute || 'A').toUpperCase();
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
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
    if (o.watch) o.watch();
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
/** Player noises (steps, landings, climbing) between two event indices: the loudest radius and its surface. */
const loudest = (i0, i1) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events().slice(i0, i1)) {
    if (e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos.map((n) => +n.toFixed(2)) };
  }
  return best;
};
/** Player steps and landings on a surface between two event indices. */
const onSurface = (i0, i1, surface) => D.events().slice(i0, i1).filter((e) => e.type === 'noise:emit' && (!e.data.source || e.data.source === 'player') && (e.data.kind === 'step' || e.data.kind === 'land') && e.data.surface === surface);
const onTop = (h, tol = 0.05) => () => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
/** A jump onto a top `h` m high toward (tx, tz) from where the rat stands (the gadoshita stair helper). */
const hop = async (tx, tz, h, o = {}) => {
  const p0 = pos();
  let pressed = false;
  let released = false;
  let tRel = 0;
  const t0 = now();
  for (let i = 0; i < 900; i++) {
    const p = pos();
    if (o.stopIf && o.stopIf()) break;
    if (onTop(h, 0.04)() && pressed && now() - t0 > 0.15) break;
    if (now() - t0 > (o.t ?? 4)) break;
    move(tx - p[0], tz - p[2]);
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
  if (!o.keep) {
    stop();
    await S.waitSim(0.3);
  }
  return onTop(h, 0.05)();
};
const modeLog = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);
/** Hops up `h` toward (tx, tz), retrying from (bx, bz) up to 3 times. */
const hopTo = async (what, bx, bz, tx, tz, h, o = {}) => {
  for (let tr = 0; tr < 3; tr++) {
    if (tr > 0 || o.walkFirst) await goto(bx, bz, { tol: 0.03, timeout: 6, sneak: true });
    if (await hop(tx, tz, h, { at: o.at ?? 0.02, hold: o.hold ?? 0.22, t: 3 })) {
      note(`${what} at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
      return null;
    }
    if (o.lost && o.lost()) return `${what}: fell (${mode()} at ${JSON.stringify(pos())})`;
  }
  return `not up on ${what} (${mode()} at ${JSON.stringify(pos())})`;
};

/** Both routes: across the street and five jumps up the stone steps onto the sando. */
const STEP_TOPS = [-1.0, -0.8, -0.6, -0.4, -0.2];
const stairs = async (pre) => {
  await goto(2.2, 5.0, { tol: 0.04, timeout: 10 });
  await turnTo(P / 2);
  await levelCamera(0.12);
  await S.shot(`ish_route_${pre}_1`);
  for (const [k, h] of STEP_TOPS.entries()) {
    const tx = 2.4 + 0.3 * k + 0.15;
    const why = await hopTo(`stone step ${k + 1}`, tx - 0.3 + (k === 0 ? -0.05 : 0), 5.0, tx, 5.0, h);
    if (why) return why;
  }
  const why = await hopTo('the sando', 3.6, 5.0, 4.1, 5.0, 0.015);
  if (why) return why;
  return null;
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

/** Steers at a pole's point every frame until the climb, then holds up until a mantle lands the rat on a top over `minTop`. */
const climbPole = async (what, px, pz, minTop, o = {}) => {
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
    // Up the pole (the stick's forward, latched at the grab), toward the exit once the mantle starts.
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
  return shot;
};

const summary = { route: R };
try {
  D.timeScale(1);
  if (D.state().region !== 'inari_shrine') return fail('region is not inari_shrine');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('aiRemove', { id: 'priest' });
  const ev0 = D.events().length;
  if (!D.respawn('steps_bottom')) return fail('no start anchor');
  await S.waitSim(0.6);
  const t0 = now();
  const pre = R.toLowerCase();
  let why = await stairs(pre);
  if (why) return fail(`${R}: the stairs: ${why}`);
  const off0 = D.events().length;
  if (R === 'A') {
    // ================= A: the sando, the slabs, the sill, the lantern, the crossbeams, the rail, the table, the chain.
    D.timeScale(2);
    const ts = anchor('torii_tunnel_start');
    await goto(ts[0], ts[2], { tol: 0.05, timeout: 20 });
    D.timeScale(1);
    await turnTo(P / 2);
    await levelCamera(0.14);
    await S.shot('ish_route_a_2');
    // Sneak along the stepping slabs to the fourth slab.
    why = await along(1, 5.0, (p) => p[0] > 9.06, { sneak: true, timeout: 20 });
    if (why) return fail(`A: the slabs: ${why}`);
    stop();
    await S.waitSim(0.2);
    // A jump onto the torii bases' sill along the south wall.
    await goto(9.08, 4.8, { tol: 0.03, timeout: 4, sneak: true });
    why = await hopTo("the torii bases' sill", 9.08, 4.8, 9.08, 4.48, 0.06, { at: 0, hold: 0.26 });
    if (why) return fail(`A: ${why}`);
    await turnTo(P / 2);
    await levelCamera(0.1);
    why = await along(1, 4.52, (p) => p[0] > 10.88, {
      sneak: true,
      minY: 0.04,
      timeout: 25,
      each: async (p) => {
        if (!summary.sillShot && p[0] > 9.9) {
          summary.sillShot = true;
          stop();
          await S.waitSim(0.25);
          await S.shot('ish_route_a_3');
        }
      },
    });
    if (why) return fail(`A: the sill: ${why}`);
    stop();
    await S.waitSim(0.2);
    // A jump onto the wooden lantern's stone foot, then the climb up its west face onto its cap.
    why = await hopTo("the lantern's foot", 10.9, 4.52, 11.2, 4.52, 0.18, { at: 0, hold: 0.16, lost: () => pos()[1] < 0.03 });
    if (why) return fail(`A: ${why}`);
    await goto(11.48, 4.25, { tol: 0.02, timeout: 4, sneak: true });
    await turnTo(P / 2);
    const evC = D.events().length;
    await climbPole('the lantern', 11.75, 4.25, 1.8, { timeout: 12 });
    if (!modeLog(evC).some((x) => x.startsWith('climb:'))) return fail(`A: no climb up the lantern (modes ${modeLog(evC).join(' ')})`);
    if (!onTop(1.88, 0.03)()) return fail(`A: not on the lantern's cap (${JSON.stringify(pos())} ${mode()})`);
    note(`A: on the lantern's cap at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
    // East to the cap's edge, a jump onto the crossbeam tops.
    await goto(11.85, 4.25, { tol: 0.02, timeout: 4, sneak: true });
    await turnTo(P / 2);
    why = await hopTo('the crossbeam tops', 11.85, 4.25, 12.05, 4.3, 2.05, { at: 0, hold: 0.3, lost: () => pos()[1] < 1.0 });
    if (why) return fail(`A: ${why}`);
    // Along the tops to the far end, on the rail's line.
    await goto(12.4, 5.0, { tol: 0.06, timeout: 6, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.18);
    await S.shot('ish_route_a_4');
    await goto(15.2, 5.85, { tol: 0.05, timeout: 20 });
    if (pos()[1] < 2.0) return fail(`A: fell off the crossbeam tops (${JSON.stringify(pos())})`);
    // East off the tops: the drop onto the ema rail, along it to its end over the table.
    const tR = now();
    let railShot = false;
    let onRail = false;
    for (;;) {
      const p = pos();
      if (mode() === 'balance') onRail = true;
      if (onRail && p[0] > 19.47) break;
      if (now() - tR > 30) return fail(`A: the ema rail timed out at ${JSON.stringify(p)} ${mode()}`);
      if (p[1] < 1.6 && mode() !== 'air') return fail(`A: missed the ema rail (${JSON.stringify(p.map((n) => +n.toFixed(2)))} ${mode()})`);
      D.input('sneak', onRail);
      move(1, (5.85 - p[2]) * 3);
      if (!railShot && onRail && p[0] > 17.0) {
        railShot = true;
        stop();
        await S.waitSim(0.3);
        await turnTo(P / 2);
        await levelCamera(0.15);
        await S.shot('ish_route_a_5');
      }
      await S.frames(1);
    }
    // Off the rail's end onto the table's cloth.
    const tT = now();
    for (;;) {
      if (onTop(0.9, 0.03)()) break;
      if (now() - tT > 4) return fail(`A: no landing on the offering table (${JSON.stringify(pos())} ${mode()})`);
      D.input('sneak', false);
      move(1, 0);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    note(`A: on the offering table at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
    // Across the cloth to its east edge by the basin, east off it onto the basin.
    await goto(20.14, 6.45, { tol: 0.04, timeout: 6, sneak: true });
    const tB = now();
    for (;;) {
      if (onTop(0.35, 0.03)()) break;
      if (now() - tB > 4) return fail(`A: no landing on the basin (${JSON.stringify(pos())} ${mode()})`);
      move(1, (6.5 - pos()[2]) * 2);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    // The rain chain: steer at it until the grab, up, the mantle over the eave's edge.
    await turnTo(P / 2);
    const evP = D.events().length;
    await climbPole('the rain chain', 20.765, 6.55, 2.95, { timeout: 16 });
    if (!modeLog(evP).some((x) => x.startsWith('climb:'))) return fail(`A: no climb up the rain chain (modes ${modeLog(evP).join(' ')})`);
    const back = D.events().length;
    // Quiet: every gravel step is a sneak step (a paw between two slabs, under 0.7 m), and nothing off the stairs is as loud
    // as a walk on gravel (2.52 m): the loudest is a landing on the basin's stone (about 1.3 m).
    const gravel = onSurface(off0, back, 'gravel');
    const loudGravel = gravel.filter((e) => e.data.radius > 0.7);
    if (loudGravel.length > 0) return fail(`A: ${loudGravel.length} loud steps on gravel after the stairs (first ${loudGravel[0].data.radius.toFixed(2)} m at ${JSON.stringify(loudGravel[0].data.pos.map((n) => +n.toFixed(2)))})`);
    const top = loudest(off0, back);
    if (top.radius > 1.5) return fail(`A: too loud for the quiet route: ${JSON.stringify(top)}`);
    const raw = modeLog(off0);
    for (const k of ['climb', 'balance', 'hang']) if (!raw.some((x) => x.startsWith(`${k}:`))) return fail(`A: no ${k} (modes ${raw.join(' ')})`);
    Object.assign(summary, { loudest: top, gravelSneakSteps: gravel.length });
  } else {
    // ================= B: the gravel sprint, the lantern pole, the string, the east cap, the shimenawa.
    await goto(5.6, 5.9, { tol: 0.1, timeout: 10, sprint: true, keep: true });
    await goto(8.9, 7.5, { tol: 0.08, timeout: 12, sprint: true });
    await goto(9.0, 7.52, { tol: 0.03, timeout: 4, sneak: true });
    await turnTo(0);
    await levelCamera(0.1);
    const evP = D.events().length;
    await climbPole('the lantern pole', 9.0, 7.7, 2.35, { timeout: 14, shot: 'ish_route_b_2', shotAt: 1.1 });
    if (!modeLog(evP).some((x) => x.startsWith('climb:'))) return fail(`B: no climb up the lantern pole (modes ${modeLog(evP).join(' ')})`);
    if (!onTop(2.42, 0.03)()) return fail(`B: not on the pole's cap (${JSON.stringify(pos())} ${mode()})`);
    await turnTo(P / 2);
    // East along the string, over the east cap, up the shimenawa onto the eave.
    const lines = new Set();
    let stringShot = false;
    let ropeShot = false;
    const tL = now();
    for (;;) {
      const p = pos();
      if (mode() === 'balance') lines.add(p[0] < 15.4 ? 'lantern_string' : 'shimenawa');
      if (p[0] > 20.95 && mode() === 'ground' && player().grounded && p[1] > 2.95) break;
      if (now() - tL > 60) return fail(`B: the lines timed out at ${JSON.stringify(p)} ${mode()}`);
      if (p[1] < 2.0) return fail(`B: fell off the lines at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} ${mode()}`);
      // Along z 7.7 to the east cap, then toward the rope's end on the eave.
      const tz = p[0] < 15.5 ? 7.7 : 7.7 + ((7.75 - 7.7) * (p[0] - 15.5)) / 5.55;
      move(1, (tz - p[2]) * 3);
      if (!stringShot && p[0] > 11.8 && mode() === 'balance') {
        stringShot = true;
        stop();
        await S.waitSim(0.3);
        await levelCamera(0.12);
        await S.shot('ish_route_b_3');
      }
      if (!ropeShot && p[0] > 18.0 && mode() === 'balance') {
        ropeShot = true;
        stop();
        await S.waitSim(0.3);
        await levelCamera(0.15);
        await S.shot('ish_route_b_4');
      }
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    if (!lines.has('lantern_string') || !lines.has('shimenawa')) return fail(`B: not on both lines (${[...lines].join(', ')})`);
    const back = D.events().length;
    const raw = modeLog(off0);
    for (const k of ['climb', 'balance']) if (!raw.some((x) => x.startsWith(`${k}:`))) return fail(`B: no ${k} (modes ${raw.join(' ')})`);
    Object.assign(summary, { lines: [...lines], loudest: loudest(off0, back), gravelSteps: onSurface(off0, back, 'gravel').length });
  }
  // Both: along the eave to roof_eaves.
  const re = anchor('roof_eaves');
  await goto(re[0], re[2], { tol: 0.05, timeout: 8, sneak: true });
  await turnTo(0.2);
  await levelCamera(0.25);
  await S.shot(`ish_route_${pre}_end`);
  if (!near(pos(), re, 0.1) || Math.abs(pos()[1] - re[1]) > 0.04) return fail(`${R}: not at roof_eaves: ${JSON.stringify(pos())}`);
  Object.assign(summary, { seconds: +(now() - t0).toFixed(1), modes: [...new Set(modeLog(ev0).map((m) => m.split(':')[0]))] });
  note(`${R}: at roof_eaves after ${summary.seconds} s, loudest ${JSON.stringify(summary.loudest)}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
