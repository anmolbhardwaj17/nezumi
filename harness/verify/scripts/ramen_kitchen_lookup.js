// P2-067: a loud landing on kitchen route 1's steel makes the night cook look up (TECH.md "Stealth balance": a heard noise
// 1.0 m or more above his feet). Page-side: the body of an async function. Region ramen_kitchen, night, rain.
// Setup (like a respawn): the cook is spawned standing at his M02 east stop (`cook_e`, in front of the range, facing east, his
// back to the stove) and the rat is put on the range's steel back shelf behind the stock pots (`stove_back`, 1.27 m, 1.4 m
// behind him). Input only from there:
//   1 the rat waits 3 s: his meter stays 0 (the rat is behind him);
//   2 a careful hop (a tap, sneak held: a soft landing, 0.8 m of noise on steel): he hears nothing, no look up;
//   3 a careless full jump in place (0.5 m up, no sneak: 2.1 m of noise on steel, 1.27 m over his feet): he turns and looks up
//     within 0.6 s of the landing (head 20 degrees or more up, band open to 70 above).
// Shots: rk_lookup_before (follow camera, the rat on the shelf, the cook below with his back to it), rk_lookup_after (follow
// camera 1.2 s after the landing), rk_lookup_face (from beside the rat at its height, down at his face turned up at it),
// rk_lookup_side (profile at chest height: the head tilt, the shelf and the rat above him). Fails when his meter moves before
// the jump, he looks up at the careful hop, or he does not look up within 0.6 s of the loud landing.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const cook = () => D.region('aiState', { id: 'cook' })[0];
const fmt = (p) => JSON.stringify(p.map((n) => +n.toFixed(3)));
const desc = (c) => `state ${c.state} meter ${(+c.meter).toFixed(2)} lookUp ${c.lookUp ? c.lookUp.left.toFixed(2) : 'none'} head ${(+c.headPitch).toFixed(1)} band ${JSON.stringify(c.band)} yaw ${(+c.yaw).toFixed(2)}`;
const lookingUp = (c) => c.headPitch >= 20 && c.band.up >= 70;
const landNoises = (i0) => D.events().slice(i0).filter((e) => e.type === 'noise:emit' && e.data.kind === 'land');
try {
  D.region('aiRemove', { id: 'cook' });
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'cook_e', route: [] } })) return fail('could not spawn the cook');
  if (!D.respawn('stove_back')) return fail('no anchor stove_back');
  await S.waitSim(0.8);
  const rat0 = D.state().player.pos;
  if (Math.abs(rat0[1] - 1.27) > 0.03 || D.state().player.mode !== 'ground') return fail(`the rat is not standing on the back shelf: ${fmt(rat0)} ${D.state().player.mode}`);
  const c0 = cook();
  note(`rat ${fmt(rat0)} light ${D.region('lightAt')}; cook at ${fmt(c0.pos)} ${desc(c0)}`);

  // 1. Three seconds on the shelf behind him.
  let meterMax = 0;
  const t0 = S.clock().t;
  await S.until('3 s on the shelf', () => {
    meterMax = Math.max(meterMax, cook().meter);
    return S.clock().t >= t0 + 3;
  }, 6);
  if (meterMax > 0) return fail(`his meter moved to ${meterMax} with the rat still on the shelf behind him`);
  await S.shot('rk_lookup_before');

  // 2. The careful hop: sneak held, a tap.
  D.input('sneak', true);
  const e1 = D.events().length;
  await S.simPress('jump', 0.06);
  await S.until('the hop to land', () => D.state().player.mode === 'ground' && D.state().player.grounded && S.clock().t > t0 + 3.3, 2);
  let upCareful = false;
  const t1 = S.clock().t;
  await S.until('1.2 s after the careful hop', () => {
    if (lookingUp(cook())) upCareful = true;
    return S.clock().t >= t1 + 1.2;
  }, 3);
  D.input('sneak', false);
  const soft = landNoises(e1).map((e) => `${e.data.surface} ${(+e.data.radius).toFixed(2)} m`);
  note(`careful hop: landing ${soft.join(', ') || 'none'}; cook ${desc(cook())}`);
  if (upCareful) return fail(`he looked up at the careful hop (${soft.join(', ')})`);
  await S.waitSim(0.6);

  // 3. The careless full jump in place.
  const e2 = D.events().length;
  D.input('jump', true);
  await S.waitSim(0.3);
  D.input('jump', false);
  let landT = null;
  let upAt = null;
  await S.until('the landing and the look up', () => {
    const land = landNoises(e2)[0];
    if (land && landT === null) landT = S.clock().t;
    if (landT !== null && upAt === null && lookingUp(cook())) upAt = S.clock().t;
    return upAt !== null || (landT !== null && S.clock().t > landT + 2);
  }, 4);
  const land = landNoises(e2)[0];
  if (!land) return fail('no landing noise from the full jump on the shelf');
  const ratNow = D.state().player.pos;
  const cNow = cook();
  const dist = Math.hypot(ratNow[0] - cNow.pos[0], ratNow[2] - cNow.pos[2]);
  note(`loud landing: ${land.data.surface} ${(+land.data.radius).toFixed(2)} m at y ${(+land.data.pos[1]).toFixed(2)}, ${dist.toFixed(2)} m from his feet (level), ${(land.data.pos[1] - cNow.pos[1]).toFixed(2)} m over them`);
  if (land.data.surface !== 'metal') return fail(`the landing on the back shelf was not on steel: ${land.data.surface}`);
  if (upAt === null) return fail(`he did not look up after the loud landing: ${desc(cook())}`);
  // Both times are the sim clock of the frame the script saw them (one step per frame in lockstep at scale 1).
  const lag = upAt - landT;
  note(`he looked up ${lag.toFixed(3)} s after the landing: ${desc(cook())}`);
  if (lag > 0.6 + 1e-6) return fail(`he looked up ${lag.toFixed(2)} s after the landing (limit 0.6)`);
  await S.waitSim(1.2);
  const c1 = cook();
  note(`1.2 s later: ${desc(c1)}`);
  await S.shot('rk_lookup_after');
  // From beside the rat at its height (0.3 m east along the shelf, 0.2 m out), down at the cook's face.
  const rat = D.state().player.pos;
  D.setCamera({ pos: [rat[0] + 0.35, rat[1] + 0.16, rat[2] + 0.22], target: [c1.pos[0], c1.pos[1] + 1.5, c1.pos[2]] });
  await S.frames(4);
  await S.shot('rk_lookup_face');
  // His profile from the west at chest height, 1.8 m off: the head tilted up at the shelf and the rat over it.
  D.setCamera({ pos: [c1.pos[0] - 1.6, 1.3, c1.pos[2] - 0.55], target: [c1.pos[0] - 0.2, 1.4, c1.pos[2] - 0.75] });
  await S.frames(4);
  await S.shot('rk_lookup_side');
  return { ok: true, log, cook: { before: desc(c0), after: desc(c1) }, lagS: +lag.toFixed(3) };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('jump', false);
  D.input('sneak', false);
}
