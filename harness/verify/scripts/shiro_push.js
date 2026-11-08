// P6-060 Shiro's body is solid to Haru (he has no collider), on the roof of the fight. Haru walks into him on real input from four sides, and at a gallop:
// his feet never come inside the body capsule (`SHIRO_BOSS.solid`). Then Shiro walks at a rat with his back to a drop and to a wall: the push stops at the rim and at the wall.
// Also: the pin still lands on Haru with the push on, and the fight strip fits the fight (no combo text; phase 1's bite row, phase 2's gnaw hint).
// The gap's two ends and a plain point of it: Shiro walks or runs at a still rat, who stays on the roof.
// FAILS a rat inside the body, no push, a rat off the roof or in the parapet, or a strip row that does not fit. Shots shiro_push_*, shiro_strip_p1, shiro_strip_p2.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const G = (a) => D.region('shiroBoss', a);
const now = () => S.clock().t;
const feet = () => D.state().player.pos;
const SOLID = { tail: 0.15, front: 0.2, r: 0.085, haruR: 0.035 };
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const r3 = (v) => Math.round(v * 1000) / 1000;

D.input('move', [0, 0]);
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('aiCones', { on: false });
D.region('gusts', { debris: false });
const calm = () => D.region('gusts', { clock: 0 });

const stickFor = (dx, dz, mag) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
/** His spine to Haru's feet, flat (m): 0.12 is on the skin (his flank 0.085 + Haru 0.035). */
function spineDist(c) {
  const p = feet();
  const fx = Math.sin(c.yaw);
  const fz = Math.cos(c.yaw);
  const ax = c.at[0] - fx * SOLID.tail;
  const az = c.at[2] - fz * SOLID.tail;
  const len = SOLID.tail + SOLID.front;
  const k = Math.max(0, Math.min(len, (p[0] - ax) * fx + (p[2] - az) * fz));
  return Math.hypot(p[0] - (ax + fx * k), p[2] - (az + fz * k));
}
const placeHaru = async (at, yaw) => {
  D.region('cameraPlace', { feet: at, yaw, pitch: 0.3 });
  await S.waitSim(0.25);
  D.region('cameraPlace', {});
};
const standShiro = async (at, yaw) => {
  G({ op: 'pose', pose: 'idle', at, yaw, t: 0 });
  await S.frames(2);
};

G({ op: 'spawn', at: [7, 0, 4], yaw: EAST, fight: true });
const W = 0.8;
// Open roof, nothing near: a straight walk from `from`, the stick at the body's far side, for 1.5 s.
const body = { at: [7, 0, 4], yaw: EAST };
const pushes = () => D.region('shiroFight')?.pushes ?? 0;
for (const [name, from, mag, sec] of [
  ['flank_n', [7.05, 0, 4.4], W, 1.5],
  ['flank_s', [6.95, 0, 3.6], W, 1.5],
  ['nose', [7.5, 0, 4], W, 1.5],
  ['haunch', [6.5, 0, 4], W, 1.5],
  ['gallop', [7.05, 0, 5.4], 1, 1.0],
]) {
  calm();
  await standShiro(body.at, body.yaw);
  await placeHaru(from, Math.atan2(body.at[0] - from[0], body.at[2] - from[2]));
  D.input('sprint', name === 'gallop');
  const p0 = pushes();
  let min = Infinity;
  const t0 = now();
  while (now() - t0 < sec) {
    const p = feet();
    D.input('move', stickFor(body.at[0] - p[0], body.at[2] - p[2], mag));
    await S.frames(1);
    min = Math.min(min, spineDist(body));
  }
  D.input('move', [0, 0]);
  D.input('sprint', false);
  const n = pushes() - p0;
  note(`${name}: closest ${r3(min)} m to the spine (the skin is at 0.12), ${n} pushes, Haru at ${JSON.stringify(feet().map(r3))}`);
  if (n < 1) return fail(`${name}: Haru never touched him`);
  if (min < SOLID.r + SOLID.haruR - 0.012) return fail(`${name}: Haru is ${r3(min)} m from his spine: inside the body`);
  if (name === 'flank_n') await S.shot('shiro_push_flank');
  if (name === 'nose') await S.shot('shiro_push_nose');
}
const fell = () => D.events().filter((e) => e.t > tEdge && (e.type === 'player:blown_off' || e.type === 'player:knockout')).map((e) => e.type);

