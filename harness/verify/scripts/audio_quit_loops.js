// P7-380 audio_quit_loops: quit to title from the storm drains flood (M40 from its phase 3 checkpoint, the flood rush loop on)
// leaves no loop playing and no region ambience: every sfx loop and every ambience loop stops, the mixer has no region.
// Quoted: the loops and the mixer region before and after, and the loop:stop / ambience:stop events.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const st = () => D.audio('state');
const ui = () => D.ui('state');
const fail = (reason) => ({ ok: false, reason, log });
const wall = (what, fn, sec) => S.until(what, fn, 600, { wallMs: sec * 1000, paused: true });
const brief = (s) => ({ loops: s.loops.map((l) => `${l.id}(${l.channel})`), region: s.ambience.region });
try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10, { paused: true, wallMs: 15000 });
  await D.startMission('M40', { checkpoint: 3 });
  await S.until('M40 running', () => D.state().mission === 'M40' && D.mission('state').status === 'running', 30, { wallMs: 60000 });
  D.region('health', { refill: true });
  if (!st().loops.some((l) => l.id === 'sfx_amb_arena_flood_rush')) D.region('arena', { op: 'valve', id: 'valve_b', open: true });
  await wall('the flood rush loop on', () => st().loops.some((l) => l.id === 'sfx_amb_arena_flood_rush'), 10);
  await wall('the region ambience up', () => st().ambience.region === 'storm_drains' && st().loops.some((l) => l.channel === 'ambience'), 10);
  const before = brief(st());
  note(`in the drains: ${JSON.stringify(before)}`);
  D.region('health', { refill: true });

  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'quit') return fail(`pause focus ${ui().pause.focus}`);
  await S.key('Enter');
  await S.until('the title', () => ui().screen === 'title', 3, { paused: true, wallMs: 10000 });
  // Give a late start a moment to show (a loop start queued in the same frame).
  const w0 = performance.now();
  await wall('1.5 s of wall time', () => performance.now() - w0 >= 1500, 10);
  const s = st();
  const after = brief(s);
  const ev = D.audio('log').events;
  const loopStops = ev.filter((e) => e.type === 'loop:stop').map((e) => e.id);
  const ambStops = ev.filter((e) => e.type === 'ambience:stop').length;
  note(`title: ${JSON.stringify(after)}; loop:stop ${JSON.stringify(loopStops)}; ambience:stop events ${ambStops}`);
  if (!before.loops.some((l) => l.startsWith('sfx_amb_arena_flood_rush'))) return fail('the flood rush loop was not playing before the quit');
  if (after.loops.length > 0) return fail(`quit to title left ${after.loops.length} loops playing: ${after.loops.join(', ')}`);
  if (after.region !== null) return fail(`quit to title left the ambience mixer on ${after.region}`);
  if (!loopStops.includes('sfx_amb_arena_flood_rush')) return fail('no loop:stop for the flood rush loop on the quit');
  return { ok: true, log, metrics: { before, after, loopStops, ambStops } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
