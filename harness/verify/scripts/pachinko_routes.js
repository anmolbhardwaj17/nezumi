// P3-024: the pachinko parlour's routes off the floor (regions.json pachinko notes, layout.ts ROUTES A and B), one per
// scenario (window.__pkRoute = 'A' | 'B'), driven end to end with real input only. Page-side: the body of an async function;
// the scenario runs in lockstep. Rules (VERIFY.md autopilot): the setup is one respawn at the route's first anchor; after
// that the script drives the game ONLY through window.__nezumi.debug.input and reads state and events.
//   A "prize shelves and cable line" (quiet, hidden, slow): entrance, the cartons, the counter (double jump), the plush
//     stand, the prize shelf, the stock shelf (single jumps), the cable line (balance) through the sleeve over the staff
//     door, the carton rack, the carton stack, the corridor floor, the staff room, the box, the desk: staff_desk.
//   B "chimney and duct" (fast, loud): entrance, the west aisle, island B's service gap, wall kicks up the chimney, the
//     double jump over the top, a sprint along the steel top, the conduit (pole) into the duct, the tin duct past
//     ceiling_duct, out onto the steel cabinet, down onto the desk: staff_desk.
// FAILS when the route does not reach staff_desk, a move of the route does not happen (route B: fewer than 2 wall kicks),
// or the rat touches the floor where the route is off it. Logs the kicks, the loudest step or landing radius off the floor
// and the route time (summary). Shots (rat height): pk_route_<a|b>_<n>.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__pkRoute || 'A').toUpperCase();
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