// The rim: Haru at the lip of the gap, Shiro walks at him from the roof. The push may not take him over it.
calm();
const tEdge = now();
await standShiro([19.1, 0, 1.65], EAST);
await placeHaru([19.9, 0, 1.65], EAST);
G({ op: 'thaw' });
G({ op: 'move', act: 'walk', to: [19.75, 0, 1.65] });
{
  const p0 = pushes();
  const t0 = now();
  let maxX = 0;
  while (now() - t0 < 1.6) {
    await S.frames(1);
    maxX = Math.max(maxX, feet()[0]);
  }
  await S.shot('shiro_push_rim');
  const p = feet();
  note(`the rim: Haru from x 19.9, most ${r3(maxX)}, at ${JSON.stringify(p.map(r3))} (${D.state().player.mode}), Shiro ${JSON.stringify(G({}).pos)}, ${pushes() - p0} pushes, ${JSON.stringify(fell())}`);
  if (pushes() - p0 < 1) return fail('at the rim he never met Haru');
  if (maxX > 20.0 || p[1] < -0.05 || D.state().player.mode !== 'ground' || fell().length) return fail(`pushed off the roof: ${JSON.stringify(p)}`);
}

// The gap's ends, where the lip meets the parapet stub (z 0.8 and z 3.6), and a plain point of it. Shiro walks or runs at a still rat, head on and on a slant.
// With no input Haru stays on the roof: x at most 20, y at least -0.05, no knock out. This failed before his walker's cylinder came out: Rapier's character
// controller rides a moving kinematic body, so the cylinder carried him past the rim with the push at 0 (9.6 m fall at both ends, 1 to 3 cm past x 20 elsewhere).
{
  const missed = [];
  for (const [name, z, ang, act] of [
    ['south_end', 0.9, 0, 'walk'],
    ['south_end_slant_s', 0.9, -30, 'walk'],
    ['south_end_slant_n', 0.9, 30, 'walk'],
    ['south_end_run', 0.9, 0, 'run'],
    ['north_end', 3.5, 0, 'walk'],
    ['north_end_slant_s', 3.5, -30, 'walk'],
    ['north_end_slant_n', 3.5, 30, 'walk'],
    ['north_end_run', 3.5, 0, 'run'],
    ['middle', 2.2, 0, 'walk'],
    ['middle_slant', 2.2, -30, 'walk'],
  ]) {
    calm();
    const a = (ang * Math.PI) / 180;
    const haru = [19.85, 0, z];
    const dist = act === 'run' ? 2.0 : 1.2;
    const from = [haru[0] - dist * Math.cos(a), 0, haru[2] + dist * Math.sin(a)];
    const to = [haru[0] - 0.02, 0, haru[2]];
    const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
    await standShiro(from, yaw);
    await placeHaru(haru, yaw);
    const t0 = now();
    const p0 = pushes();
    G({ op: 'thaw' });
    G({ op: 'move', act, to });
    let maxX = 0;
    let minY = 9;
    while (now() - t0 < 2.4) {
      await S.frames(1);
      const p = feet();
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
    }
    const out = D.events().filter((e) => e.t > t0 && (e.type === 'player:blown_off' || e.type === 'player:knockout')).map((e) => e.type);
    const p = feet();
    const bad = maxX > 20 || minY < -0.05 || out.length > 0 || D.state().player.mode !== 'ground';
    note(`${name}: Haru from [19.85, 0, ${z}], most x ${r3(maxX)}, least y ${r3(minY)}, at ${JSON.stringify(p.map(r3))} (${D.state().player.mode}), Shiro ${JSON.stringify(G({}).pos.map(r3))}, ${pushes() - p0} pushes, ${JSON.stringify(out)}${bad ? ' FAILED' : ''}`);
    if (pushes() - p0 < 1) missed.push(`${name}: he never met Haru`);
    if (bad) missed.push(`${name}: x ${r3(maxX)}, y ${r3(minY)}, ${JSON.stringify(out)}`);
    if (name === 'south_end') await S.shot('shiro_push_gap_end');
    if (minY < -0.05) await S.waitSim(4); // Back from the knock out before the next case.
    else if (name === 'south_end' || name === 'north_end') {
      // The rim and the stub beat the body, so he ends up in the notch between them and Shiro: the player can still walk him out, west along the stub.
      const x0 = feet()[0];
      const t1 = now();
      while (now() - t1 < 1.2) {
        D.input('move', stickFor(-1, 0, W));
        await S.frames(1);
      }
      D.input('move', [0, 0]);
      const walked = x0 - feet()[0];
      note(`${name}: walked out ${r3(walked)} m west along the stub, to ${JSON.stringify(feet().map(r3))}`);
      if (walked < 0.4) missed.push(`${name}: he could not walk out (${r3(walked)} m)`);
    }
  }
  if (missed.length) return fail(`pushed off the gap: ${missed.join('; ')}`);
}

