// P3-023: the arcade's east routes off the floor (regions.json shotengai notes, layout.ts ROUTES C, D, E), one per scenario
// (window.__sgRoute = 'C' | 'D' | 'E'), driven end to end with real input only. Page-side: the body of an async function;
// the scenario runs in lockstep. Rules (VERIFY.md autopilot): the setup is one respawn at the route's first anchor; after
// that the script drives the game ONLY through window.__nezumi.debug.input and reads state and events.
//   C "cable tray" (fast, loud): lantern_line, along the rope onto the tobacconist's awning, a jump and pull up onto the
//     steel cable tray, a sprint 28 m east along it, a sneak off its end onto the steel cabinet, down onto the tile, east_exit.
//   D "east lantern line" (quiet, slow): pachinko_entrance (the doors let the rat out from inside), the nobori pole up onto
//     the canopy, the east lantern line across the arcade onto the koban roof, off its edge onto the door mat, koban_corner.
//   E "roof walkway" (hidden, slow): pachinko_entrance, east to the walkway ladder, up its rail 4.9 m onto the landing, east
//     along the steel grating to roof_walkway.
// FAILS when the route does not reach its end anchor, a move of the route does not happen, or the rat touches the floor
// where the route is off it. Logs the loudest step or landing radius made off the floor and the route time (summary).
// Shots (rat height): sg_route_<c|d|e>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__sgRoute || 'C').toUpperCase();
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const fail = (reason) => ({ ok: false, reason, log });
const now = () => S.clock().t;
const anchor = (name) => D.region('anchorPos', { name });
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
const stop = () => D.input('move', [0, 0]);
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
const modesSince = (i0) => D.events().slice(i0).filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}`);
/** Player noises (steps, landings, climbing) since the event index: the loudest radius and its surface. */
const loudest = (i0, i1) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events().slice(i0, i1)) {
    if (e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: e.data.pos.map((n) => +n.toFixed(2)) };
  }
  return best;
};
const onTop = (h, tol = 0.05) => () => mode() === 'ground' && Math.abs(pos()[1] - h) < tol;
const onFloor = () => player().grounded && pos()[1] < 0.05;
/** Floor touches (feet under 5 cm) while the route is meant to be off the floor. */
let floorTouch = null;
const watchFloor = () => {
  if (!floorTouch && pos()[1] < 0.05 && player().grounded) floorTouch = pos().map((n) => +n.toFixed(2));
};
const doorEvents = (i0) => D.events().slice(i0).filter((e) => e.type === 'world:door').map((e) => ({ t: +e.t.toFixed(2), open: e.data.open, by: e.data.by }));

const summary = { route: R };
try {
  D.timeScale(SCALE);
  if (D.state().region !== 'shotengai') return fail('region is not shotengai');
  const ev0 = D.events().length;
  if (R === 'C') {
    // ================= C: lantern_line -> tobacconist awning -> cable tray -> cabinet -> east_exit.
    if (!D.respawn('lantern_line')) return fail('no lantern_line anchor');
    await S.waitSim(0.6);
    const t0 = now();
    note(`C: start on the lantern line at ${pos().map((n) => +n.toFixed(2))} mode ${mode()}`);
    const le = anchor('a_line_end');
    await goto(le[0], le[2], { tol: 0.06, timeout: 40 });
    await until('C: on the tobacconist awning', onTop(2.2), 4);
    const tw = anchor('c_tray_w');
    const RUN = [tw[0] - 0.95, tw[2]];
    await goto(tw[0] - 1.5, tw[2], { tol: 0.06, timeout: 20 });
    await goto(RUN[0], RUN[1], { tol: 0.04, timeout: 10 });
    await turnTo(Math.PI / 2);
    // The run up and a full jump 0.4 m short of the tray's end: the paws catch its edge and pull up.
    let up = false;
    for (let attempt = 0; attempt < 3 && !up; attempt++) {
      if (attempt > 0) {
        await goto(RUN[0], RUN[1], { tol: 0.04, timeout: 10 });
        await turnTo(Math.PI / 2);
      }
      for (let i = 0; i < 600 && pos()[0] < tw[0] - 0.55; i++) {
        move(1, (tw[2] - pos()[2]) * 4);
        await S.frames(1);
      }
      D.input('jump', true);
      await S.waitSim(0.28);
      D.input('jump', false);
      await until('C: the grab or a landing', () => mode() === 'hang' || mode() === 'mantle' || (mode() === 'ground' && player().grounded), 3).catch(() => null);
      for (let i = 0; i < 240 && !onTop(2.82, 0.06)(); i++) {
        if (mode() === 'ground' && pos()[1] < 2.3) break;
        move(1, 0);
        await S.frames(1);
      }
      stop();
      up = onTop(2.82, 0.06)();
      note(`C: try ${attempt + 1}: ${up ? 'up on the tray' : `not up (${mode()} at ${pos().map((n) => +n.toFixed(2))})`}`);
    }
    if (!up) return fail(`C: never got up onto the cable tray (modes ${modesSince(ev0).join(' ')})`);
    const offC = D.events().length;
    await goto(tw[0] + 0.4, tw[2], { tol: 0.05, timeout: 6 });
    await S.shot('sg_route_c_1');
    // The sprint east along the steel tray (checks it never touches the floor).
    const te = anchor('c_tray_e');
    const tS = now();
    for (;;) {
      const p = pos();
      if (p[0] > te[0] - 1.2) break;
      if (now() - tS > 30) return fail(`C: the sprint along the tray timed out at ${JSON.stringify(p)}`);
      if (p[1] < 2.7) return fail(`C: fell off the tray at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`);
      D.input('sprint', true);
      move(1, (tw[2] - p[2]) * 3);
      if (p[0] > 27.5 && p[0] < 27.6 && !summary.midShot) {
        summary.midShot = true;
        await S.shot('sg_route_c_2');
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    summary.traySprint = +(now() - tS).toFixed(2);
    // A sneak off the end onto the cabinet, off its front onto the tile.
    await goto(te[0] + 0.35, te[2], { tol: 0.08, timeout: 10, sneak: true });
    await until('C: down on the cabinet', onTop(1.25), 4);
    await S.shot('sg_route_c_3');
    const cab = anchor('c_cabinet');
    await goto(cab[0], 2.8, { tol: 0.1, timeout: 8 });
    await until('C: down on the tile', onFloor, 4);
    const backC = D.events().length;
    const ex = anchor('east_exit');
    await goto(ex[0], ex[2], { tol: 0.1, timeout: 15 });
    await turnTo(Math.PI / 2);
    await levelCamera();
    await S.shot('sg_route_c_4');
    if (!near(pos(), ex, 0.15)) return fail(`C: not at east_exit: ${JSON.stringify(pos())}`);
    const m = modesSince(ev0);
    if (!m.some((x) => x.startsWith('balance>'))) return fail(`C: never on the lantern line (modes ${m.join(' ')})`);
    if (!m.some((x) => x.endsWith('>hang') || x.endsWith('>mantle'))) return fail(`C: no ledge grab onto the tray (modes ${m.join(' ')})`);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), loudest: loudest(offC, backC), modes: m });
  } else if (R === 'D') {
    // ================= D: pachinko_entrance -> doors -> nobori pole -> canopy -> east line -> koban roof -> koban_corner.
    if (!D.respawn('pachinko_entrance')) return fail('no pachinko_entrance anchor');
    await S.waitSim(0.6);
    const t0 = now();
    await goto(26.0, -3.55, { tol: 0.08, timeout: 10 });
    const opened = doorEvents(ev0).find((e) => e.open);
    note(`D: out of the vestibule, doors ${JSON.stringify(doorEvents(ev0))}`);
    if (!opened || opened.by !== 'rat') return fail(`D: the doors did not let the rat out (events ${JSON.stringify(doorEvents(ev0))})`);
    const pole = anchor('d_nobori');
    await goto(pole[0] + 0.22, pole[2] + 0.18, { tol: 0.05, timeout: 20 });
    await turnTo(Math.PI);
    await goto(pole[0], pole[2], { tol: 0.02, slow: true, timeout: 8 });
    move(0, -1);
    await until('D: climb start (nobori pole)', () => mode() === 'climb', 6);
    const offD = D.events().length;
    await until('D: half way up the pole', () => pos()[1] > 1.1, 10);
    await S.shot('sg_route_d_1');
    await until('D: on the canopy', onTop(2.2), 12);
    stop();
    await S.waitSim(0.4);
    const ls = anchor('d_line_start');
    await goto(ls[0] - 0.3, ls[2], { tol: 0.05, timeout: 20 });
    await goto(ls[0], ls[2], { tol: 0.015, timeout: 10, sneak: true });
    await turnTo(ls[3] ?? 0.735);
    const le = anchor('d_line_end');
    const tL = now();
    for (;;) {
      const p = pos();
      watchFloor();
      if (mode() === 'balance' && p[2] > 0.2) break;
      if (now() - tL > 25) return fail(`D: never balanced past the arcade's middle: ${JSON.stringify(p)} mode ${mode()}`);
      move(le[0] - p[0], le[2] - p[2]);
      await S.frames(1);
    }
    await S.shot('sg_route_d_2');
    await goto(le[0], le[2], { tol: 0.06, timeout: 40 });
    await until('D: on the koban roof', onTop(2.4), 4);
    note(`D: on the koban roof at ${pos().map((n) => +n.toFixed(2))}`);
    await S.shot('sg_route_d_3');
    const edge = anchor('d_roof_edge');
    await goto(edge[0], edge[2], { tol: 0.05, timeout: 10 });
    await turnTo(Math.PI);
    move(0, -1);
    await until('D: off the roof', () => mode() === 'air' || pos()[1] < 2.3, 6);
    await until('D: landed on the mat', onFloor, 4);
    // The landing is the route's last noise off the floor (its roll on the mat after it is floor).
    const backD = D.events().length;
    stop();
    await S.waitSim(0.4);
    const kc = anchor('koban_corner');
    await goto(kc[0], kc[2], { tol: 0.08, timeout: 10 });
    // Facing the koban (the camera out in the arcade behind the rat; facing away, it is backed against the booth's front).
    await turnTo(0);
    await levelCamera();
    await S.shot('sg_route_d_4');
    if (!near(pos(), kc, 0.12)) return fail(`D: not at koban_corner: ${JSON.stringify(pos())}`);
    if (floorTouch) return fail(`D: touched the floor on the high part at ${JSON.stringify(floorTouch)}`);
    const m = modesSince(ev0);
    for (const k of ['ground>climb', 'ground>balance', 'balance>ground']) if (!m.includes(k)) return fail(`D: no ${k} (modes ${m.join(' ')})`);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), loudest: loudest(offD, backD), modes: m, doors: doorEvents(ev0) });
  } else {
    // ================= E: pachinko_entrance -> ladder rail -> landing -> walkway -> roof_walkway.
    if (!D.respawn('pachinko_entrance')) return fail('no pachinko_entrance anchor');
    await S.waitSim(0.6);
    const t0 = now();
    await goto(26.0, -3.55, { tol: 0.08, timeout: 10 });
    const rail = anchor('e_ladder');
    await goto(rail[0] + 0.2, -3.3, { tol: 0.06, timeout: 20 });
    await goto(rail[0] + 0.15, rail[2], { tol: 0.04, timeout: 10 });
    await turnTo(-Math.PI / 2);
    await goto(rail[0], rail[2], { tol: 0.02, slow: true, timeout: 8 });
    // A three quarter view from the arcade side (behind the rat the camera hugs the shutters).
    await turnTo(-Math.PI / 2 - 0.6);
    move(-1, 0);
    await until('E: climb start (ladder rail)', () => mode() === 'climb', 6);
    const offE = D.events().length;
    // The shot below the shutter housings (15 cm proud of the shutters at 2.6 to 2.85 m: higher, the camera hugs them).
    await until('E: up the ladder 1.4 m', () => pos()[1] > 1.4, 12);
    await S.shot('sg_route_e_1');
    await until('E: on the landing', onTop(4.9), 14);
    stop();
    await S.waitSim(0.4);
    const ld = anchor('e_landing');
    await goto(ld[0], ld[2], { tol: 0.08, timeout: 10 });
    await goto(ld[0] + 0.1, -2.6, { tol: 0.08, timeout: 10 });
    await turnTo(Math.PI / 2);
    await S.shot('sg_route_e_2');
    const rw = anchor('roof_walkway');
    const tW = now();
    for (;;) {
      const p = pos();
      if (near(p, rw, 0.1)) break;
      if (p[1] < 4.8) return fail(`E: fell off the walkway at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
      if (now() - tW > 30) return fail(`E: the walk to roof_walkway timed out at ${JSON.stringify(p)}`);
      move(rw[0] - p[0], (rw[2] - p[2]) * 4);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.4);
    const backE = D.events().length;
    await S.shot('sg_route_e_3');
    const m = modesSince(ev0);
    if (!m.includes('ground>climb')) return fail(`E: no climb (modes ${m.join(' ')})`);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), loudest: loudest(offE, backE), modes: m });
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
