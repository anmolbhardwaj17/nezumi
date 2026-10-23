// P4-018: the rooftops' routes (regions.json rooftops notes, layout.ts ROUTES A and B), one per scenario
// (window.__rtRoute = 'A' | 'B'), driven end to end with real input only. Page-side: the body of an async function; the
// scenario runs in lockstep. Rules (VERIFY.md autopilot): the setup takes the two flying crows out (a dive would knock a
// scripted rat off its line; route A's cover is checked by the unit test's crow cover ray) and respawns at ladder_top; after
// that the script drives the game ONLY through window.__nezumi.debug.input and reads state, events and probes.
//   A "laundry lines and parapet pipes" (quiet, under cover, slow): ladder_top, along roof A round the hut to the laundry
//     roof, four single jumps up the crate stair, the laundry line (balance, cloth) east between the sheets, on along the
//     lagged parapet pipe (balance, cloth) over the parapet and under the shed's eave, onto the pump box, down onto the
//     machine room roof (karasu_nest), the cable bridge (balance, metal; sneak through the gusts), roof C, the antenna.
//   B "gutter slide and spoon launcher" (fast, loud, exposed): ladder_top, a sprint across roof A, up the cinder blocks onto
//     the AC unit, the fallen gutter (slide) onto roof B, the spoon launcher onto the tank stand, up the riser pipe (pole)
//     onto the tank (water_tank), onto the machine room roof (karasu_nest), the cable bridge, roof C, the antenna.
//   C (P4-019) "parapets, outdoor units and the canyon pipes" (quiet, slow, the lane in view): antenna, over the crossing
//     board onto roof D, up the breeze block, the outdoor unit and onto the north coping, east along it, down onto the first
//     unit hung over the canyon, the lagged lines (balance, cloth) east, up onto the clear corner of the copings, south along
//     the east coping, onto the window unit, back for a run up, a sprint and a double jump across the slot onto mori_window.
//   D (P4-019) "billboard frame and catwalk" (fast, loud, exposed): antenna, over the board, a sprint down roof D's west side,
//     up the catwalk's west leg (pole) and the mantle onto the grating, a sprint along the catwalk, up the sign's feed cable
//     (balance, metal) onto the neon sign's top: neon_sign.
// FAILS when the route does not reach its end anchor, a move of the route does not happen, or the rat falls off where the
// route is off the floor. Logs the loudest step off the floor and the time (summary). Shots (rat height): rt_route_<a..d>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__rtRoute || 'A').toUpperCase();
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const fail = (reason) => ({ ok: false, reason, log });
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

