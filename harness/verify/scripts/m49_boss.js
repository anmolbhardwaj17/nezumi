// P6-036 M49 "White Cat, Red Neon" by the Shiro boss bot (scenarios m49_skilled, m49_novice and m49_pinned), the whole mission by the autopilot with
// input only (src/missions/solutions/M49.solution.ts reads window.__m49Profile; the fight is debug/autopilot/shiroBot.ts). Page side: the body of an
// async function; lockstep. Staging: a fresh save with the chapter cards seen, M49 started from its start (kurosawa_hq.roof_door).
//   skilled  FAILS unless the mission completes (the fight won, M49_rescue played) in under 300 s of mission clock; never pinned held.
//   novice   FAILS unless the run reaches phase 3 (boss:phase 3) or a knock out's retry (boss:phase retry, retry_phase<n>).
//   pinned   (window.__m49Pin = true) the skilled run, but a pin is staged on Haru once the fight is on (region('shiroBoss', {op: 'pin'})): FAILS
//            unless the mission completes and the optional "Never get pinned" is NOT in the save.
// Every retry must put the phase back to its start: the brain is in phase n, Shiro and Haru stand where the phase began (read right after its
// boss:phase) and the slam count is back to 0. Quotes (summary): the phases and retries with their mission times, the bot's fights, the pins,
// the M49 lines played, the optional, the time, the save after the run.
const D = window.__nezumi.debug;
const S = window.__sim;
const P = String(window.__m49Profile || 'skilled');
const PIN = window.__m49Pin === true;
const log = [];
const note = (s) => log.push(s);
const summary = { profile: P, pin: PIN };
const M = () => D.mission('state');
const KEEP = new Set(['boss:phase', 'boss:end', 'mission:event', 'dialogue:line', 'music:boss']);
const got = [];
let lastT = -Infinity;
let atLast = 0;
const retries = [];
let seenRetry = 0;
let seenStart = 0;
const starts = {};
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const fightNow = () => D.region('shiroFight');
const musicLog = [];
const poll = () => {
  try {
    for (const e of D.audio('log').events) if (/^music/.test(e.type)) musicLog.push(`${e.type} ${e.track || e.id || ''}${e.from ? ` from ${e.from}` : ''}@${(e.t || 0).toFixed(1)}`);
  } catch {
    // the audio log is read only and optional
  }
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
  const ps = got.filter((e) => e.type === 'boss:phase' && !e.data.retry);
  for (; seenStart < ps.length; seenStart++) {
    const f = fightNow();
    if (f && f.shiro) starts[ps[seenStart].data.n] = { shiro: f.shiro.pos.slice(), haru: D.state().player.pos.slice() };
  }
  const rs = got.filter((e) => e.type === 'boss:phase' && e.data.retry);
  for (; seenRetry < rs.length; seenRetry++) {
    const e = rs[seenRetry];
    const f = fightNow();
    const st = starts[e.data.n];
    retries.push({
      t: +e.t.toFixed(1),
      n: e.data.n,
      brainPhase: f && f.brain ? f.brain.phase : null,
      slams: f && f.brain ? f.brain.slams : null,
      shiroOff: f && f.shiro && st ? +d2(f.shiro.pos, st.shiro).toFixed(2) : null,
      haruOff: st ? +d2(D.state().player.pos, st.haru).toFixed(2) : null,
    });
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
  window.__m49Profile = P;
  globalThis.__bossFights = [];
  if (typeof shotHook === 'function') window.__shot = (n) => shotHook(String(n).replace(/^m49_/, `m49_${PIN ? 'pinned' : P}_`));
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start', 'ch4_complete', 'ch5_start'] } });
  poll();
  got.length = 0;
  await D.startMission('M49');
  await S.until('M49 running', () => (poll(), M().status === 'running'), 30, { paused: true, wallMs: 60000 });
  let botDone = null;
  const bot = D.autopilot('M49', { timeScale: 4, timeoutMs: 1500000 }).then((r) => (botDone = r));
  let pinned = null;
  try {
    await S.until(
      'M49 to finish',
      () => {
        poll();
        // The pin run: once the fight is on and Shiro stands near Haru, the pin is staged (the brain raises shiro_pin).
        if (PIN && pinned === null && fightNow() && fightNow().brain && fightNow().brain.phase >= 1 && M().objective && M().objective.id === 'm49_phase1') {
          const r = D.region('shiroBoss', { op: 'pin' });
          pinned = r ? { landed: r.landed === true, at: +M().elapsed.toFixed(1) } : { landed: false };
        }
        return botDone !== null || M().status === 'complete' || M().status === 'failed';
      },
      2400,
      { wallMs: 1500000 },
    );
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
  summary.retryEvents = got.filter((e) => e.type === 'mission:event' && /^retry_phase|^knocked_out$|^retry$/.test(e.data.type)).map((e) => `${e.data.type}@${e.t.toFixed(1)}`);
  summary.fights = (globalThis.__bossFights || []).map((x) => ({ ...x, log: x.log.slice(-6) }));
  summary.pins = mev('shiro_pin').map((e) => `@${e.t.toFixed(1)}`);
  summary.pinStaged = pinned;
  summary.optionalEvent = mev('m49_never_pinned').length > 0;
  summary.objectives = mev('objective_complete').map((e) => `${e.data.id}@${e.t.toFixed(1)}`);
  summary.events = [...new Set(got.filter((e) => e.type === 'mission:event').map((e) => e.data.type))].filter((t) => !/^objective_/.test(t));
  summary.lines = got.filter((e) => e.type === 'dialogue:line' && /^M49_/.test(e.data.line || '')).map((e) => e.data.line);
  summary.musicLog = musicLog;
  summary.music = [...new Set(got.filter((e) => e.type === 'music:boss').map((e) => JSON.stringify(e.data)))];
  summary.save = D.mission('save');
  note(`phases ${phases.join(' ')}; retries ${JSON.stringify(retries)}; pins ${summary.pins.join(' ')}`);
  for (const x of retries) {
    if (x.brainPhase !== x.n) return fail(`a retry of phase ${x.n} left the brain in phase ${x.brainPhase}`);
    if (x.slams !== 0) return fail(`a retry of phase ${x.n} left ${x.slams} slams on the brain`);
    if (x.shiroOff !== null && x.shiroOff > 3) return fail(`a retry of phase ${x.n} left Shiro ${x.shiroOff} m off the phase start`);
    if (x.haruOff !== null && x.haruOff > 2) return fail(`a retry of phase ${x.n} left Haru ${x.haruOff} m off the phase start`);
  }
  const optionalSaved = ((summary.save && summary.save.missions && summary.save.missions.M49 && summary.save.missions.M49.optionalDone) || []).includes('m49_never_pinned');
  summary.optionalSaved = optionalSaved;
  if (P === 'novice') {
    const reached3 = got.some((e) => e.type === 'boss:phase' && e.data.n === 3);
    if (!reached3 && retries.length === 0) return fail(`the novice reached neither phase 3 nor a retry: ${phases.join(' ')}`);
    if (summary.pins.length && optionalSaved) return fail('pinned, yet the optional was saved as done');
    return { ok: true, log, summary, metrics: { missionSec: summary.bot.missionSec, retries: retries.length, reached3: reached3 ? 1 : 0, won: f.status === 'complete' ? 1 : 0, pins: summary.pins.length } };
  }
  if (!r || !r.ok) return fail(`the bot failed: ${r && r.reason}`);
  if (f.status !== 'complete') return fail(`the mission ended ${f.status}`);
  if (summary.bot.missionSec >= 300) return fail(`the run took ${summary.bot.missionSec} s of mission clock (want under 300)`);
  if (PIN) {
    if (!pinned || !pinned.landed) return fail(`the staged pin did not land: ${JSON.stringify(pinned)}`);
    if (!summary.pins.length) return fail('no shiro_pin event after the staged pin');
    if (optionalSaved || summary.optionalEvent) return fail('pinned, yet Never get pinned was marked done');
  } else if (!summary.pins.length && !optionalSaved) return fail('no pin in the run, yet Never get pinned was not saved as done');
  return { ok: true, log, summary, metrics: { missionSec: summary.bot.missionSec, retries: retries.length, pins: summary.pins.length, optional: optionalSaved ? 1 : 0 } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  if (typeof shotHook === 'function') window.__shot = shotHook;
  delete window.__m49Profile;
  delete window.__m49Pin;
}
