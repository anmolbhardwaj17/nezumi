// Frame sequence typhoon_gust_seq (P6-023): six frames from the warning to the end of one typhoon gust, HUD on, a fixed low view across the
// open lane of typhoon_lab. A piece's lane is read from the plan (read only) so the rat stands clear of it and the view holds it.
//   1 quiet end of the warning's start, 2 the rain bending and the arrow, 3 the debris line on the floor before the piece arrives,
//   4 the push starts, 5 the piece crossing, 6 the end of the push.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason: `${reason} | ${log.slice(-3).join(' / ')}`, log, ...extra });
const G = (a) => D.region('gusts', a || {});
const until = (c) => S.until(`clock ${c}`, () => G().clock >= c, 12);
try {
  await S.until('ground', () => D.state().player?.grounded === true, 16);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.respawn('start');
  await S.frames(10);
  const plan = G({ plan: 40 }).debris.plan;
  const byGust = new Map();
  for (const p of plan) byGust.set(p.gust, [...(byGust.get(p.gust) || []), p]);
  // A gust with a piece on the open lanes, launched early in the push so its line shows inside the warning.
  const first = G({ plan: 1 }).zones[0];
  const startOf = (p) => p.launch - Math.min(...(byGust.get(p.gust) || []).map((q) => q.launch));
  const pick = plan.find((p) => !p.blockedBy && p.gust > first.index && p.from[2] > -1.4 && p.from[2] < 1.2 && p.kind !== 'can' && p.from[1] < 0.4 && startOf(p) === 0);
  if (!pick) return fail(`no piece on the open lane: ${JSON.stringify(plan.slice(0, 8))}`);
  note(`piece ${JSON.stringify(pick)}`);
  for (let i = 0; i < 60 && G().zones[0].index < pick.gust - 1; i++) G({ seek: 'gust' });
  G({ seek: 'quiet' });
  G({ seek: 'warning', offset: -0.4 });
  const z = G().zones[0];
  note(`gust ${z.index}: warning ${z.warning}, start ${z.start}, end ${z.end}`);
  // The rat a little off the lane, sneaking so it stays in the frame; the view looks across the lane, from the north west.
  const lanes = (byGust.get(pick.gust) || []).map((p) => p.from[2]);
  let ratZ = pick.from[2] + 0.55;
  if (lanes.some((l) => Math.abs(l - ratZ) < 0.45)) ratZ = pick.from[2] - 0.55;
  const rat = [-1.8, 0, ratZ];
  D.region('cameraPlace', { feet: rat, yaw: Math.PI / 2, pitch: 0.28 });
  D.input('sneak', true);
  await S.frames(4);
  const cam = { pos: [-3.1, 0.62, ratZ + 2.3], target: [-0.9, 0.12, ratZ - 0.5] };
  D.setCamera(cam);
  await S.frames(2);
  const seq = [z.warning + 0.1, z.warning + 0.65, Math.max(z.warning + 0.95, pick.telegraph + 0.3), Math.max(z.start + 0.08, pick.telegraph + 0.55), Math.min(z.end - 0.2, pick.launch + 0.85), z.end - 0.05];
  // Strictly later each frame.
  const times = seq.map((t, i) => Math.max(t, z.warning + 0.1 + i * 0.12));
  const rows = [];
  for (let i = 0; i < times.length; i++) {
    await until(times[i]);
    const g = G();
    const ui = D.ui('state');
    rows.push({ n: i + 1, clock: g.clock, phase: g.zones[0].phase, level: g.zones[0].level, warn: g.zones[0].warn, lines: g.view.lines, streaks: g.view.streaks, rain: g.rain.now, bend: r3(g.rain.bend), live: g.debris.live.map((l) => `${l.kind}:${l.flying ? 'air' : 'tell'}:${l.s}`), arrow: ui.hud.gustArrow });
    await S.shot(`typhoon_gust_seq_${i + 1}`);
  }
  note(`rows ${JSON.stringify(rows)}`);
  D.input('sneak', false);
  const tellShown = rows.filter((r) => r.lines > 0 && r.live.some((l) => l.includes(':tell:')));
  if (!rows.some((r) => r.phase === 'warning' && r.arrow)) return fail('no arrow in the warning', { rows });
  if (!(rows[1].bend > 0.3)) return fail(`the rain does not bend in the warning (${rows[1].bend})`, { rows });
  if (tellShown.length === 0) return fail('no frame shows a debris line before its piece flies', { rows });
  return { ok: true, rows, log };
} catch (e) {
  return fail(String(e?.stack ?? e));
}