/** Both routes: karasu_nest, the cable bridge (sneak: gusts lean a sneaking rat but never throw it), roof C, the antenna. */
const tail = async (prefix, ev0) => {
  const kn = anchor('karasu_nest');
  await goto(kn[0], kn[2], { tol: 0.06, timeout: 12, sneak: true });
  if (!onTop(0.9)()) return `${prefix}: not on the machine room roof at karasu_nest (${JSON.stringify(pos())})`;
  await turnTo(0.55);
  await levelCamera(0.18);
  await S.shot(`rt_route_${prefix.toLowerCase()}_4`);
  note(`${prefix}: karasu_nest at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
  // To the cable's end at the roof's east edge, face along it, sneak across.
  await goto(15.2, 10.0, { tol: 0.04, timeout: 10, sneak: true });
  await turnTo(P / 2);
  const tC = now();
  let onCable = false;
  let shot = false;
  for (;;) {
    const p = pos();
    if (mode() === 'balance') onCable = true;
    if (p[0] > 18.62 && player().grounded && mode() === 'ground') break;
    if (now() - tC > 30) return `${prefix}: the cable bridge timed out at ${JSON.stringify(p)} mode ${mode()}`;
    if (p[1] < 0.5) return `${prefix}: fell off the cable bridge at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`;
    D.input('sneak', true);
    move(1, (10.0 - p[2]) * 3);
    if (!shot && p[0] > 16.4 && mode() === 'balance') {
      shot = true;
      stop();
      await S.waitSim(0.3);
      await S.shot(`rt_route_${prefix.toLowerCase()}_5`);
    }
    await S.frames(1);
  }
  D.input('sneak', false);
  if (!onCable) return `${prefix}: never balanced on the cable bridge`;
  // Off roof C's coping east over the junction cabinet and its crate (P4-027: drops of 0.28, 0.31, 0.31 m) onto the roof,
  // to the antenna.
  await goto(19.7, 10.0, { tol: 0.08, timeout: 8 });
  await until(`${prefix}: down on roof C`, onTop(0), 4);
  const an = anchor('antenna');
  await goto(an[0], an[2], { tol: 0.06, timeout: 10 });
  await turnTo(0.75);
  await levelCamera(0.25);
  await S.shot(`rt_route_${prefix.toLowerCase()}_6`);
  if (!near(pos(), an, 0.12) || !onTop(0)()) return `${prefix}: not at antenna: ${JSON.stringify(pos())}`;
  const raw = modeLog(ev0);
  if (!raw.some((x) => x.startsWith('balance:'))) return `${prefix}: no balance (modes ${raw.join(' ')})`;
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

/** The east block (P4-019): routes C and D from the antenna over the crossing board. */
const east = async (route, ev0) => {
  const pre = route.toLowerCase();
  D.timeScale(2);
  // To the break in roof C's east parapet, face east, over the board (steering on its line: a step off is a 7.6 m fall).
  await goto(22.6, 12.8, { tol: 0.06, timeout: 20 });
  await goto(23.0, 12.8, { tol: 0.03, timeout: 6, sneak: true });
  D.timeScale(1);
  await turnTo(P / 2);
  await levelCamera(0.16);
  let boardShot = false;
  let why = await along(1, 12.8, (p) => p[0] > 26.95, {
    minY: -0.3,
    timeout: 20,
    each: async (p) => {
      if (!boardShot && p[0] > 24.6) {
        boardShot = true;
        stop();
        await S.waitSim(0.25);
        await S.shot(`rt_route_${pre}_1`);
      }
    },
  });
  if (why) return `${route}: the crossing board: ${why}`;
  stop();
  await S.waitSim(0.2);
  if (pos()[1] < -0.1) return `${route}: not on roof D after the board (${JSON.stringify(pos())})`;
  note(`${route}: over the board at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
  const off0 = D.events().length;
  if (route === 'C') {
    // Up the breeze block, the outdoor unit and onto the north coping (each a short hop north).
    await goto(27.7, 12.75, { tol: 0.03, timeout: 8, sneak: true });
    await turnTo(0);
    const steps = [
      [13.2, 0.32, 'the breeze block'],
      [13.62, 0.64, "the outdoor unit's lid"],
      [13.9, 0.95, 'the north coping'],
    ];
    for (const [tz, h, what] of steps) {
      let ok = false;
      for (let tr = 0; tr < 3 && !ok; tr++) {
        ok = await hop(27.7, tz, h, { at: 0.03, hold: 0.26, t: 3 });
        if (!ok && pos()[1] < h - 0.5 && pos()[1] < 0.2 && what === 'the north coping') return `C: fell trying ${what} (${JSON.stringify(pos())})`;
      }
      if (!ok) return `C: not up on ${what} (${mode()} at ${JSON.stringify(pos())})`;
      note(`C: on ${what} at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
    }
    await turnTo(P / 2);
    await levelCamera(0.25);
    // East along the coping (the canyon in view below), stop by the first unit.
    why = await along(1, 13.9, (p) => p[0] > 29.62, { sneak: true, minY: 0.9, timeout: 20 });
    if (why) return `C: the coping: ${why}`;
    stop();
    await S.waitSim(0.25);
    await S.shot('rt_route_c_2');
    // Down north onto the first unit's sun board.
    await goto(29.9, 14.17, { tol: 0.04, timeout: 4, sneak: true });
    await S.waitSim(0.3);
    if (Math.abs(pos()[1] - 0.82) > 0.04) return `C: not on the first outdoor unit (${JSON.stringify(pos())} ${mode()})`;
    await turnTo(P / 2);
    // The lagged lines over the canyon: east along them, then up the second line's bend onto the corner of the coping.
    const lines = new Set();
    let lineShot = false;
    why = await along(1, 14.18, (p) => p[0] > 36.2, {
      minY: 0.7,
      timeout: 40,
      each: async (p) => {
        if (mode() === 'balance') lines.add(p[0] < 32.45 ? 'canyon_pipe_1' : 'canyon_pipe_2');
        if (!lineShot && p[0] > 34.2 && mode() === 'balance') {
          lineShot = true;
          stop();
          await S.waitSim(0.3);
          await levelCamera(0.3);
          await S.shot('rt_route_c_3');
        }
      },
    });
    if (why) return `C: the canyon lines: ${why}`;
    // The bend: the stick straight on (the line turns under the rat) until it steps off onto the coping.
    const tB = now();
    for (;;) {
      const p = pos();
      if (mode() === 'ground' && player().grounded && p[1] > 0.9) break;
      if (p[1] < 0.6) return `C: fell off the line's bend (${JSON.stringify(p)} ${mode()})`;
      if (now() - tB > 6) return `C: the line's bend timed out at ${JSON.stringify(p)} ${mode()}`;
      move(1, 0);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.2);
    if (!lines.has('canyon_pipe_1') || !lines.has('canyon_pipe_2')) return `C: not on both lines (${[...lines].join(', ')})`;
    if (Math.abs(pos()[1] - 0.95) > 0.04) return `C: not on the corner of the coping (${JSON.stringify(pos())} ${mode()})`;
    // South along the east coping (clear of spikes here), onto the window unit.
    await goto(36.9, 13.88, { tol: 0.03, timeout: 4, sneak: true });
    let ok = false;
    await goto(36.9, 13.53, { tol: 0.03, timeout: 4, sneak: true });
    ok = false;
    for (let tr = 0; tr < 3 && !ok; tr++) {
      ok = await hop(36.55, 13.2, 1.18, { at: 0.0, hold: 0.26, t: 3 });
      if (!ok && pos()[1] < 0.6) return `C: fell trying the window unit (${JSON.stringify(pos())} ${mode()})`;
      if (!ok) await goto(36.9, 13.53, { tol: 0.03, timeout: 4, sneak: true });
    }
    if (!ok) return `C: not up on the window unit (${mode()} at ${JSON.stringify(pos())})`;
    // Back to its west side, face the window: the reveal view, then a sprint and a double jump across the slot.
    await goto(36.15, 13.025, { tol: 0.03, timeout: 4, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.14);
    await S.shot('rt_route_c_4');
    const evJ = D.events().length;
    let j1 = -1;
    let n = 0;
    const tJ = now();
    for (;;) {
      n++;
      const p = pos();
      D.input('sprint', true);
      move(1, (13.025 - p[2]) * 3);
      if (j1 < 0 && p[0] >= 36.72) {
        D.input('jump', true);
        j1 = n;
      }
      if (j1 > 0 && n === j1 + 8) D.input('jump', false);
      if (j1 > 0 && n === j1 + 20) D.input('jump', true);
      if (j1 > 0 && n === j1 + 26) D.input('jump', false);
      if (j1 > 0 && n > j1 + 10 && player().grounded && mode() === 'ground') break;
      if (now() - tJ > 6) break;
      await S.frames(1);
    }
    D.input('jump', false);
    D.input('sprint', false);
    stop();
    await S.waitSim(0.4);
    const sill = anchor('mori_window');
    const raw = modeLog(evJ);
    if (!raw.some((x) => x.startsWith('air:double_jump'))) return `C: no double jump (modes ${raw.join(' ')})`;
    if (Math.abs(pos()[1] - sill[1]) > 0.04 || pos()[0] < 37.95) return `C: not on Mori's sill (${JSON.stringify(pos())} ${mode()})`;
    await turnTo(P / 2);
    await levelCamera(0.3);
    await S.shot('rt_route_c_5');
    const back = D.events().length;
    Object.assign(summary, { lines: [...lines], loudest: loudest(off0, back) });
    note(`C: on mori_window at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
  } else {
    // D: a sprint down roof D's open west side to the catwalk's west leg, round the crate to its west side.
    D.timeScale(2);
    await goto(27.38, 2.4, { tol: 0.06, timeout: 20, sprint: true });
    D.timeScale(1);
    await goto(27.38, 1.62, { tol: 0.03, timeout: 6, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.2);
    await S.shot('rt_route_d_2');
    for (let i = 0; i < 600 && mode() !== 'climb'; i++) {
      const p = pos();
      move(27.5 - p[0], 1.61 - p[2]);
      await S.frames(1);
    }
    await until('D: climb start (the catwalk leg)', () => mode() === 'climb', 2);
    let climbShot = false;
    await until(
      'D: up the leg onto the grating',
      () => {
        const p = pos();
        move(27.5 - p[0] + 0.3, 1.61 - p[2]);
        if (!climbShot && p[1] > 1.3) climbShot = true;
        return mode() === 'ground' && player().grounded && Math.abs(p[1] - 2.6) < 0.05;
      },
      12,
    );
    stop();
    await S.waitSim(0.3);
    const bc = anchor('billboard_catwalk');
    await goto(bc[0], bc[2], { tol: 0.05, timeout: 6, sneak: true });
    await turnTo(P / 2);
    await levelCamera(0.15);
    await S.shot('rt_route_d_3');
    note(`D: on the catwalk at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    // Sprint along the grating to the feed cable's gland.
    why = await along(1, 1.75, (p) => p[0] > 30.25, { sprint: true, minY: 2.5, timeout: 10 });
    if (why) return `D: the catwalk: ${why}`;
    stop();
    await S.waitSim(0.3);
    await goto(30.5, 1.72, { tol: 0.03, timeout: 4, sneak: true });
    // Up the feed cable (balance) to the sign's top: steer along its line (it rises 27 degrees to the north east).
    const a = [31.05, 1.76];
    const b = [34.78, 2.57];
    let onCable = false;
    let cableShot = false;
    const tC = now();
    for (;;) {
      const p = pos();
      if (mode() === 'balance') onCable = true;
      if (p[1] > 4.6 && mode() === 'ground' && player().grounded) break;
      if (now() - tC > 30) return `D: the feed cable timed out at ${JSON.stringify(p)} mode ${mode()}`;
      if (onCable && p[1] < 2.45) return `D: fell off the feed cable at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`;
      // The point on the line ahead of the rat, a little past it.
      const tx = Math.max(p[0] + 0.25, a[0]);
      const u = Math.min(1, Math.max(0, (tx - a[0]) / (b[0] - a[0])));
      const tz = p[0] < a[0] ? 1.72 + ((p[0] - 30.65) / 0.4) * 0.04 : a[1] + (b[1] - a[1]) * u;
      move(tx - p[0], (tz - p[2]) * 2.5 + (p[0] < a[0] ? 0 : 0.06));
      if (!cableShot && p[1] > 3.4 && mode() === 'balance') {
        cableShot = true;
        stop();
        await S.waitSim(0.3);
        await S.shot('rt_route_d_4');
      }
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    if (!onCable) return 'D: never balanced on the feed cable';
    // Along the sign's top to the stay's clamp.
    const ns = anchor('neon_sign');
    await goto(ns[0], ns[2], { tol: 0.04, timeout: 6, sneak: true });
    await turnTo(0);
    await levelCamera(0.3);
    await S.shot('rt_route_d_5');
    if (Math.abs(pos()[1] - ns[1]) > 0.04 || !near(pos(), ns, 0.1)) return `D: not at neon_sign (${JSON.stringify(pos())} ${mode()})`;
    const raw = modeLog(off0);
    if (!raw.some((x) => x.startsWith('climb:'))) return `D: no climb (modes ${raw.join(' ')})`;
    if (!raw.some((x) => x.startsWith('balance:'))) return `D: no balance (modes ${raw.join(' ')})`;
    Object.assign(summary, { loudest: loudest(off0, D.events().length) });
    note(`D: on neon_sign at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
  }
  void ev0;
  return null;
};

const summary = { route: R };
try {
  D.timeScale(1);
  if (D.state().region !== 'rooftops') return fail('region is not rooftops');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  for (const id of ['crow_a', 'crow_b']) D.region('crows', { op: 'remove', id });
  const ev0 = D.events().length;
  if (!D.respawn(R === 'C' || R === 'D' ? 'antenna' : 'ladder_top')) return fail('no start anchor');
  await S.waitSim(0.6);
  const t0 = now();
  if (R === 'C' || R === 'D') {
    const why = await east(R, ev0);
    if (why) return { ...fail(why), summary };
  } else if (R === 'A') {
    // ================= A: ladder_top -> round the hut -> the crate stair -> the laundry line -> the parapet pipe -> the pump box.
    D.timeScale(2);
    await goto(3.6, 2.2, { tol: 0.12, timeout: 20 });
    await goto(3.6, 8.5, { tol: 0.12, timeout: 20 });
    const bx = 1.9;
    await goto(bx, 9.32, { tol: 0.04, timeout: 12 });
    D.timeScale(1);
    await turnTo(0);
    await levelCamera(0.15);
    await S.shot('rt_route_a_1');
    const off0 = D.events().length;
    // Up the stair: each column 0.4 m deep and 0.31 m higher; back to the near edge, a short run and a full jump.
    const cols = [0, 1, 2, 3].map((k) => ({ z0: 9.6 + k * 0.4, top: (k + 1) * 0.31 + 0.005 }));
    let floorTouch = null;
    const watchFloor = () => {
      if (!floorTouch && pos()[1] < 0.05 && player().grounded) floorTouch = pos().map((n) => +n.toFixed(2));
    };
    for (const [k, c] of cols.entries()) {
      let ok = false;
      for (let tr = 0; tr < 3 && !ok; tr++) {
        const startZ = k === 0 ? 9.32 : cols[k - 1].z0 + 0.08;
        if (Math.abs(pos()[2] - startZ) > 0.04) await goto(bx, startZ, { tol: 0.03, timeout: 6, sneak: true, watch: k > 0 ? watchFloor : undefined });
        ok = await hop(bx, c.z0 + 0.22, c.top, { at: k === 0 ? 0.12 : 0.06, hold: 0.3, t: 3 });
        if (k > 0) watchFloor();
        if (!ok && pos()[1] < c.top - 0.5) return fail(`A: fell trying crate ${k + 1} (${mode()} at ${JSON.stringify(pos())})`);
      }
      if (!ok) return fail(`A: not up on crate ${k + 1} (${mode()} at ${JSON.stringify(pos())})`);
      note(`A: on crate ${k + 1} at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
    }
    await goto(bx, 11.0, { tol: 0.03, timeout: 6, sneak: true, watch: watchFloor });
    await turnTo(P / 2);
    // East along the line, onto the pipe, along it; off its end onto the pump box.
    const tL = now();
    const lines = new Set();
    let lineShot = false;
    let pipeShot = false;
    for (;;) {
      const p = pos();
      watchFloor();
      if (mode() === 'balance') lines.add(p[0] < 8.3 ? 'laundry_line' : 'parapet_pipe');
      if (p[0] > 13.0 && mode() === 'ground' && player().grounded) break;
      if (now() - tL > 50) return fail(`A: the line and pipe timed out at ${JSON.stringify(p)} mode ${mode()}`);
      if (p[1] < 1.1) return fail(`A: fell off the line at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`);
      move(1, (11.0 - p[2]) * 3);
      if (!lineShot && p[0] > 4.6 && mode() === 'balance') {
        lineShot = true;
        stop();
        await S.waitSim(0.3);
        await levelCamera(0.08);
        await S.shot('rt_route_a_2');
      }
      if (!pipeShot && p[0] > 10.2 && mode() === 'balance') {
        pipeShot = true;
        stop();
        await S.waitSim(0.3);
        await levelCamera(0.15);
        await S.shot('rt_route_a_3');
      }
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    if (!onTop(1.25)()) return fail(`A: not on the pump box at the pipe's end (${JSON.stringify(pos())} ${mode()})`);
    // Down off the pump box's south side onto the machine room roof.
    await goto(13.18, 10.3, { tol: 0.06, timeout: 6 });
    await until('A: down on the machine room roof', onTop(0.9), 4);
    const back = D.events().length;
    if (floorTouch) return fail(`A: touched roof A's floor on the high part at ${JSON.stringify(floorTouch)}`);
    if (!lines.has('laundry_line') || !lines.has('parapet_pipe')) return fail(`A: not on both lines (${[...lines].join(', ')})`);
    Object.assign(summary, { lines: [...lines], loudest: loudest(off0, back) });
    const why = await tail('A', ev0);
    if (why) return { ...fail(why), summary };
  } else {
    // ================= B: ladder_top -> sprint -> blocks -> AC -> the gutter slide -> the spoon -> the stand -> the riser -> the tank.
    D.timeScale(2);
    await goto(7.6, 4.0, { tol: 0.1, timeout: 20, sprint: true });
    await goto(7.75, 4.0, { tol: 0.03, timeout: 8, sneak: true });
    D.timeScale(1);
    await turnTo(P / 2);
    await levelCamera(0.18);
    await S.shot('rt_route_b_1');
    const off0 = D.events().length;
    const slid = () => mode() === 'slide';
    let ok = false;
    for (let tr = 0; tr < 3 && !ok; tr++) {
      if (Math.abs(pos()[0] - 7.75) > 0.05 || pos()[1] > 0.05) {
        if (pos()[1] > 0.05) break;
        await goto(7.75, 4.0, { tol: 0.03, timeout: 6, sneak: true });
      }
      ok = await hop(8.15, 4.0, 0.38, { at: 0.06, hold: 0.3, t: 3 });
    }
    if (!ok) return fail(`B: not up on the cinder blocks (${mode()} at ${JSON.stringify(pos())})`);
    await goto(8.02, 4.0, { tol: 0.03, timeout: 4, sneak: true });
    ok = false;
    for (let tr = 0; tr < 3 && !ok && !slid(); tr++) {
      ok = await hop(8.6, 4.0, 0.64, { at: 0.03, hold: 0.3, t: 3, stopIf: slid });
      if (!ok && !slid() && pos()[1] < 0.3) return fail(`B: fell trying the AC unit (${mode()} at ${JSON.stringify(pos())})`);
      if (!ok && !slid()) await goto(8.02, 4.0, { tol: 0.03, timeout: 4, sneak: true });
    }
    if (!ok && !slid()) return fail(`B: not up on the AC unit (${mode()} at ${JSON.stringify(pos())})`);
    // Walk east off the lid onto the gutter: the slide.
    const tS = now();
    for (; !slid(); ) {
      if (now() - tS > 4) return fail(`B: no slide off the AC unit (${mode()} at ${JSON.stringify(pos())})`);
      move(1, (4.0 - pos()[2]) * 3);
      await S.frames(1);
    }
    stop();
    note(`B: slide at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    let slideShot = false;
    let ride = null;
    for (; mode() === 'slide'; ) {
      if (!slideShot && pos()[0] > 10.4) {
        slideShot = true;
        ride = D.region('slide');
        await S.shot('rt_route_b_2');
      }
      if (now() - tS > 8) return fail('B: the slide never ended');
      await S.frames(1);
    }
    await until('B: down on roof B', onTop(-1.4), 4);
    note(`B: off the slide at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    // Round to the spoon's run up, face the stand, a walking full jump into the bowl.
    await goto(13.8, 4.55, { tol: 0.03, timeout: 10, sneak: true });
    await turnTo(0);
    await levelCamera(0.15);
    await S.shot('rt_route_b_3');
    let fired = false;
    for (let tr = 0; tr < 3 && !fired; tr++) {
      if (tr > 0) {
        if (pos()[1] > -1.0) break;
        await goto(13.8, 4.55, { tol: 0.03, timeout: 10, sneak: true });
        await turnTo(0);
      }
      const evL = D.events().length;
      let pressed = false;
      let tRel = 0;
      const tJ = now();
      for (;;) {
        const p = pos();
        const pz = 5.395;
        D.input('move', stick(13.8 - p[0], 1));
        if (!pressed && p[2] >= pz - 0.62) {
          D.input('jump', true);
          pressed = true;
          tRel = now() + 0.3;
        } else if (pressed && now() >= tRel) D.input('jump', false);
        fired = D.events().slice(evL).some((e) => e.type === 'launcher:fire');
        if (pressed && now() - tJ > 0.5 && mode() === 'ground' && player().grounded) break;
        if (now() - tJ > 6) break;
        await S.frames(1);
      }
      D.input('jump', false);
      stop();
      await S.waitSim(0.3);
    }
    if (!fired) return fail(`B: the spoon never fired (${mode()} at ${JSON.stringify(pos())})`);
    if (!onTop(-0.5)()) return fail(`B: the launch did not land on the tank stand (${JSON.stringify(pos())})`);
    note(`B: on the stand at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    // The riser: steer at it every frame until the climb, hold on up to the mantle onto the tank lid.
    await goto(14.6, 6.25, { tol: 0.05, timeout: 6, sneak: true });
    await turnTo(0);
    for (let i = 0; i < 600 && mode() !== 'climb'; i++) {
      const p = pos();
      move(14.6 - p[0], 6.468 - p[2]);
      await S.frames(1);
    }
    await until('B: climb start (the riser)', () => mode() === 'climb', 2);
    await until('B: up the riser 0.6 m', () => pos()[1] > 0.1, 10);
    await until('B: on the tank lid', onTop(0.9), 10);
    stop();
    await S.waitSim(0.4);
    const wt = anchor('water_tank');
    await goto(wt[0], wt[2], { tol: 0.06, timeout: 6, sneak: true });
    await turnTo(-0.4);
    await levelCamera(0.25);
    await S.shot('rt_route_b_tank');
    if (!onTop(0.9)()) return fail(`B: not on the tank at water_tank (${JSON.stringify(pos())})`);
    // North off the lid (west of the hatch) onto the machine room roof.
    await goto(13.55, 7.6, { tol: 0.06, timeout: 6, sneak: true });
    await goto(13.55, 8.7, { tol: 0.06, timeout: 6, sneak: true });
    const back = D.events().length;
    const raw = modeLog(off0);
    for (const k of ['slide', 'climb']) if (!raw.some((x) => x.startsWith(`${k}:`))) return fail(`B: no ${k} (modes ${raw.join(' ')})`);
    if (!raw.some((x) => x.endsWith(':launch'))) return fail(`B: no launch (modes ${raw.join(' ')})`);
    Object.assign(summary, { ride: ride && JSON.stringify(ride).slice(0, 300), loudest: loudest(off0, back) });
    const why = await tail('B', ev0);
    if (why) return { ...fail(why), summary };
  }
  summary.sec = +(now() - t0).toFixed(2);
  summary.modes = modeLog(ev0);
  note(`${R}: done in ${summary.sec} s, loudest off the floor ${JSON.stringify(summary.loudest)}`);
  return { ok: true, log, summary };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e)), summary };
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.input('jump', false);
  D.timeScale(1);
}
