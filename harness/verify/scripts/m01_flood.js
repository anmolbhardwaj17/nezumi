// M01 beat 4: the drip floods the wet pipe on a cycle, the pipe cannot be used while flooded, a fall sends the rat back to the
// last checkpoint (event fell) and the flood starts over. Page-side script; debug placement only sets the scene up.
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
  // Control: while it is dry the pipe is a 6 cm wall for a walking rat (autostep is 2 cm), so walking east stops against it.
  D.timeScale(2);
  D.input('move', [0, 1]);
  await wait(3); // 1.5 s at time scale 2
  D.input('move', [0, 0]);
  D.timeScale(1);
  const stuck = pos();
  note(`dry pipe, walked east: x ${stuck[0].toFixed(2)} y ${stuck[1].toFixed(2)}`);
  if (stuck[0] > 0.34 || stuck[1] < -0.02 || D.events().some((e) => e.type === 'fell')) return fail(`a walking rat should stop at the dry pipe, got ${JSON.stringify(stuck)}`);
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

  // Walk east into the (now gone) pipe: it is not there, so the rat walks off the bank into the trench and is sent back with event fell.
  D.input('move', [0, 1]);
  await until('the fall', () => D.events().some((e) => e.type === 'fell'), 8);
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
