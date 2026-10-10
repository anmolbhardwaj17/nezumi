// Squeak and interact on a balance line (P2-158). Page side: the body of an async function, run in move_course.
// The rat starts on the wire (`on_wire`, a respawn there is balancing) and walks along it with real input until the brass
// bell beside the wire's far end (layout.ts WIRE_BELL) is the interact focus, still on the wire. Then it squeaks and
// rings the bell. FAILS unless: the focus is the bell while mode is balance; the squeak press emits a player `squeak`
// noise on the wire's surface (metal) and starts the squeak cooldown; the interact press emits interact:use for
// wire_bell and an interact noise, and the bell counts the ring (courseInfo.bellRings); the rat stays on the wire
// (mode balance, no balance_off) through both. Shots: balance_verbs_follow (game camera, ringing) and
// balance_verbs_side (a side camera on the bell). Input only through debug.input; the setup is a respawn.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const player = () => D.state().player;
const press = async (action) => {
  D.input(action, true);
  await S.waitSim(4 / 60);
  D.input(action, false);
  await S.waitSim(4 / 60);
};
try {
  await S.until('the rat on the ground', () => player() && player().grounded, 10);
  D.respawn('on_wire');
  await S.waitSim(0.6);
  if (player().mode !== 'balance') problems.push(`respawned on the wire in mode ${player().mode}, not balance`);
  const e0 = D.events().length;
  // Walk along the wire until the bell is in reach (the wire is 4 m; the bell is beside its last 15 cm).
  D.input('move', [0, 1]);
  await S.until('the bell in reach on the wire', () => player().focus === 'wire_bell' || player().mode !== 'balance', 12);
  D.input('move', [0, 0]);
  await S.waitSim(0.4);
  const at = player();
  log.push(`stopped at x ${at.pos[0].toFixed(3)} mode ${at.mode} focus ${at.focus}`);
  if (at.mode !== 'balance') problems.push(`left the wire before the bell was in reach (mode ${at.mode})`);
  if (at.focus !== 'wire_bell') problems.push(`the bell is not the focus on the wire (focus ${at.focus})`);

  // Squeak on the wire.
  const e1 = D.events().length;
  await press('squeak');
  const sq = D.events().slice(e1).filter((e) => e.type === 'noise:emit' && e.data?.kind === 'squeak' && e.data?.source === 'player');
  const cd = player().squeakCooldown;
  log.push(`squeak: ${sq.length} noise (radius ${sq[0]?.data?.radius}, surface ${sq[0]?.data?.surface}), cooldown ${cd}, mode ${player().mode}`);
  if (sq.length !== 1) problems.push(`a squeak on the wire made ${sq.length} squeak noises (want 1)`);
  else if (sq[0].data.surface !== 'metal') problems.push(`the squeak noise sounds on ${sq[0].data.surface}, not the wire's metal`);
  if (!(cd > 0)) problems.push('the squeak cooldown did not start on the wire');

  // Ring the bell from the wire.
  const e2 = D.events().length;
  const rings0 = D.region('courseInfo').bellRings;
  D.input('interact', true);
  await S.waitSim(4 / 60);
  D.input('interact', false);
  await S.waitSim(0.12);
  await S.shot('balance_verbs_follow');
  const ev2 = D.events().slice(e2);
  const use = ev2.filter((e) => e.type === 'interact:use' && e.data?.id === 'wire_bell');
  const inoise = ev2.filter((e) => e.type === 'noise:emit' && e.data?.kind === 'interact' && e.data?.source === 'player');
  const rings = D.region('courseInfo').bellRings - rings0;
  log.push(`interact: ${use.length} use, ${inoise.length} noise, bell rings ${rings}, mode ${player().mode}`);
  if (use.length !== 1) problems.push(`interact on the wire gave ${use.length} interact:use for wire_bell (want 1)`);
  if (inoise.length < 1) problems.push('interact on the wire made no interact noise');
  if (rings !== 1) problems.push(`the bell counted ${rings} rings (want 1)`);

  const off = D.events().slice(e0).filter((e) => e.type === 'player:mode' && e.data?.from === 'balance');
  if (off.length) problems.push(`left the wire during the test: ${off.map((e) => e.data.reason).join(', ')}`);
  if (player().mode !== 'balance') problems.push(`mode ${player().mode} after the squeak and the ring, not balance`);

  // A side still of the rat at the bell (the bell still swinging).
  const p = player().pos;
  D.setCamera({ pos: [p[0] + 0.05, p[1] + 0.08, p[2] - 0.45], target: [p[0] + 0.05, p[1] + 0.03, p[2] + 0.02] });
  await S.waitSim(0.05);
  await S.shot('balance_verbs_side');
} catch (e) {
  problems.push(String(e && e.message ? e.message : e));
}
D.input('move', [0, 0]);
return { ok: problems.length === 0, reason: problems.join('; ') || undefined, log };
