// Scripted run of the test_course region (P1-004). Page-side: the body of an async function.
// Rules (VERIFY.md autopilot): it drives the game ONLY through window.__nezumi.debug.input and reads state and events.
// No camera hacks, no teleports; the one respawn is the fresh start on the spawn anchor before the run (P2-155, S.freshStart).
// It asserts progress through the course checkpoints and the verb events.
// Returns { ok, reason?, log[], checkpoints[] }.
// Timing (P2-093): the scenario runs in lockstep (a fixed slice of sim per render frame), the script steers once per frame
// and every wait is a game condition with a timeout in sim seconds (window.__sim, harness/verify/scripts/lib/sim.js), so a
// loaded page runs the same course slower instead of in bursts of steps. Shots hold the sim on one step.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2; // sim speed (allowed: up to 4)
const player = () => D.state().player;
const pos = () => player().pos;
const events = () => D.events();
const fail = (reason) => ({ ok: false, reason, log, checkpoints: checkpoints() });
const checkpoints = () => events().filter((e) => e.type === 'mission:event' && e.data && e.data.type === 'checkpoint').map((e) => e.data.data.id);
const hasCp = (id) => checkpoints().includes(id);

// The camera yaw never changes in this run (no look input), so world directions map to the move axis once (read after
// the fresh start below, which resets the camera).
let FWD = [0, 1];
let RIGHT = [-1, 0];
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * RIGHT[0] + wz * RIGHT[1], wx * FWD[0] + wz * FWD[1]]);
};
const stop = () => D.input('move', [0, 0]);
// Sim exact holds (P2-057): the jump height depends on how long jump is held, so a jump is held for an exact number of
// steps with `region('simHold')` (a timing aid like move_feel's, not a move); inputs set while paused are read by the next step.
const simRelease = S.release;
const simPress = S.simPress;
const press = (action) => S.press(action);
const until = (what, fn, simSec = 6) => S.until(what, fn, simSec);
const shot = (name) => S.shot(name);

// Walks to (x, z) in the world plane. `slow` sneaks for the last 0.2 m so the stop is precise.
// Steers once per render frame; `timeout` and `settle` are sim seconds; `each` runs every frame (it may await a shot).
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (S.clock().t - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 40} s of sim at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${player().mode}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.15);
    move(dx, dz);
    if (o.each) await o.each();
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  const settle = o.settle ?? 0.24;
  if (settle > 0) await S.waitSim(settle);
};

// Sneaks toward (x, z) until `fn` holds (a prompt shows): what a player does when the rat stopped facing past the prop
// (P2-106: the Weighty rat runs where it faces, so a sideways goto ends facing sideways).
const approach = async (what, x, z, fn, simSec = 4) => {
  const t0 = S.clock().t;
  try {
    while (!fn()) {
      if (S.clock().t - t0 > simSec) throw new Error(`timeout waiting for ${what} after ${simSec} s of sim (rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} mode ${player().mode})`);
      const p = pos();
      D.input('sneak', true);
      move(x - p[0], z - p[2]);
      await S.frames(1);
    }
  } finally {
    stop();
    D.input('sneak', false);
  }
};