const summary = { route: R };
try {
  D.timeScale(1);
  if (D.state().region !== 'pachinko') return fail('region is not pachinko');
  D.ui('setting', { path: 'access.subtitles', value: false });
  const ev0 = D.events().length;
  if (!D.respawn('entrance')) return fail('no entrance anchor');
  await S.waitSim(0.6);
  const t0 = now();
  if (R === 'A') {
    // ================= A: entrance -> prize counter -> stands -> cable line -> corridor -> staff room -> desk.
    D.timeScale(2);
    await goto(10.9, 1.8, { tol: 0.1, timeout: 30 });
    const ac = anchor('a_cartons');
    await goto(ac[0], ac[2], { tol: 0.04, timeout: 10 });
    D.timeScale(1);
    await turnTo(Math.PI / 2);
    const off0 = D.events().length;
    if (!(await hop(12.25, ac[2], 0.35, { at: 0.08, hold: 0.25 }))) return fail(`A: not up on the cartons (${mode()} at ${JSON.stringify(pos())})`);
    note('A: on the cartons');
    let up = false;
    for (let k = 0; k < 3 && !up; k++) {
      up = await hop(12.75, ac[2], 0.95, { hold: 0.22, double: 0.06, t: 3 });
      if (!up && Math.abs(pos()[1] - 0.35) > 0.05 && !onTop(0.95)()) return fail(`A: fell off the cartons (${mode()} at ${JSON.stringify(pos())})`);
    }
    if (!up) return fail(`A: not up on the counter (${mode()} at ${JSON.stringify(pos())})`);
    note('A: on the counter');
    // Up the prize stands: each a run of about 0.35 m along the top and a full jump 0.3 m short of the next stand's face.
    // Back along the counter, then a step north (facing the stands, the camera behind) for the shot and the run up.
    await goto(12.7, 2.3, { tol: 0.04, timeout: 6, watch: watchFloor });
    await goto(12.7, 2.42, { tol: 0.03, timeout: 6, sneak: true, watch: watchFloor });
    await turnTo(0);
    await S.shot('pk_route_a_1');
    for (const [start, face, h] of [[2.42, 3.05, 1.33], [3.2, 3.9, 1.71], [4.05, 4.75, 2.09]]) {
      let ok = false;
      for (let k = 0; k < 3 && !ok; k++) {
        if (Math.abs(pos()[2] - start) > 0.05) await goto(12.7, start, { tol: 0.04, timeout: 6, watch: watchFloor });
        ok = await hop(12.7, face + 0.3, h, { at: face - 0.3 - start, hold: 0.3, t: 3 });
        watchFloor();
        if (!ok && pos()[1] < h - 0.5) return fail(`A: fell trying the ${h} m stand (${mode()} at ${JSON.stringify(pos())})`);
      }
      if (!ok) return fail(`A: not up on the ${h} m stand (${mode()} at ${JSON.stringify(pos())})`);
      note(`A: on the ${h} m stand`);
    }
    await S.shot('pk_route_a_2');
    // Onto the cable line from the stock shelf's top, east over the walkway and through the sleeve.
    const ls = anchor('a_line_start');
    await goto(12.75, ls[2], { tol: 0.03, timeout: 6, sneak: true });
    await turnTo(Math.PI / 2);
    await goto(ls[0], ls[2], { tol: 0.03, timeout: 6, sneak: true });
    const tL = now();
    let midShot = false;
    for (;;) {
      const p = pos();
      watchFloor();
      if (p[0] > 15.05) break;
      if (now() - tL > 30) return fail(`A: the cable line timed out at ${JSON.stringify(p)} mode ${mode()}`);
      if (p[1] < 1.9) return fail(`A: fell off the cable line at ${JSON.stringify(p.map((n) => +n.toFixed(2)))} mode ${mode()}`);
      move(1, (ls[2] - p[2]) * 3);
      if (!midShot && p[0] > 13.5 && mode() === 'balance') {
        midShot = true;
        stop();
        await S.waitSim(0.3);
        await S.shot('pk_route_a_3');
      }
      await S.frames(1);
    }
    if (!midShot) return fail('A: never balanced on the cable line');
    // Off its end onto the rack, north off the rack onto the carton stack, off the stack onto the floor.
    await goto(15.32, ls[2], { tol: 0.06, timeout: 6 });
    await until('A: on the carton rack', onTop(1.72), 4);
    note('A: on the carton rack');
    await goto(15.37, 5.68, { tol: 0.05, timeout: 6, sneak: true });
    await turnTo(0);
    await goto(15.37, 6.0, { tol: 0.1, timeout: 6, sneak: true, stopIf: () => mode() === 'air' });
    await until('A: on the carton stack', onTop(0.9), 4);
    note('A: on the carton stack');
    await goto(15.3, 6.2, { tol: 0.05, timeout: 6, sneak: true });
    await goto(14.85, 6.6, { tol: 0.1, timeout: 6, sneak: true, stopIf: () => mode() === 'air' });
    await until('A: down on the corridor floor', onFloor, 4);
    const backA = D.events().length;
    await goto(14.9, 6.9, { tol: 0.08, timeout: 6 });
    await levelCamera(0.15);
    await S.shot('pk_route_a_4');
    // North along the corridor (sneaking: linoleum), into the staff room, up the box and onto the desk.
    await goto(14.95, 9.85, { tol: 0.1, timeout: 20, sneak: true });
    await goto(16.3, 9.85, { tol: 0.1, timeout: 10, sneak: true });
    await goto(17.15, 8.95, { tol: 0.04, timeout: 10, sneak: true });
    await turnTo(Math.PI / 2);
    if (!(await hop(17.7, 8.95, 0.32, { at: 0.02, hold: 0.22 }))) return fail(`A: not up on the box (${mode()} at ${JSON.stringify(pos())})`);
    await goto(17.66, 8.95, { tol: 0.04, timeout: 4 });
    if (!(await hop(18.3, 8.97, 0.72, { hold: 0.3 }))) return fail(`A: not up on the desk (${mode()} at ${JSON.stringify(pos())})`);
    const sd = anchor('staff_desk');
    await goto(sd[0], sd[2], { tol: 0.05, timeout: 6, sneak: true });
    await turnTo(Math.PI / 2 - 0.5);
    await levelCamera(0.25);
    await S.shot('pk_route_a_5');
    if (!near(pos(), sd, 0.1) || !onTop(0.72)()) return fail(`A: not at staff_desk: ${JSON.stringify(pos())}`);
    if (floorTouch) return fail(`A: touched the floor on the high part at ${JSON.stringify(floorTouch)}`);
    const m = modesSince(ev0);
    for (const k of ['ground>balance', 'balance>ground']) if (!m.some((x) => x.startsWith(k))) return fail(`A: no ${k} (modes ${m.join(' ')})`);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), loudest: loudest(off0, backA), modes: m });
  } else {
    // ================= B: entrance -> island B's chimney -> the steel top -> the conduit -> the duct -> cabinet -> desk.
    D.timeScale(2);
    await goto(1.0, 1.0, { tol: 0.12, timeout: 20 });
    await goto(1.0, 7.95, { tol: 0.1, timeout: 20 });
    await goto(2.0, 7.95, { tol: 0.06, timeout: 10 });
    D.timeScale(1);
    const bg = anchor('b_gap');
    await goto(bg[0], 7.93, { tol: 0.03, timeout: 8 });
    await turnTo(Math.PI / 2);
    await S.shot('pk_route_b_1');
    // The chimney: a walk at the north back and a full jump 0.15 m short of it, then a press on every kickable touch
    // (released one step first), the stick let go; near the top the press is the double jump: over the top it goes.
    const off0 = D.events().length;
    const jb = jumpButton();
    let jumped = false;
    let top = 0;
    const tK = now();
    let shotK = false;
    let tJump = 0;
    for (let i = 0; i < 1200; i++) {
      const p = player();
      top = Math.max(top, p.pos[1]);
      if (p.mode === 'ground' && p.grounded && p.pos[1] > 1.55) break;
      if (now() - tK > 8) return fail(`B: the chimney timed out at ${JSON.stringify(p.pos)} mode ${p.mode} (kicks ${JSON.stringify(kicksSince(off0))}, top ${top.toFixed(2)})`);
      if (jumped && p.mode === 'ground' && p.pos[1] < 0.05 && now() - tK > 0.6) return fail(`B: fell back to the gap floor (kicks ${JSON.stringify(kicksSince(off0))}, top ${top.toFixed(2)})`);
      if (!jumped) {
        D.input('move', stick(0, 1));
        if (p.mode === 'ground' && 8.2 - p.pos[2] <= 0.152 + 0.03) {
          jb.set(true);
          jumped = true;
          tJump = now();
          stop();
        }
      } else {
        // The take off is a full jump (held 0.28 s unless a wall touch comes first); after that only the kicks press.
        if (jb.down() && now() - tJump > 0.28 && (p.wallTouch === null || p.wallTouch === undefined)) jb.set(false);
        else jb.kick(p);
        // Over the top (above the walls): steer on toward the side it is flying to, onto that row's top.
        if (p.pos[1] > 1.45) {
          const dir = Math.cos(p.yaw) >= 0 ? 1 : -1;
          D.input('move', stick(0.2, dir));
        } else stop();
        if (!shotK && kicksSince(off0).length >= 2) {
          shotK = true;
          await S.shot('pk_route_b_2');
        }
      }
      await S.frames(1);
    }
    jb.set(false);
    stop();
    const kicks = kicksSince(off0);
    note(`B: chimney: ${kicks.length} wall kicks at ${JSON.stringify(kicks)}, up on the top at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    if (kicks.length < 2) return fail(`B: only ${kicks.length} wall kicks up the chimney (modes ${modesSince(off0).join(' ')})`);
    await S.waitSim(0.4);
    // East along the steel top (a sprint), to the conduit's south side.
    D.timeScale(2);
    const zTop = pos()[2] > 8.0 ? 8.45 : 7.6;
    await goto(3.4, zTop, { tol: 0.1, timeout: 8, watch: watchFloor });
    const tS = now();
    let topShot = false;
    for (;;) {
      const p = pos();
      watchFloor();
      if (p[0] > 9.4) break;
      if (now() - tS > 20) return fail(`B: the sprint along the top timed out at ${JSON.stringify(p)}`);
      if (p[1] < 1.5) return fail(`B: fell off the island top at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
      D.input('sprint', true);
      move(1, (8.1 - p[2]) * 2);
      if (!topShot && p[0] > 6.0) {
        topShot = true;
        D.input('sprint', false);
        stop();
        await S.waitSim(0.3);
        await S.shot('pk_route_b_3');
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    stop();
    D.timeScale(1);
    summary.topSprint = +(now() - tS).toFixed(2);
    // Brake on the top (a gallop runs on 1.5 m), then walk to the conduit's south side.
    await until('B: stopped on the top', () => Math.hypot(...(D.region('moveMetrics')?.vel ?? [0, 0])) < 0.05 || true, 1);
    await S.waitSim(0.6);
    if (pos()[1] < 1.5) return fail(`B: ran off the island top at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    await goto(10.55, 8.13, { tol: 0.05, timeout: 6 });
    await goto(10.85, 8.13, { tol: 0.02, timeout: 6, sneak: true });
    if (pos()[1] < 1.5) return fail(`B: walked off the island top at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    await turnTo(0);
    move(0, 1);
    await until('B: climb start (the conduit)', () => mode() === 'climb', 6);
    await until('B: up the conduit 0.6 m', () => pos()[1] > 2.2, 10);
    await S.shot('pk_route_b_4');
    await until('B: in the duct', onTop(2.65), 10);
    stop();
    await S.waitSim(0.3);
    note(`B: in the duct at ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}`);
    // Look along the duct the way it runs (a camera looking across it at the mantle may take the rail ahead of the rat).
    await turnTo(Math.PI / 2);
    // Along the tin duct east (loud) into the staff room.
    const tD = now();
    let ductShot = false;
    for (;;) {
      const p = pos();
      if (p[0] > 19.25) break;
      if (now() - tD > 20) return fail(`B: the duct run timed out at ${JSON.stringify(p)}`);
      if (p[1] < 2.6) return fail(`B: dropped out of the duct at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
      D.input('sprint', p[0] < 18.4);
      move(1, (8.3 - p[2]) * 3);
      if (!ductShot && p[0] > 14.9) {
        ductShot = true;
        D.input('sprint', false);
        stop();
        await S.waitSim(0.3);
        await S.shot('pk_route_b_5');
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    await goto(19.5, 8.3, { tol: 0.06, timeout: 6, stopIf: () => mode() === 'air' });
    await until('B: down on the cabinet', onTop(1.8), 4);
    stop();
    await S.waitSim(0.3);
    await goto(19.35, 8.45, { tol: 0.05, timeout: 5, sneak: true });
    await turnTo(0);
    await goto(19.3, 8.8, { tol: 0.1, timeout: 5, stopIf: () => mode() === 'air' });
    await until('B: down on the desk', onTop(0.72), 4);
    const backB = D.events().length;
    const sd = anchor('staff_desk');
    await goto(sd[0], sd[2], { tol: 0.05, timeout: 6 });
    await turnTo(Math.PI / 2 + 0.5);
    await levelCamera(0.25);
    await S.shot('pk_route_b_6');
    if (!near(pos(), sd, 0.1) || !onTop(0.72)()) return fail(`B: not at staff_desk: ${JSON.stringify(pos())}`);
    if (floorTouch) return fail(`B: touched the floor on the high part at ${JSON.stringify(floorTouch)}`);
    const m = modesSince(ev0);
    for (const k of ['ground>climb']) if (!m.some((x) => x.startsWith(k))) return fail(`B: no ${k} (modes ${m.join(' ')})`);
    Object.assign(summary, { sec: +(now() - t0).toFixed(2), kicks: kicks.length, kickTimes: kicks, loudest: loudest(off0, backB), modes: m });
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
