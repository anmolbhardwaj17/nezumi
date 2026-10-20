// P3-029 route C: M18's Thread-Line test course in the back alley, driven end to end with real input only (GAME.md
// "Traversal routes in every region", "Chapter 2 systems" Thread-Line). Page-side: the body of an async function; lockstep,
// night clear (M18). Setup (VERIFY.md autopilot rules): the Thread-Line is staged in the save (region('gadget', {owned,
// equipped}), as move_feel does) and the rat respawns at denki_vent; after that only window.__nezumi.debug.input drives
// the game, and state, events, region('gadget') and region('swing') are read.
//   denki_vent > hop onto the beer crates > climb the towel onto AC4 > walk to AC4's front east of the laundry line's tie,
//   facing north across the alley > `gadget` at the south hook in AC5's line set (hook_ac_s) > pump the swing for 2 s, then
//   jump at its far peak with the stick let go > land on AC5's top > walk under the second laundry line's high end >
//   `gadget` hangs the rat on it (laundry_zip) > slide down across the alley and drop off its end onto the crates >
//   step down onto the vent's ledge > denki_vent.
// FAILS when the region has no hooks or zip line, a prompt is not on the hook or the line, the line does not catch, the
// swing does not land on AC5's top, the zip does not end on the crates, or the rat does not get back to denki_vent.
// Shots: ba_route_c_swing, ba_route_c_ac5, ba_route_c_zip, ba_route_c_vent.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const now = () => S.clock().t;
const fail = (reason, summary) => ({ ok: false, reason, log, ...(summary ? { summary } : {}) });
const anchor = (name) => D.region('anchorPos', { name });
const camYaw = () => D.region('cameraYaw');
const gadget = () => D.region('gadget');
const swingNow = () => D.region('swing').swing;
const r3 = (n) => Math.round(n * 1000) / 1000;
const P3 = (p) => p.map(r3);
/** The stick for a world direction (x, z), relative to the camera. */
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const rt = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  return [wx * rt[0] + wz * rt[1], wx * f[0] + wz * f[1]];
};
const move = (dx, dz) => D.input('move', stick(dx, dz));
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 12) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(P3(pos()))}, mode ${player().mode}` });
/** Steers once per frame toward (x, z); timeouts are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(P3(p))} mode ${player().mode}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    move(dx, dz);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  await S.waitSim(o.settle ?? 0.3);
};
const press = async (action, sec = 0.1) => {
  D.input(action, true);
  await S.waitSim(sec);
  D.input(action, false);
  await S.frames(1);
};
const modesSince = (t) => D.events().filter((e) => e.type === 'player:mode' && e.t >= t).map((e) => `${e.data.to}:${e.data.reason}`);

const summary = { hooks: null, zip: null, swing: null, landAC5: null, zipEnd: null, vent: null, modes: [] };
try {
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  const info = D.region('backAlleyInfo') || {};
  summary.hooks = info.hooks || [];
  summary.zip = info.zipLines || [];
  note(`variant ${info.time} ${info.weather}: hooks ${summary.hooks.join(', ')}; zip lines ${summary.zip.join(', ')}`);
  if (!summary.hooks.includes('hook_ac_s') || !summary.hooks.includes('hook_ac_n')) return fail(`the alley has no course hooks: ${JSON.stringify(summary.hooks)}`, summary);
  if (!summary.zip.includes('laundry_zip')) return fail(`the alley has no zip line: ${JSON.stringify(summary.zip)}`, summary);
  // Setup: the Thread-Line in the save (owned and equipped), the rat at denki_vent.
  D.region('gadget', { owned: ['thread_line'], equipped: 'thread_line' });
  if (!D.respawn('denki_vent')) return fail('no denki_vent anchor');
  await S.waitSim(0.6);
  const t0 = now();
  if (gadget().gadget !== 'thread_line') return fail(`the Thread-Line is not in the slot: ${JSON.stringify(gadget())}`);

  // ---- Up: hop from the vent's ledge onto the crates (9 cm up), climb the towel over AC4's east side.
  let hop = -1;
  for (let i = 0; i < 400 && !(player().grounded && player().mode === 'ground' && pos()[1] > 0.7); i++) {
    if (hop < 0 && pos()[0] < 7.3) {
      hop = i;
      D.input('jump', true);
    }
    if (hop >= 0 && i === hop + 6) D.input('jump', false);
    move(-1, (1.33 - pos()[2]) * 3);
    await S.frames(1);
  }
  D.input('jump', false);
  if (pos()[1] < 0.7) return fail(`did not hop up onto the crates: ${JSON.stringify(P3(pos()))}`, summary);
  await goto(6.39, 1.33, { tol: 0.02, timeout: 10, slow: true });
  move(-1, 0);
  await until('climb the towel', () => player().mode === 'climb', 4);
  await until('on AC4', () => player().mode === 'ground' && pos()[1] > 1.37, 8);
  stop();
  await S.waitSim(0.3);
  note(`on AC4 at ${P3(pos())}`);

  // ---- The hook: to AC4's front east of the laundry line's tie, arriving northward (facing the hook across the alley).
  const h = anchor('c_ac4_hook');
  await goto(h[0], h[2] + 0.08, { tol: 0.03, timeout: 10, sneak: true });
  await goto(h[0], h[2], { tol: 0.02, timeout: 6, sneak: true, settle: 0.4 });
  if (pos()[1] < 1.35) return fail(`fell off AC4 on the way to the hook spot: ${JSON.stringify(P3(pos()))}`, summary);
  const aim = gadget().aim;
  const focus = player().focus;
  note(`at the hook spot ${P3(pos())}, facing ${r3(player().yaw)}, aim ${JSON.stringify(aim)}, focus ${focus}`);
  if (!aim || aim.kind !== 'hook' || aim.id !== 'hook_ac_s') return fail(`no prompt on hook_ac_s from AC4: aim ${JSON.stringify(aim)}`, summary);
  const tFire = now();
  D.input('gadget', true);
  await S.frames(1);
  await until('the line catches the hook', () => player().mode === 'swing', 2);
  D.input('gadget', false);
  const held = gadget().holding;
  note(`swinging: ${JSON.stringify(held)} after ${r3(now() - tFire)} s`);
  // Pump along the swing for 2 s (the stick with the swing's motion), then jump at the next far peak with the stick let go.
  const tGrab = now();
  let lastW = 0;
  let shot = false;
  let release = null;
  for (let i = 0; i < 900; i++) {
    const sw = swingNow();
    if (!sw) return fail(`fell off the swing: mode ${player().mode} at ${JSON.stringify(P3(pos()))}`, summary);
    if (!shot && now() - tGrab > 1.2 && Math.abs(sw.theta) < 12) {
      shot = true;
      await S.shot('ba_route_c_swing');
    }
    const peak = lastW > 0 && sw.omega <= 0 && sw.theta > 0;
    if (now() - tGrab >= 2.0 && peak) {
      stop();
      D.input('jump', true);
      release = { theta: sw.theta, arc: sw.arc, at: P3(pos()) };
      break;
    }
    const s = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
    move(Math.sin(sw.yaw) * s, Math.cos(sw.yaw) * s);
    lastW = sw.omega;
    await S.frames(1);
  }
  if (!release) return fail('never reached a far peak to jump from', summary);
  summary.swing = { held, release, pumped: r3(now() - tGrab) };
  note(`jump off the swing at ${JSON.stringify(release)}`);
  await S.waitSim(0.15);
  D.input('jump', false);
  await until('landed', () => player().mode === 'ground' && player().grounded, 4);
  await S.waitSim(0.4);
  const ac5 = anchor('c_ac5_top');
  summary.landAC5 = P3(pos());
  note(`landed at ${summary.landAC5}`);
  if (!(pos()[1] > 1.35 && pos()[2] < -1.15 && Math.abs(pos()[0] - ac5[0]) < 0.4)) return fail(`the swing did not land on AC5's top: ${JSON.stringify(summary.landAC5)}`, summary);
  D.input('look', [0.6, 0]);
  await S.waitSim(0.3);
  D.input('look', [0, 0]);
  await S.waitSim(0.3);
  await S.shot('ba_route_c_ac5');

  // ---- The zip line: under its high end on AC5's top (east), `gadget`, slide down across the alley onto the crates.
  const z = anchor('c_zip_start');
  await goto(z[0], z[2], { tol: 0.03, timeout: 8, sneak: true, settle: 0.4 });
  const zaim = gadget().aim;
  note(`under the zip line at ${P3(pos())}, aim ${JSON.stringify(zaim)}`);
  if (!zaim || zaim.kind !== 'zip' || zaim.id !== 'laundry_zip') return fail(`no prompt on the zip line from AC5: aim ${JSON.stringify(zaim)}`, summary);
  D.input('gadget', true);
  await S.frames(1);
  await until('on the zip line', () => player().mode === 'zip', 2);
  D.input('gadget', false);
  let top = 0;
  let zshot = false;
  for (let i = 0; i < 600 && player().mode === 'zip'; i++) {
    const zi = gadget().zip;
    if (zi) top = Math.max(top, zi.speed);
    if (!zshot && pos()[2] > -0.2) {
      zshot = true;
      await S.shot('ba_route_c_zip');
    }
    await S.frames(1);
  }
  await until('landed off the zip line', () => player().mode === 'ground' && player().grounded, 4);
  await S.waitSim(0.4);
  summary.zipEnd = { at: P3(pos()), top: r3(top) };
  note(`off the zip line at ${summary.zipEnd.at}, top speed ${summary.zipEnd.top} m/s`);
  const crate = anchor('cat_crate');
  if (!(Math.abs(pos()[1] - crate[1]) < 0.04 && pos()[0] > 6.3 && pos()[0] < 7.15 && pos()[2] > 1.0)) return fail(`the zip did not end on the crates: ${JSON.stringify(summary.zipEnd)}`, summary);

  // ---- Down to the vent: east off the crates onto the ledge, to denki_vent.
  const vent = anchor('denki_vent');
  await goto(7.25, vent[2], { tol: 0.05, timeout: 10 });
  await goto(vent[0], vent[2], { tol: 0.05, timeout: 10, slow: true });
  summary.vent = P3(pos());
  if (Math.hypot(pos()[0] - vent[0], pos()[2] - vent[2]) > 0.08 || Math.abs(pos()[1] - vent[1]) > 0.04) return fail(`not back at denki_vent: ${JSON.stringify(summary.vent)}`, summary);
  await S.shot('ba_route_c_vent');
  summary.modes = modesSince(t0);
  summary.sec = r3(now() - t0);
  for (const m of ['climb', 'swing:hook_grab', 'air:swing_jump', 'zip:zip_grab', 'air:zip_end']) if (!summary.modes.some((x) => x === m || x.startsWith(`${m}:`))) return fail(`no ${m} (modes ${summary.modes.join(' ')})`, summary);
  note(`route C done in ${summary.sec} s: ${summary.modes.join(' ')}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), summary);
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('jump', false);
  D.input('gadget', false);
  D.region('gadget', { owned: [], equipped: null });
}