const stepRadii = (from, to) => events().slice(from, to).filter((e) => e.type === 'noise:emit' && e.data.kind === 'step').map((e) => e.data.radius);
const avg = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const modes = () => events().filter((e) => e.type === 'player:mode').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'test_course') return fail('region is not test_course');
  // P2-155: start from the same physics state on every run. The steps the scenario idled before this script are wall clock
  // and the idle rat still creeps 0.1 mm a step, which the can's tumble in step 4 turned into knock radii of 4.2 to 7.1 m
  // and, when the can rolled to the foot of the burlap strip, a missed climb.
  await S.freshStart('start', 0.5);
  const yaw = D.region('cameraInfo').yaw;
  FWD = [Math.sin(yaw), Math.cos(yaw)];
  RIGHT = [-Math.cos(yaw), Math.sin(yaw)];
  note('start');

  // ---- 1. Sneak, walk, sprint: noise radius rises, stamina drains.
  let e0 = events().length;
  await goto(0, 0.5, { sneak: true, tol: 0.06, settle: 0 });
  const sneakR = avg(stepRadii(e0, events().length));
  e0 = events().length;
  await goto(0, 1.0, { tol: 0.08, settle: 0 });
  const walkR = avg(stepRadii(e0, events().length));
  e0 = events().length;
  D.input('sprint', true);
  await goto(0, 2.45, { sprint: true, tol: 0.12, settle: 0 });
  const sprintR = avg(stepRadii(e0, events().length));
  const staminaAfter = player().stamina;
  D.input('sprint', false);
  note(`step radius sneak ${sneakR.toFixed(2)} walk ${walkR.toFixed(2)} sprint ${sprintR.toFixed(2)}, stamina ${staminaAfter.toFixed(2)}`);
  if (!(sneakR > 0 && sneakR < walkR && walkR < sprintR)) return fail(`noise radius should rise sneak < walk < sprint: ${sneakR} ${walkR} ${sprintR}`);
  if (!(staminaAfter < 0.95)) return fail(`sprint did not drain stamina (${staminaAfter})`);
  await until('cp_sprint', () => hasCp('cp_sprint'), 6);

  // ---- 2. Hop over the 6 cm book with a running jump.
  await goto(0, 2.5, { tol: 0.04 });
  const hopStart = modes().length;
  D.input('sprint', true);
  move(0, 1);
  // P2-057: speed builds up now (no instant gallop), so a tap from a standstill lands short of the book; hold the jump
  // (a full 0.5 m jump: 0.3 s of sim is past the 0.25 s full hold) and the air time carries the rat over it.
  await simPress('jump', 0.3);
  await until('landed past the book', () => player().mode === 'ground' && pos()[2] > 3.1, 6);
  if (!modes().slice(hopStart).some((m) => m === 'ground>air:jump')) return fail('the hop did not go through the jump mode');
  D.input('sprint', false);
  stop();
  await until('cp_hop', () => hasCp('cp_hop'), 4);
  note('hop ok');

  // ---- 3. Jump at the 22 cm crate, grab the ledge, mantle up.
  await goto(0, 3.42, { tol: 0.03 });
  // A 0.3 s run up at the crate, then a 0.06 s tap (a 0.2 m hop): both in sim time, so the hop is the same at any load
  // (a wall clock 60 ms press at time scale 2 became a bigger jump under load and cleared the ledge without a grab).
  move(0, 1);
  await simPress('jump', 0.06, 0.3);
  // The grab from the mode events, not the polled mode: with forward held the hang pulls up after 0.18 s of sim, which a
  // poll on a loaded page (long frames at time scale 2) can miss entirely.
  const grabFrom = modes().length;
  await until('hang', () => player().mode === 'hang' || modes().slice(grabFrom).some((m) => m.endsWith(':grab_ledge')), 3);
  await shot('course_hang');
  move(0, 1);
  await until('on top of the crate', () => player().mode === 'ground' && pos()[1] > 0.2, 6);
  stop();
  const m1 = modes();
  if (!m1.some((m) => m.endsWith('grab_ledge')) || !m1.some((m) => m.endsWith('pull_up'))) return fail(`ledge verbs missing: ${m1.join(' ')}`);
  await until('cp_ledge', () => hasCp('cp_ledge'), 4);
  note('ledge ok');

  // ---- 4. Push the can off the far edge (knock noise).
  e0 = events().length;
  await goto(0, 4.45, { tol: 0.1, timeout: 30 });
  await until('knock noise', () => events().slice(e0).some((e) => e.type === 'noise:emit' && e.data.kind === 'knock'), 12);
  const knock = events().slice(e0).find((e) => e.type === 'noise:emit' && e.data.kind === 'knock');
  note(`knock radius ${knock.data.radius.toFixed(2)} from ${knock.data.source}`);
  await until('back on the floor', () => player().mode === 'ground' && pos()[1] < 0.01, 8);
  stop();

  // ---- 5. Climb the burlap strip on the shelf, mantle, walk off the far end.
  await goto(0, 4.8, { tol: 0.02, slow: true });
  // Steer at the strip every frame until the climb starts (never open loop: a nudge from the can or the follow camera
  // would slide the rat along the shelf face past the 14 cm strip), then hold up the strip.
  await until('climb', () => {
    if (player().mode === 'climb') return true;
    const p = pos();
    move(0 - p[0], 5.05 - p[2]);
    return false;
  }, 6);
  move(0, 1);
  await S.waitSim(0.5);
  await shot('course_climb');
  await until('mantle over the top', () => player().mode === 'mantle', 12);
  await shot('course_mantle');
  await until('on the shelf', () => player().mode === 'ground' && pos()[1] > 0.55, 6);
  await until('cp_climb', () => hasCp('cp_climb'), 4);
  e0 = events().length;
  await goto(0, 5.85, { tol: 0.1, timeout: 16 });
  await until('down on the floor', () => player().mode === 'ground' && pos()[1] < 0.01, 8);
  stop();
  const landed = events().slice(e0).find((e) => e.type === 'noise:emit' && e.data.kind === 'land');
  if (!landed) return fail('no landing noise after dropping off the shelf');
  note(`climb ok, landing radius ${landed.data.radius.toFixed(2)}`);

  // ---- 6. Gnaw the rope: noise pulses, then the gate drops.
  await goto(0, 6.2, { tol: 0.03, slow: true });
  e0 = events().length;
  D.input('gnaw', true);
  await until('gnaw mode', () => player().mode === 'gnaw', 4);
  await shot('course_gnaw');
  await until('rope chewed through', () => events().some((e) => e.type === 'gnaw:done'), 16);
  D.input('gnaw', false);
  const pulses = events().slice(e0).filter((e) => e.type === 'noise:emit' && e.data.kind === 'gnaw').length;
  if (pulses < 3) return fail(`expected gnaw noise pulses, saw ${pulses}`);
  await until('gate open', () => D.region('courseState').gateOpen === true, 4);
  note(`gnaw ok, ${pulses} pulses`);
  await goto(0, 6.5, { tol: 0.06 });
  await until('cp_gnaw', () => hasCp('cp_gnaw'), 4);

  // ---- 7. Carry the bulky matchbox to the squeeze gap: refused. Drop it.
  await goto(0.3, 6.5, { tol: 0.03, slow: true });
  await approach('matchbox in reach', 0.3, 6.62, () => player().focus === 'matchbox', 4);
  await press('interact');
  await until('carrying the matchbox', () => player().carrying === 'matchbox' && player().carryingBulky === true, 4);
  // e0 before the walk (P2-090): the goto ends within 4 cm of the mouth (entry radius 0.1 m) still pushing, so the one
  // refusal event can fire during it; the game mutes repeats for 1 s, and a later push would walk the rat into the gap.
  e0 = events().length;
  await goto(0, 6.92, { tol: 0.03, slow: true });
  // Push only until the refusal arrives (P2-079: a fixed extra push wedged the rat in the 9 cm gap under load),
  // then back straight out of the gap before turning toward the drop spot.
  move(0, 1);
  await until('squeeze refused', () => events().slice(e0).some((e) => e.type === 'player:blocked' && e.data.verb === 'squeeze' && e.data.reason === 'bulky'), 6);
  stop();
  if (player().mode !== 'ground' || pos()[2] > 7.0) return fail(`bulky carry squeezed through (mode ${player().mode}, z ${pos()[2]})`);
  note(`bulky squeeze refused at z ${pos()[2].toFixed(3)}`);
  move(0, -1);
  await until('backed out of the gap', () => pos()[2] < 6.9, 6);
  stop();
  await goto(0.3, 6.65, { tol: 0.04 });
  await press('interact');
  await until('matchbox dropped', () => player().carrying === null, 4);

  // ---- 8. Squeeze through the 4.5 cm gap under the door.
  await goto(0, 6.9, { tol: 0.03, slow: true });
  move(0, 1);
  await until('squeeze', () => player().mode === 'squeeze', 6);
  await S.waitSim(0.5);
  await shot('course_squeeze');
  await until('through the gap', () => player().mode === 'ground' && pos()[2] > 7.25, 10);
  stop();
  await goto(0, 7.5, { tol: 0.08 });
  await until('cp_squeeze', () => hasCp('cp_squeeze'), 4);
  note('squeeze ok');

  // ---- 9. Carry the message capsule to the delivery spot (interact twice), with a squeak refused while the mouth is full.
  await goto(-0.2, 7.68, { tol: 0.03, slow: true });
  await until('capsule in reach', () => player().focus === 'capsule', 4);
  await press('interact');
  await until('carrying the capsule', () => player().carrying === 'capsule' && player().carryingBulky === false, 4);
  e0 = events().length;
  await press('squeak');
  await until('squeak refused with a full mouth', () => events().slice(e0).some((e) => e.type === 'player:blocked' && e.data.verb === 'squeak' && e.data.reason === 'mouth_full'), 3);
  let sawCarryPose = false;
  let shotCarry = false;
  await goto(0, 8.74, {
    tol: 0.05,
    timeout: 24,
    each: async () => {
      if (player().ratState !== 'carry') return;
      sawCarryPose = true;
      if (!shotCarry && pos()[2] > 8.0) {
        shotCarry = true;
        await shot('course_carry');
      }
    },
  });
  if (!sawCarryPose) return fail('the rat never showed the carry pose while carrying');
  await until('delivery spot in reach', () => player().focus === 'deliver_spot', 4);
  await press('interact');
  await until('delivered', () => events().some((e) => e.type === 'item:deliver'), 4);
  await until('cp_deliver', () => hasCp('cp_deliver'), 4);
  if (player().carrying !== null) return fail('still carrying after delivery');
  note('carry and deliver ok');

  // ---- 10. Squeak lure: one noise event, then the cooldown refuses the second.
  e0 = events().length;
  await press('squeak');
  await press('squeak');
  await S.waitSim(0.4);
  const squeaks = events().slice(e0).filter((e) => e.type === 'noise:emit' && e.data.kind === 'squeak');
  const refused = events().slice(e0).filter((e) => e.type === 'player:blocked' && e.data.verb === 'squeak' && e.data.reason === 'cooldown');
  if (squeaks.length !== 1 || !squeaks[0].data.lure || refused.length < 1) return fail(`squeak lure: ${squeaks.length} noise events, ${refused.length} cooldown refusals`);
  note(`squeak radius ${squeaks[0].data.radius}`);

  // ---- 11. Pull the lever, walk through the finish gate.
  await goto(0.4, 9.45, { tol: 0.03, slow: true });
  await until('lever in reach', () => player().focus === 'lever', 4);
  await press('interact');
  await until('lever pulled', () => D.region('courseState').leverPulled === true, 4);
  await until('finish gate open', () => D.region('courseState').finishOpen === true, 2);
  await S.waitSim(0.5);
  await goto(0, 10.2, { tol: 0.1 });
  await goto(0, 11.0, { tol: 0.1, timeout: 16 });
  await until('cp_finish', () => hasCp('cp_finish'), 4);
  await shot('course_finish');

  const order = ['cp_sprint', 'cp_hop', 'cp_ledge', 'cp_climb', 'cp_gate', 'cp_gnaw', 'cp_squeeze', 'cp_deliver', 'cp_lever', 'cp_finish'];
  const got = checkpoints();
  if (JSON.stringify(got) !== JSON.stringify(order)) return fail(`checkpoints out of order: ${got.join(',')}`);
  note('finish');
  return { ok: true, log, checkpoints: got };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  simRelease();
  for (const a of ['sprint', 'sneak', 'gnaw', 'jump', 'interact', 'squeak']) D.input(a, false);
  D.input('move', [0, 0]);
  D.timeScale(1);
}