// A wall: Haru against the east parapet, Shiro walks at him: the push stops at the wall, he stays on the floor.
calm();
await standShiro([18.9, 0, 6.5], EAST);
await placeHaru([19.74, 0, 6.5], EAST);
G({ op: 'thaw' });
G({ op: 'move', act: 'walk', to: [19.6, 0, 6.5] });
{
  const p0 = pushes();
  const x0 = feet()[0];
  const t0 = now();
  let maxX = 0;
  while (now() - t0 < 1.6) {
    await S.frames(1);
    maxX = Math.max(maxX, feet()[0]);
  }
  await S.shot('shiro_push_wall');
  const p = feet();
  note(`the wall: Haru from x ${r3(x0)}, most ${r3(maxX)}, at ${JSON.stringify(p.map(r3))}, Shiro ${JSON.stringify(G({}).pos)}, ${pushes() - p0} pushes`);
  if (pushes() - p0 < 1) return fail('at the wall he never met Haru');
  // The parapet's inner face is at x 19.8, Haru's radius about 3 cm.
  if (maxX > 19.8 - 0.02 || Math.abs(p[1]) > 0.05) return fail(`pushed into the parapet: x ${maxX}, y ${p[1]}`);
}
G({ op: 'pose', pose: 'idle', at: body.at, yaw: body.yaw, t: 0 });

// The pin lands on a rat under his paw: the push is off while he holds him.
await placeHaru([7.25, 0, 4.1], EAST);
G({ op: 'thaw' });
{
  const before = feet();
  const r = G({ op: 'pin' });
  const moved = [];
  const t0 = now();
  const p0 = pushes();
  while (now() - t0 < 1.0) {
    await S.frames(1);
    moved.push(Math.hypot(feet()[0] - before[0], feet()[2] - before[2]));
  }
  note(`the pin: landed ${r.landed}, Haru moved at most ${r3(Math.max(...moved))} m, ${pushes() - p0} pushes in it`);
  if (!r.landed) return fail('the pin did not land');
  if (pushes() - p0 > 0) return fail('the push moved a pinned rat');
}
await S.waitSim(1.2);

// The strip in his fight.
const strip = () => (D.ui('state').hud.fight || {}).strip;
G({ op: 'remove' });
D.region('kurosawa', { op: 'reset' });
await S.freshStart('start', 0.3);
D.region('health', { refill: true });
G({ op: 'spawn', at: [13.9, 0, 13.0], yaw: -0.7, fight: true });
G({ op: 'brain', phase: 1, placeHaru: true, seed: 1 });
await S.until('the strip', () => strip(), 3);
await S.waitSim(0.3);
const s1 = strip();
note(`phase 1 strip: ${JSON.stringify(s1.rows.map((r) => [r.id, r.label, r.sub]))}`);
await S.shot('shiro_strip_p1');
const row1 = (id) => s1.rows.find((r) => r.id === id);
if (s1.rows.some((r) => /three times|combo|flashes red/.test(r.sub))) return fail('a strip row talks of a combo or a red flash');
if (!row1('bite') || !/tail/.test(row1('bite').label)) return fail('no bite his tail row');
if (row1('lunge')) return fail('a lunge row in his fight');
G({ op: 'brain', phase: 2, placeHaru: true, seed: 1 });
await S.until('the phase 2 strip', () => strip() && strip().rows.some((r) => /bolts/.test(r.label)), 3);
await S.waitSim(0.3);
const s2 = strip();
note(`phase 2 strip: ${JSON.stringify(s2.rows.map((r) => [r.id, r.label, r.sub]))}`);
await S.shot('shiro_strip_p2');
if (s2.rows.some((r) => r.id === 'bite' || r.id === 'lunge')) return fail('bite or lunge row in phase 2: nothing to bite');
G({ op: 'brain', on: false });
return { ok: true, log };
