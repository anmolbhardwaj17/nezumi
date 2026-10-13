// M01 beat 4: the drip floods the wet pipe on a cycle, the pipe cannot be used while flooded, a fall sends the rat back to the
// last checkpoint (event fell) and the flood starts over. Page-side script; debug placement only sets the scene up.
// P2-066: the drain is 2.2 m wide and the pipe is a balance line: a sprint jump with a double jump from the bank comes down
// in the drain well short of the far bank (the old crossing is gone), the dry pipe is walked onto from the bank (balance
// mode), and the flooded pipe is no line (walking east drops into the drain).
// Timing (P2-122): every wait is sim time or a game condition with a timeout in sim seconds (window.__sim); shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const flood = () => D.region('flood');
const pos = () => D.state().player.pos;
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `flood ${JSON.stringify(flood())} pos ${JSON.stringify(pos())}` });
const wait = (sec) => S.waitSim(sec);
const shot = S.shot;
try {
  await D.startMission('M01');
  await until('player', () => D.state().player && D.state().player.grounded, 8);
  // Skip beats 1 to 3 (debug), then stand at the west end of the pipe. The checkpoint after the drawer exists now.
  for (const id of ['m01_move', 'm01_climb', 'm01_squeeze']) D.mission('complete', { id });
  await until('the pipe beat', () => D.mission('state').objective && D.mission('state').objective.id === 'm01_pipe', 5);
  if (D.mission('state').checkpoint !== 'cp_drawer') return fail(`expected checkpoint cp_drawer, got ${D.mission('state').checkpoint}`);
  const west = D.region('anchorPos', { name: 'a_bridge_west' });
  D.region('cameraPlace', { feet: [west[0], 0, west[2]], yaw: Math.PI / 2, pitch: 0.2 });
  await wait(0.6);
  note(`flood at the start of the beat: ${JSON.stringify(flood())}`);
  if (flood().blocked || flood().level > 0.2) return fail('the pipe must start dry and open');
  await shot('m01_flood_dry');
  D.setCamera('den.bridge');
  await wait(0.3);
  await shot('m01_flood_dry_side');
  // (a) The old crossing: a sprint along the middle room, a full jump at the bank's edge and the double jump near its top.
  // The drain is 2.2 m wide (a double jump long jump is 1.5 to 1.9 m): the rat comes down in it, short of the far bank.
  const DRAIN = { x0: 0.45, x1: 2.65 };
  const lineZ = -0.25;
  D.region('cameraPlace', { feet: [-0.62, 0, lineZ], yaw: Math.PI / 2, pitch: 0.2 });
  await wait(0.5);
  const camYaw = () => D.region('cameraYaw');
  const steer = (dx, dz) => {
    const len = Math.hypot(dx, dz) || 1;
    const yaw = camYaw();
    const fwd = [Math.sin(yaw), Math.cos(yaw)];
    const right = [-Math.cos(yaw), Math.sin(yaw)];
    D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
  };
  const ev0 = D.events().length;
  D.input('sprint', true);
  for (let i = 0; i < 600; i++) {
    const p = pos();
    if (p[0] >= DRAIN.x0 - 0.04) break;
    steer(1, (lineZ - p[2]) * 3);
    await S.frames(1);
  }
  const take = pos();
  await S.simPress('jump', 0.3);
  await S.simPress('jump', 0.25);
  // The double jump spent (state().player.airJumps 0 in the air after the second press).
  const spent = D.state().player.mode === 'air' && D.state().player.airJumps === 0;
  await shot('m01_flood_double_jump');
  let down = null;
  await until('the jump to come down in the drain', () => {
    const p = pos();
    if (!down && p[1] < -0.05) down = [...p];
    steer(1, (lineZ - p[2]) * 3);
    return D.events().slice(ev0).some((e) => e.type === 'fell') || (down && p[0] > DRAIN.x1);
  }, 6);
  D.input('move', [0, 0]);
  D.input('sprint', false);
  note(`sprint double jump from x ${take[0].toFixed(2)} (double jump spent: ${spent}), came down in the drain at x ${down ? down[0].toFixed(2) : '-'} (${down ? (down[0] - DRAIN.x0).toFixed(2) : '-'} m out of 2.2), fell ${D.events().slice(ev0).some((e) => e.type === 'fell')}`);
  if (!spent) return fail(`the double jump did not fire (mode ${D.state().player.mode}, air jumps left ${D.state().player.airJumps})`);
  if (!down || down[0] > DRAIN.x1 - 0.2) return fail(`a sprint double jump should come down in the drain, short of the far bank: ${JSON.stringify(down)}`);
  if (!D.events().slice(ev0).some((e) => e.type === 'fell')) return fail('the fall into the drain should send the rat back (event fell)');
  await wait(0.5);
  await shot('m01_flood_jump_short');

  // (b) Dry, the pipe is a balance line walked onto from the bank.
  D.region('cameraPlace', { feet: [west[0], 0, west[2]], yaw: Math.PI / 2, pitch: 0.2 });
  await wait(0.4);
  const ev1 = D.events().length;
  await until('the rat on the dry pipe', () => {
    const p = pos();
    steer(1, (west[2] - p[2]) * 3);
    return D.state().player.mode === 'balance' && p[0] > DRAIN.x0 + 0.1;
  }, 4);
  D.input('move', [0, 0]);
  note(`dry pipe: walked onto it from the bank (${D.events().slice(ev1).filter((e) => e.type === 'player:mode').map((e) => e.data.to).join('>')}) at x ${pos()[0].toFixed(2)}`);
  await wait(0.3);
  await shot('m01_flood_dry_balance');
  D.region('cameraPlace', { feet: [west[0], 0, west[2]], yaw: Math.PI / 2, pitch: 0.2 });
  await wait(0.3);

  // Wait for the water to come up (24 s fill at time scale 4 is about 6 s).
  D.timeScale(4);
  await until('the water to start rising', () => flood().level > 0.25, 80);
  D.timeScale(1);
  await wait(0.5);
  await shot('m01_flood_early');
  D.timeScale(4);
  await until('the water to rise', () => flood().level > 0.5, 80);
  D.timeScale(1);
  await wait(0.6);
  await shot('m01_flood_rising');
  D.timeScale(4);
  await until('the pipe to be blocked', () => flood().blocked, 80);
  D.timeScale(1);
  await wait(1.2);
  await shot('m01_flood_blocked');
  D.setCamera('den.bridge');
  await wait(0.3);
  await shot('m01_flood_blocked_side');
  D.region('cameraPlace', { feet: [west[0], 0, west[2]], yaw: Math.PI / 2, pitch: 0.2 });
  await wait(0.3);
  note(`blocked: ${JSON.stringify(flood())}`);

  // Walk east onto the (now gone) pipe: it is no line and no collider, so the rat walks off the bank into the drain and is
  // sent back with event fell.
  const ev2 = D.events().length;
  D.input('move', [0, 1]);
  await until('the fall', () => D.events().slice(ev2).some((e) => e.type === 'fell'), 8);
  D.input('move', [0, 0]);
  await wait(0.5);
  // cp_drawer restarts at the pipe's west foot (P2-133: a_bridge_west, facing the pipe), not at the drawer's mouth.
  const back = D.region('anchorPos', { name: 'a_bridge_west' });
  const p = pos();
  if (Math.hypot(p[0] - back[0], p[2] - back[2]) > 0.3 || p[1] < -0.05) return fail(`after the fall the rat should be at the checkpoint ${JSON.stringify(back)}, is at ${JSON.stringify(p)}`);
  if (flood().blocked || flood().level > 0.2) return fail(`the flood should start over after a fall: ${JSON.stringify(flood())}`);
  note(`fell, back at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}, flood ${JSON.stringify(flood())}`);
  await shot('m01_flood_after_fall');

  // The pipe works again (not blocked) and, once the beat is over, the flood is gone.
  D.mission('complete', { id: 'm01_pipe' });
  await wait(0.3);
  if (flood().level !== 0 || flood().blocked) return fail('the flood must be cleared when the pipe beat ends');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.timeScale(1);
}
