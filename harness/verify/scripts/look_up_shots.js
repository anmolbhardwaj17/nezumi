// Guards look up (P2-065, TECH.md "Stealth balance"). Page-side: the body of an async function. Region move_course.
// The cook is spawned on his spot at the look up station (region('aiSpawn'), setup like a respawn) and the rat stands on the
// 2.1 m steel shelf 1.0 m in front of him, in full light. Input only from there: the rat waits 3 s (his meter stays 0, the rat
// is over his 20 degree band), then makes a full jump on the shelf; the metal landing makes him look up.
//   lookup_before_shelf    from the rat's height on the shelf (beside and behind it), down at the cook: head level, before the jump
//   lookup_after_shelf     the same view 1.2 s after the landing: his face turned up at the rat
//   lookup_after_side      side view at chest height 2 m off: the head tilt in profile, the shelf and the rat above him
// Fails when his meter moves before the jump, or his drawn head is not 20 degrees or more up within 0.6 s of the landing.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const DT = 1 / 60;
const cook = () => D.region('aiState', { id: 'cook' })[0];
try {
  D.region('aiRemove', { id: 'cook' });
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'cook_spot', route: [] } })) return fail('could not spawn the cook');
  if (!D.respawn('s_look_up')) return fail('no anchor s_look_up');
  await S.waitSim(0.5);
  const c0 = cook();
  const light = D.region('lightAt');
  note(`light ${light}; cook meter ${c0.meter} blind ${c0.blind} band ${JSON.stringify(c0.band)} head ${c0.headPitch}`);
  const p0 = c0.pos;
  const rat = D.state().player.pos;
  // On the shelf at the rat's eye height, 0.35 m to its side and 0.25 m behind it, looking down at the cook's face.
  const SHELF = { pos: [rat[0] + 0.35, rat[1] + 0.2, rat[2] + 0.25], target: [p0[0], p0[1] + 1.45, p0[2]] };
  D.setCamera(SHELF);
  const t0 = D.region('simHold').t;
  let meterMax = 0;
  await S.until('3 s on the shelf', () => {
    meterMax = Math.max(meterMax, cook().meter);
    return D.region('simHold').t >= t0 + 3;
  }, 6);
  if (meterMax > 0) return fail(`his meter moved to ${meterMax} with the rat on the shelf before any noise`);
  await S.frames(4);
  await S.shot('lookup_before_shelf');
  D.region('moveMetrics', { start: true });
  D.input('jump', true);
  await S.waitSim(0.3);
  D.input('jump', false);
  let upAt = null;
  await S.until('the landing and the look up', () => {
    const c = cook();
    if (upAt === null && c.headPitch >= 20 && c.band.up >= 70) upAt = D.region('simHold').t;
    return upAt !== null;
  }, 3);
  const m = D.region('moveMetrics', { stop: true });
  const land = m.noises.find((e) => e.kind === 'land');
  if (!land) return fail('no landing noise on the shelf');
  note(`landing ${land.radius.toFixed(2)} m on ${land.surface} at ${land.t.toFixed(3)}; looked up at ${upAt.toFixed(3)} (+${(upAt - land.t).toFixed(3)} s)`);
  if (upAt - land.t > 0.6 + 1e-6) return fail(`he looked up ${(upAt - land.t).toFixed(2)} s after the landing (limit 0.6)`);
  await S.waitSim(1.2);
  const c1 = cook();
  note(`after: state ${c1.state} meter ${c1.meter} head ${c1.headPitch} band ${JSON.stringify(c1.band)} blind ${c1.blind}`);
  await S.shot('lookup_after_shelf');
  // From his side, 2 m off at chest height: the head tilt in profile, the shelf edge and the rat above him.
  const p = c1.pos;
  D.setCamera({ pos: [p[0] - 2.0, 1.25, p[2] + 0.45], target: [p[0], 1.55, p[2] + 0.45] });
  await S.frames(4);
  await S.shot('lookup_after_side');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('jump', false);
}
