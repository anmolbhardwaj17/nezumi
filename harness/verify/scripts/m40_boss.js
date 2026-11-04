// P5-033 M40 "King of the Gutter" by the boss bot (scenarios m40_skilled and m40_novice: window.__m40Profile = 'skilled' |
// 'novice'), the whole mission by the autopilot with input only (src/missions/solutions/M40.solution.ts reads the profile;
// the fight is debug/autopilot/gonzoBot.ts). Page side: the body of an async function; lockstep. Staging: a fresh save with
// the chapter cards seen, M40 started from its start (storm_drains.arena).
//   skilled  FAILS unless the mission completes (the fight won, CH4_end played) in under 300 s of mission clock.
//   novice   FAILS unless the run reaches phase 3 (boss:phase 3) or a knock out's retry (boss:phase retry, retry_phase<n>).
// Both: every retry must put the phase back to its start: Gonzo's health read right after it equals his health when the
// brain began that phase (read on its boss:phase; bites in the bar's slow motion count) and the brain's phase is n. Quotes (summary): the phases and retries with
// their mission times, the bot's fights (profile, knock outs, pips lost, blocks), the perfect blocks counted for the
// optional (parry_count), the mission's events, the M40 lines played, the time, the save after the run.
const D = window.__nezumi.debug;
const S = window.__sim;
const P = String(window.__m40Profile || 'skilled');
const log = [];
const note = (s) => log.push(s);
const summary = { profile: P };
const M = () => D.mission('state');
const KEEP = new Set(['boss:phase', 'boss:end', 'mission:event', 'dialogue:line', 'player:shield', 'valve:open']);
const got = [];
let lastT = -Infinity;
let atLast = 0;
const retries = [];
let seenRetry = 0;
let seenStart = 0;
const startTicks = {};
const poll = () => {
  const all = D.events();
  let skip = atLast;
  for (const e of all) {
    if (e.t < lastT) continue;
    if (e.t === lastT && skip > 0) {
      skip--;
      continue;
    }
    if (KEEP.has(e.type)) got.push(e);
  }
  const tail = all.at(-1);
  if (tail) {
    lastT = tail.t;
    atLast = all.filter((x) => x.t === lastT).length;
  }
  // Each phase's start as the brain began it (Gonzo's ticks then: bites in the bar's slow motion before it count), and a
  // retry read right after it (the brain put Gonzo, his health and the arena back to that start).
  const ps = got.filter((e) => e.type === 'boss:phase' && !e.data.retry);
  for (; seenStart < ps.length; seenStart++) {
    const b = D.region('boss');
    if (b && b.gonzo && b.gonzo.health) startTicks[ps[seenStart].data.n] = b.gonzo.health.ticks;
  }
  const rs = got.filter((e) => e.type === 'boss:phase' && e.data.retry);
  for (; seenRetry < rs.length; seenRetry++) {
    const e = rs[seenRetry];
    const b = D.region('boss');
    const ticks = b && b.gonzo && b.gonzo.health ? b.gonzo.health.ticks : null;
    const per = b && b.gonzo && b.gonzo.health ? b.gonzo.health.perBar : 6;
    retries.push({ t: +e.t.toFixed(1), n: e.data.n, brainPhase: b && b.brain ? b.brain.phase : null, ticks, want: startTicks[e.data.n] ?? (4 - e.data.n) * per, valves: b && b.arena ? b.arena.valves : null, level: b && b.arena ? b.arena.level : null });
  }
};
const fail = (reason) => {
  summary.pilot = globalThis.__pilotStep;
  summary.retries = retries;
  summary.fights = globalThis.__bossFights || [];
  return { ok: false, reason, log, summary };
};
const shotHook = window.__shot;
try {
  window.__m40Profile = P;
  globalThis.__bossFights = [];
  if (typeof shotHook === 'function') window.__shot = (n) => shotHook(String(n).replace(/^m40_/, `m40_${P}_`));
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  poll();
  got.length = 0;
  await D.startMission('M40');
  await S.until('M40 running', () => (poll(), M().status === 'running'), 30, { paused: true, wallMs: 60000 });
  let botDone = null;
  const bot = D.autopilot('M40', { timeScale: 4, timeoutMs: 1500000 }).then((r) => (botDone = r));
  try {
    await S.until('M40 to finish', () => (poll(), botDone !== null || M().status === 'complete' || M().status === 'failed'), 2400, { wallMs: 1500000 });
  } catch (e) {
    const f = M();
    return fail(`${String(e && e.message ? e.message : e)}; objective ${f.objective && f.objective.id}, done ${f.done.join(' ')}`);
  }
  const r = await bot;
  poll();
  const f = M();
  const mev = (type) => got.filter((e) => e.type === 'mission:event' && e.data.type === type);
  const phases = got.filter((e) => e.type === 'boss:phase').map((e) => `${e.data.n}${e.data.retry ? ' retry' : ''}@${e.t.toFixed(1)}`);
  summary.bot = { ok: r && r.ok, reason: r && r.reason, missionSec: +(f.elapsed || 0).toFixed(1), status: f.status, retries: f.retries };
  summary.phases = phases;
  summary.retries = retries;
  summary.retryEvents = got.filter((e) => e.type === 'mission:event' && /^retry_phase/.test(e.data.type)).map((e) => `${e.data.type}@${e.t.toFixed(1)}`);
  summary.fights = (globalThis.__bossFights || []).map((x) => ({ ...x, log: x.log.slice(-6) }));
  summary.perfect = got.filter((e) => e.type === 'player:shield' && e.data.phase === 'perfect').length;
  summary.blocks = got.filter((e) => e.type === 'player:shield' && e.data.phase === 'block').length;
  summary.parryCount = mev('parry_count').map((e) => e.data.n);
  summary.optional = mev('m40_parry5').length > 0;
  summary.valves = got.filter((e) => e.type === 'valve:open').map((e) => `${e.data.id}@${e.t.toFixed(1)}`);
  summary.objectives = mev('objective_complete').map((e) => `${e.data.id}@${e.t.toFixed(1)}`);
  summary.events = [...new Set(got.filter((e) => e.type === 'mission:event').map((e) => e.data.type))].filter((t) => !/^objective_/.test(t));
  summary.lines = got.filter((e) => e.type === 'dialogue:line' && /^M40_/.test(e.data.line || '')).map((e) => e.data.line);
  summary.save = D.mission('save');
  note(`phases ${phases.join(' ')}; retries ${JSON.stringify(retries)}`);
  for (const x of retries) {
    if (x.brainPhase !== x.n) return fail(`a retry of phase ${x.n} left the brain in phase ${x.brainPhase}`);
    if (x.ticks !== x.want) return fail(`a retry of phase ${x.n} left Gonzo on ${x.ticks} ticks, not the phase start's ${x.want}`);
  }
  if (P === 'novice') {
    const reached3 = got.some((e) => e.type === 'boss:phase' && e.data.n === 3);
    if (!reached3 && retries.length === 0) return fail(`the novice reached neither phase 3 nor a retry: ${phases.join(' ')}`);
    return { ok: true, log, summary, metrics: { missionSec: summary.bot.missionSec, retries: retries.length, reached3: reached3 ? 1 : 0, won: f.status === 'complete' ? 1 : 0 } };
  }
  if (!r || !r.ok) return fail(`the bot failed: ${r && r.reason}`);
  if (f.status !== 'complete') return fail(`the mission ended ${f.status}`);
  if (summary.bot.missionSec >= 300) return fail(`the skilled run took ${summary.bot.missionSec} s of mission clock (want under 300)`);
  return { ok: true, log, summary, metrics: { missionSec: summary.bot.missionSec, retries: retries.length, perfect: summary.perfect } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  if (typeof shotHook === 'function') window.__shot = shotHook;
  delete window.__m40Profile;
}
