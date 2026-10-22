// P4-019 (M30 phase 3): the rooftops' giant neon sign. Page-side script (async function body), rooftops at night in heavy rain.
// The rat stands on the sign's top by the back stay's clamp (neon_sign); Shiro (the moving cat, held still) stands in the
// catwalk's sign bay below. Real input only for the gnaw: gnaw held until the stay parts (2.5 s, the CCTV cable rule), then the
// sign swings south onto its safety chain. Quotes: the gnaw time, the sign:tilt event (angle, trapped zone), the mission events
// sign_cut and sign_tilt, the rest angle, and the trapped test of a cat sized box (0.45 x 0.3 x 0.22 m) on the bay and of
// Shiro's own spot. FAILS when the gnaw takes under 2.3 or over 3.2 s, sign:tilt does not fire once, the angle is outside 25 to
// 35 degrees, or the cat sized box is not inside the trapped zone under the sign. Shots neon_sign_before, neon_sign_after
// (the same fixed pose: the sign and the bay from the catwalk's west part), neon_sign_after_close.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const until = (what, fn, simSec = 10) => S.until(what, fn, simSec);
const r2 = (n) => Math.round(n * 100) / 100;
const BAY = [35.6, 2.6, 1.78];
const POSE = { pos: [32.1, 3.55, -0.35], target: [35.6, 3.25, 2.1] };
const CLOSE = { pos: [34.0, 3.05, 0.75], target: [35.7, 2.95, 1.95] };
const still = async (name, pose) => {
  D.setCamera(pose);
  await S.frames(2);
  await S.shot(name);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  if (D.state().region !== 'rooftops') return fail('region is not rooftops');
  for (const id of ['crow_a', 'crow_b']) D.region('crows', { op: 'remove', id });
  const before = D.region('rooftopsNeon');
  if (!before || before.cut || before.poseDeg !== 0) return fail(`the sign is not upright at the start: ${JSON.stringify(before)}`);
  // Shiro in the bay (held still), the rat on the sign's top by the clamp.
  const cat = D.region('catSpawn', { id: 'shiro_bay', look: 'shiro', at: BAY, yaw: Math.PI / 2 });
  if (!cat) return fail('Shiro did not spawn in the bay');
  D.region('catHold', { on: true });
  if (!D.respawn('neon_sign')) return fail('no neon_sign anchor');
  await S.waitSim(0.8);
  const p0 = D.state().player.pos;
  note(`the rat on the sign's top at ${JSON.stringify(p0.map(r2))}, Shiro at ${JSON.stringify(BAY)}`);
  await still('neon_sign_before', POSE);
  D.region('cameraPlace', { yaw: 0 });
  await S.frames(2);
  // Gnaw the stay's clamp.
  const ev0 = D.events().length;
  const tG = S.clock().t;
  D.input('gnaw', true);
  await until('the stay parts (sign_cut)', () => D.region('rooftopsNeon').cut === true, 6);
  const tCut = S.clock().t;
  D.input('gnaw', false);
  await until('the sign is down (sign:tilt)', () => D.region('rooftopsNeon').down === true, 4);
  await S.waitSim(1.5);
  const evs = D.events().slice(ev0);
  const tilts = evs.filter((e) => e.type === 'sign:tilt');
  const missions = evs.filter((e) => e.type === 'mission:event').map((e) => e.data.type);
  const gnawEv = evs.filter((e) => e.type.startsWith('gnaw:')).map((e) => `${e.type}${e.data && e.data.id ? ` ${e.data.id}` : ''}`);
  const info = D.region('rooftopsNeon');
  const box = { min: [BAY[0] - 0.225, BAY[1], BAY[2] - 0.11], max: [BAY[0] + 0.225, BAY[1] + 0.3, BAY[2] + 0.11] };
  const trap = D.region('rooftopsTrap', { box });
  const shiro = D.region('catWalker') || D.region('catState') || null;
  note(`gnaw ${r2(tCut - tG)} s (${gnawEv.join(', ')}), mission events ${missions.join(', ')}`);
  note(`sign:tilt ${JSON.stringify(tilts.map((e) => e.data))}`);
  note(`at rest ${info.poseDeg} degrees (target ${info.angleDeg}), top ${JSON.stringify(info.top)}`);
  note(`cat sized box ${JSON.stringify(box)}: trapped ${trap && trap.trapped} in zone ${JSON.stringify(trap && trap.zone)}`);
  note(`the rat after the fall at ${JSON.stringify(D.state().player.pos.map(r2))} mode ${D.state().player.mode}, knocked out ${D.state().player.knockedOut}`);
  if (tCut - tG < 2.3 || tCut - tG > 3.2) return fail(`the stay took ${r2(tCut - tG)} s to gnaw (want about 2.5)`);
  if (tilts.length !== 1) return fail(`sign:tilt fired ${tilts.length} times`);
  const ang = tilts[0].data.angle;
  if (ang < 25 || ang > 35) return fail(`sign:tilt angle ${ang}`);
  if (info.poseDeg < 25 || info.poseDeg > 35) return fail(`the sign rests at ${info.poseDeg} degrees`);
  if (!missions.includes('sign_cut') || !missions.includes('sign_tilt')) return fail(`mission events ${missions.join(', ')}`);
  if (!trap || trap.trapped !== true) return fail(`the cat sized box is not trapped: ${JSON.stringify(trap)}`);
  await still('neon_sign_after', POSE);
  await still('neon_sign_after_close', CLOSE);
  return { ok: true, log, summary: { gnawSec: r2(tCut - tG), tilt: tilts[0].data, restDeg: info.poseDeg, trap, shiro: shiro && JSON.stringify(shiro).slice(0, 200) } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('gnaw', false);
  D.input('move', [0, 0]);
}
