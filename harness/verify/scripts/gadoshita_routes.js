// P3-026: the gadoshita lane's routes off the floor (regions.json gadoshita notes, layout.ts ROUTES A and B), one per
// scenario (window.__gdRoute = 'A' | 'B'), driven end to end with real input only. Page-side: the body of an async function;
// the scenario runs in lockstep. Rules (VERIFY.md autopilot): the setup is one respawn at west_arch; after that the script
// drives the game ONLY through window.__nezumi.debug.input and reads state, events and region('swing').
//   A "crates, lantern wire and noren rod" (quiet, hidden, slow): west_arch, the lane to the beer crates, five single jumps
//     up the crate stair, the lantern wire (balance, cloth) through the grill smoke to the noren rod, the rod (balance, wood)
//     over the counter's front, off its end onto the izakaya counter end: izakaya_counter.
//   B "pillar, girder and lantern cord" (fast, loud): west_arch, the lane to track_pillar, up its conduit (pole) onto the
//     pillar's seat (mantle), a sprint along the steel girder (balance, metal) to deck A, a jump into the lantern cord, pump,
//     let go at the forward peak over the 2 m gap, down onto the counter: izakaya_counter.
// FAILS when the route does not reach izakaya_counter, a move of the route does not happen, or the rat touches the floor
// where the route is off it. Logs the loudest step or landing off the floor, the swing (route B) and the time (summary).
// Shots (rat height): gd_route_<a|b>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__gdRoute || 'A').toUpperCase();
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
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
const modesSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}${e.data.reason === 'wall_kick' || e.data.reason === 'double_jump' ? `(${e.data.reason})` : ''}`);
const kicksSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode' && e.data.reason === 'wall_kick').map((e) => +e.t.toFixed(2));
/** Player noises (steps, landings, climbing, kicks) between two event indices: the loudest radius and its surface. */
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
const onFloor = () => player().grounded && pos()[1] < 0.05;
/** Floor touches (feet under 5 cm) while the route is meant to be off the floor. */
let floorTouch = null;
const watchFloor = () => {
  if (!floorTouch && pos()[1] < 0.05 && player().grounded) floorTouch = pos().map((n) => +n.toFixed(2));
};
/** The jump button: `set(v)`; `kick(p)` presses on a kickable wall touch (released one step first when still down). */
const jumpButton = () => {
  let down = false;
  const set = (v) => {
    down = v;
    D.input('jump', v);
  };
  const kick = (p) => {
    if (p.mode === 'air' && p.wallTouch !== null && p.wallTouch !== undefined) {
      if (down) {
        set(false);
        return false;
      }
      set(true);
      return true;
    }
    return false;
  };
  return { set, kick, down: () => down };
};
/**
 * A jump onto a top `h` m high ahead along (dx, dz) from where the rat stands: run toward (tx, tz), press jump at `at` m from
 * the start (or at once), hold `hold` s; with `double` press again `double` s after the first release. Keeps steering until
 * on the top (or `t` s pass). Returns true when on it.
 */
const hop = async (tx, tz, h, o = {}) => {
  const p0 = pos();
  const jb = jumpButton();
  let pressed = false;
  let released = false;
  let tRel = 0;
  let second = false;
  const t0 = now();
  for (let i = 0; i < 900; i++) {
    const p = pos();
    if (onTop(h, 0.04)() && pressed && now() - t0 > 0.15) break;
    if (now() - t0 > (o.t ?? 4)) break;
    move(tx - p[0], tz - p[2]);
    const run = Math.hypot(p[0] - p0[0], p[2] - p0[2]);
    if (!pressed && run >= (o.at ?? 0)) {
      jb.set(true);
      pressed = true;
      tRel = now() + (o.hold ?? 0.28);
    } else if (pressed && !released && now() >= tRel) {
      jb.set(false);
      released = true;
      tRel = now();
    } else if (o.double && released && !second && now() - tRel >= o.double && mode() === 'air') {
      jb.set(true);
      second = true;
      tRel = now() + 0.2;
    } else if (second && now() >= tRel) jb.set(false);
    await S.frames(1);
  }
  jb.set(false);
  stop();
  await S.waitSim(0.3);
  return onTop(h, 0.05)();
};

const swingNow = () => (D.region('swing') || {}).swing || null;
const summary = { route: R };
try {
  D.timeScale(1);
  if (D.state().region !== 'gadoshita') return fail('region is not gadoshita');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  const ev0 = D.events().length;
  if (!D.respawn('west_arch')) return fail('no west_arch anchor');
  await S.waitSim(0.6);
  const t0 = now();
  if (R === 'A') {
    // ================= A: west_arch -> the beer crates -> the crate stair -> the lantern wire -> the noren rod -> the counter.
    D.timeScale(2);
    const bc = anchor('beer_crates');
    await goto(6.0, 2.75, { tol: 0.12, timeout: 30 });
    await goto(bc[0], bc[2], { tol: 0.04, timeout: 10 });
    D.timeScale(1);
    await turnTo(0);
    await levelCamera(0.15);
    await S.shot('gd_route_a_1');
    const off0 = D.events().length;
    // Up the stair: each column 0.4 m deep and 0.31 m higher; back to the near edge of the top, a short run and a full jump.
    const cols = [0, 1, 2, 3, 4].map((k) => ({ z0: 3.0 + k * 0.4, top: (k + 1) * 0.31 + 0.005 }));
    for (const [k, c] of cols.entries()) {
      let ok = false;
      for (let tr = 0; tr < 3 && !ok; tr++) {
        const startZ = k === 0 ? 2.72 : cols[k - 1].z0 + 0.08;
        if (Math.abs(pos()[2] - startZ) > 0.04) await goto(bc[0], startZ, { tol: 0.03, timeout: 6, sneak: true, watch: k > 0 ? watchFloor : undefined });
        ok = await hop(bc[0], c.z0 + 0.22, c.top, { at: k === 0 ? 0.12 : 0.06, hold: 0.3, t: 3 });
        if (k > 0) watchFloor();
        if (!ok && pos()[1] < c.top - 0.5) return fail(`A: fell trying crate ${k + 1} (${mode()} at ${JSON.stringify(pos())})`);
      }
      if (!ok) return fail(`A: not up on crate ${k + 1} (${mode()} at ${JSON.stringify(pos())})`);
      note(`A: on crate ${k + 1} at ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
      if (k === 2) {
        await levelCamera(0.1);
        await S.shot('gd_route_a_2');
      }
    }
    await goto(bc[0], 4.85, { tol: 0.03, timeout: 6, sneak: true, watch: watchFloor });
    await turnTo(Math.PI / 2);
    // East along the wire, onto the rod, along it; off its end onto the counter.
    const tL = now();
    const lines = new Set();
    let wireShot = false;
    let rodShot = false;
    for (;;) {
      const p = pos();
      watchFloor();
      if (mode() === 'balance') lines.add(p[0] < 11.6 ? 'wire' : 'rod');
      if (p[0] > 15.42 || (p[0] > 15.0 && mode() === 'air')) break;
      if (now() - tL > 40) return fail(`A: the wire and rod timed out at ${JSON.stringify(p)} mode ${mode()}`);
      if (p[1] < 1.4) return fail(`A: fell off the line at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`);
      move(1, (4.85 - p[2]) * 3);
      if (!wireShot && p[0] > 10.2 && mode() === 'balance') {
        wireShot = true;
        stop();
        await S.waitSim(0.3);
        await levelCamera(0.2);
        await S.shot('gd_route_a_3');
      }
      if (!rodShot && p[0] > 13.3 && mode() === 'balance') {
        rodShot = true;
        stop();
        await S.waitSim(0.3);
        await S.shot('gd_route_a_4');
      }
      await S.frames(1);
    }
    move(1, 0);
    await until('A: down on the counter', onTop(0.95), 4);
    stop();
    const backA = D.events().length;
    const ic = anchor('izakaya_counter');
    await goto(ic[0], ic[2], { tol: 0.05, timeout: 6, sneak: true });
    await turnTo(Math.PI / 2 + 0.4);
    await levelCamera(0.25);
    await S.shot('gd_route_a_5');
    if (!near(pos(), ic, 0.1) || !onTop(0.95)()) return fail(`A: not at izakaya_counter: ${JSON.stringify(pos())}`);
    if (floorTouch) return fail(`A: touched the floor on the high part at ${JSON.stringify(floorTouch)}`);
    if (!lines.has('wire') || !lines.has('rod')) return fail(`A: not on both lines (${[...lines].join(', ')})`);
    const m = modesSince(ev0);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), lines: [...lines], loudest: loudest(off0, backA), modes: m });
  } else {
    // ================= B: west_arch -> track_pillar -> the conduit -> the seat -> the girder -> deck A -> the cord -> the counter.
    D.timeScale(2);
    const tp = anchor('track_pillar');
    await goto(3.2, 4.6, { tol: 0.12, timeout: 30 });
    await goto(tp[0], tp[2], { tol: 0.03, timeout: 10 });
    D.timeScale(1);
    await turnTo(Math.PI / 2);
    await levelCamera(0.2);
    await S.shot('gd_route_b_1');
    const off0 = D.events().length;
    // Steer at the conduit's west side every frame (a Weighty rat turning while it moves swings wide) until the grab.
    for (let i = 0; i < 600 && mode() !== 'climb'; i++) {
      const p = pos();
      move(4.52 - p[0], 5.6 - p[2]);
      await S.frames(1);
    }
    await until('B: climb start (the conduit)', () => mode() === 'climb', 2);
    await until('B: up the conduit 1.2 m', () => pos()[1] > 1.2, 10);
    await S.shot('gd_route_b_2');
    await until('B: on the seat', onTop(2.3), 10);
    stop();
    await S.waitSim(0.4);
    note(`B: on the seat at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    await turnTo(Math.PI / 2);
    await goto(4.9, 5.2, { tol: 0.04, timeout: 6, sneak: true, watch: watchFloor });
    await goto(5.12, 5.2, { tol: 0.03, timeout: 6, sneak: true, watch: watchFloor });
    // Sprint the girder (a balance line: metal), on over deck A, the jump at its end.
    const tG = now();
    let girder = false;
    let gShot = false;
    let jumped = false;
    for (;;) {
      const p = player();
      watchFloor();
      if (p.mode === 'balance') girder = true;
      if (p.mode === 'swing' || swingNow()) break;
      if (now() - tG > 20) return fail(`B: the girder run timed out at ${JSON.stringify(p.pos)} mode ${p.mode}`);
      if (p.pos[1] < 2.0 && !jumped) return fail(`B: fell off the girder at ${JSON.stringify(p.pos.map((n) => +n.toFixed(2)))}`);
      if (jumped && p.mode === 'ground' && p.grounded && now() - tG > 0.5 && p.pos[1] < 2.0) return fail(`B: missed the cord, landed at ${JSON.stringify(p.pos.map((n) => +n.toFixed(2)))}`);
      if (!gShot && p.pos[0] > 6.6 && p.mode === 'balance') {
        gShot = true;
        D.input('sprint', false);
        stop();
        await S.waitSim(0.3);
        await S.shot('gd_route_b_3');
      }
      D.input('sprint', true);
      move(1, (5.2 - p.pos[2]) * 3);
      if (!jumped && p.pos[0] >= 9.68 && p.mode === 'ground') {
        D.input('jump', true);
        jumped = true;
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    D.input('jump', false);
    if (!girder) return fail('B: never balanced on the girder');
    // Pump along the swing for 2 s (the stick with the swing's motion), then jump at the next forward peak, stick let go.
    const grab = { at: pos().map((n) => +n.toFixed(3)), t: +(now() - t0).toFixed(2) };
    const tGrab = now();
    let lastW = 0;
    let shot = false;
    let release = null;
    let arcMax = 0;
    for (let i = 0; i < 900; i++) {
      const sw = swingNow();
      if (!sw) return fail(`B: fell off the swing: mode ${mode()} at ${JSON.stringify(pos())}`);
      arcMax = Math.max(arcMax, Math.abs(sw.theta));
      if (!shot && now() - tGrab > 1.2 && Math.abs(sw.theta) < 12) {
        shot = true;
        await S.shot('gd_route_b_4');
      }
      const peak = lastW > 0 && sw.omega <= 0 && sw.theta > 0;
      if (now() - tGrab >= 2.0 && peak) {
        stop();
        D.input('jump', true);
        release = { theta: sw.theta, arc: sw.arc, at: pos().map((n) => +n.toFixed(3)) };
        break;
      }
      const s = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
      move(Math.sin(sw.yaw) * s, Math.cos(sw.yaw) * s);
      lastW = sw.omega;
      await S.frames(1);
    }
    if (!release) return fail('B: never reached a forward peak to jump from');
    await S.waitSim(0.15);
    D.input('jump', false);
    await until('B: landed', () => mode() === 'ground' && player().grounded, 4);
    await S.waitSim(0.4);
    const land = pos().map((n) => +n.toFixed(3));
    summary.swing = { grab, pumped: +(now() - tGrab).toFixed(2), arcMax: +arcMax.toFixed(1), release, land };
    note(`B: swing ${JSON.stringify(summary.swing)}`);
    if (!onTop(0.95)()) return fail(`B: the swing did not land on the counter: ${JSON.stringify(land)}`);
    const backB = D.events().length;
    const ic = anchor('izakaya_counter');
    await turnTo(Math.PI / 2);
    await goto(ic[0], ic[2], { tol: 0.05, timeout: 10, sneak: true });
    await levelCamera(0.25);
    await S.shot('gd_route_b_5');
    if (!near(pos(), ic, 0.1) || !onTop(0.95)()) return fail(`B: not at izakaya_counter: ${JSON.stringify(pos())}`);
    if (floorTouch) return fail(`B: touched the floor on the high part at ${JSON.stringify(floorTouch)}`);
    const m = modesSince(ev0);
    const raw = D.events().slice(ev0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);
    for (const k of ['climb', 'balance', 'swing']) if (!raw.some((x) => x.startsWith(`${k}:`))) return fail(`B: no ${k} (modes ${raw.join(' ')})`);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), loudest: loudest(off0, backB), modes: m, reasons: raw });
  }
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
