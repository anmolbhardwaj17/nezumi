// P2B-010 colour grade. Page-side: the body of an async function.
// Medium (scenario grade_blend):
//   1. The den to kitchen connector (a pass trip): the kitchen's LUT is built ahead by the build hook (no LUT built late),
//      and the hand over to the kitchen cross-fades the grade over 1.2 s: shots grade_blend_0, grade_blend_06 and
//      grade_blend_12 at 0, 0.6 and 1.2 s of sim after the swap (the probe's blend 0, about 0.5, 1).
//   2. A weather change in the back alley (rain to heavy rain) fades over 3 s.
//   3. The light gem is the same with the grade on and pinned off on one held step (the grade is post only).
// Low (scenario grade_low): no LUT is built (tone mapping only); the probe still names the key.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const g = () => D.region('grade');
const region = () => D.state().region;
const ground = (id) => () => region() === id && D.state().player && D.state().player.grounded;

const first = g();
log.push(`quality ${first.quality}: built ${first.built}, on ${first.on}`);
if (first.quality === 'low') {
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  await S.until('shotengai', ground('shotengai'), 20);
  const p = g();
  log.push(`low probe ${JSON.stringify(p)}`);
  if (p.built || p.on || p.lutKB !== 0) return fail(`Low must build no LUT: ${JSON.stringify(p)}`);
  if (p.key !== 'shotengai/night/*') return fail(`Low probe key ${p.key} (want shotengai/night/*)`);
  if (p.cached.length !== 0) return fail(`Low built LUT data: ${p.cached.join(', ')}`);
  await S.shot('grade_low_sg');
  return { ok: true, log };
}
if (!first.built) return fail('no grade LUT on Medium');

// ---- 1. Region swap through the kitchen pipe.
await D.loadRegion('den', { time: 'night', weather: 'rain' });
await S.until('the den', ground('den'), 20);
const den = g();
log.push(`den: ${den.key} blend ${den.blend}`);
if (den.key !== 'den/night/*' || den.fading) return fail(`den grade ${JSON.stringify(den)}`);
const late0 = den.lateBuilds;
const trip = D.region('travel', { via: 'kitchen_pipe', style: 'pass' });
await S.until('the connector', () => region() === 'conn_den_kitchen', 20);
log.push(`connector: ${JSON.stringify(g())}`);
await S.until('the kitchen', () => region() === 'ramen_kitchen', 30);
// The first frames after the swap still show the held cover frame: shoot the first frame drawn from the kitchen camera.
await S.until('the rat in the kitchen', ground('ramen_kitchen'), 5);
await S.frames(2);
D.hud(false);
const at0 = g();
await S.shot('grade_blend_0');
log.push(`kitchen at swap: ${JSON.stringify(at0)}`);
await S.waitSim(0.6);
const at06 = g();
await S.shot('grade_blend_06');
await S.waitSim(0.6);
const at12 = g();
await S.shot('grade_blend_12');
await trip;
log.push(`blend 0 / 0.6 / 1.2 s: ${at0.blend} / ${at06.blend} / ${at12.blend}; from ${at0.from} to ${at0.to}, fade ${at0.fadeSec} s`);
if (at0.to !== 'ramen_kitchen/night/*') return fail(`kitchen target ${at0.to}`);
if (at0.fadeSec !== 1.2) return fail(`region swap fade ${at0.fadeSec} s (want 1.2)`);
if (!(at0.blend <= 0.12)) return fail(`blend at the swap ${at0.blend} (want about 0)`);
if (!(at06.blend >= 0.4 && at06.blend <= 0.65)) return fail(`blend 0.6 s after the swap ${at06.blend} (want about 0.5)`);
if (at12.fading || at12.blend !== 1) return fail(`blend 1.2 s after the swap ${at12.blend} (want 1, done)`);
if (at12.lateBuilds !== late0) return fail(`${at12.lateBuilds - late0} LUT(s) built in the swap, not ahead by the build hook`);

// ---- 2. A weather change fades over 3 s.
await D.loadRegion('back_alley', { time: 'night', weather: 'rain' });
await S.until('the alley', ground('back_alley'), 20);
const a0 = g();
// P2B-022: the alley's rain and clear nights have their own grade (back_alley/night/*).
if (a0.key !== 'back_alley/night/*' || a0.fading) return fail(`alley in rain ${JSON.stringify(a0)}`);
D.setWeather('heavy_rain');
await S.frames(1);
const a1 = g();
await S.waitSim(1.5);
const a2 = g();
await S.waitSim(1.6);
const a3 = g();
log.push(`weather fade: ${a1.from} > ${a1.to} over ${a1.fadeSec} s, blend ${a1.blend} / ${a2.blend} / ${a3.blend}`);
if (a1.to !== 'back_alley/night/heavy_rain' || a1.fadeSec !== 3) return fail(`weather change target ${JSON.stringify(a1)}`);
if (!(a2.blend >= 0.4 && a2.blend <= 0.6)) return fail(`weather fade at 1.5 s ${a2.blend}`);
if (a3.fading) return fail(`weather fade not done after 3.1 s: ${a3.blend}`);
await S.shot('grade_alley_heavy');

// ---- 3. The light gem never sees the grade.
const held = await S.holdNow();
try {
  await S.frames(2);
  const on = D.state().player.light;
  D.region('grade', { on: false });
  await S.frames(2);
  const off = D.state().player.light;
  D.region('grade', { on: true });
  await S.frames(2);
  log.push(`light gem grade on ${on}, off ${off}`);
  if (on !== off) return fail(`the light gem changed with the grade: ${on} vs ${off}`);
} finally {
  if (held) D.region('simHold', { release: true });
}
return { ok: true, log };
