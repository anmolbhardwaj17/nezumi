// P4-032 M28 "Flood Night": the flood clock running out (the first mission timer, moved in from M06). Page-side: the body of an
// async function; the scenario runs in lockstep. Rules (VERIFY.md autopilot): nothing here moves the rat; the only staging is
// the debug start at a checkpoint and the time scale.
//   M28 from cp_pups (two pups saved; a start there has 95 s of the clock run, `CheckpointDef.clock`): the water stands at
//   that checkpoint's level (0.158 m) and rises. Young Tetsu idles on the shrine dais (no input) while the clock runs out
//   (time scale 6). At 0 with pups left the run fails "The water took them" (reason water_took, the retry toast; not a catch)
//   and restarts at the checkpoint: back on the dais on the third pup's objective, the clock back at 2:55 and the water back
//   at the checkpoint's level (both quoted), the pups the checkpoint knew of asleep on the dais.
// FAILS when the fail does not come, comes as another reason or toast, counts as a catch, or the restart is elsewhere, at
// another clock or another level. Shots m28_timer_fail_low (the start), m28_timer_fail_high (the water near the end),
// m28_timer_fail_restart.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const r3 = (n) => Math.round(n * 1000) / 1000;
const water = () => D.region('water');
const level = () => water()?.rising?.level ?? null;
const why = () => `${M().status} ${M().objective && M().objective.id} left ${M().objective && M().objective.timerLeft} | rat ${JSON.stringify(player() && player().pos.map(r3))} ${player() && player().mode} | level ${level()}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type).map((e) => ({ t: e.t, data: e.data.data || e.data }));
const LEVEL_AT = (t) => 0.45 * Math.min(1, Math.max(0, t / 270));
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  await D.startMission('M28', { checkpoint: 1 });
  await until('the third pup objective', () => M().status === 'running' && M().objective && M().objective.id === 'm28_pup3' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await S.waitSim(1.0);
  const t0 = D.events().at(-1)?.t ?? 0;
  const left0 = M().objective.timerLeft;
  const level0 = level();
  const start = [...player().pos];
  summary.start = { left: r3(left0), level: r3(level0), expect: r3(LEVEL_AT(270 - left0)), rat: start.map(r3), variant: player().variant };
  note(`started: ${why()}`);
  if (Math.abs(left0 - 175) > 2) return fail(`the checkpoint start's clock is ${left0}, not about 175 s left`);
  if (Math.abs(level0 - LEVEL_AT(270 - left0)) > 0.006) return fail(`the water is at ${level0} m, not the clock's ${LEVEL_AT(270 - left0)} m`);
  await S.shot('m28_timer_fail_low');
  // Idle: the clock runs out.
  D.input('move', [0, 0]);
  D.timeScale(6);
  await until('the clock near its end', () => (M().objective?.timerLeft ?? 999) < 6, 200);
  D.timeScale(1);
  const high = level();
  summary.highLevel = r3(high);
  await S.shot('m28_timer_fail_high');
  await until('the fail', () => mevents(t0, 'fail').length > 0, 12);
  const f = mevents(t0, 'fail')[0];
  const retry = mevents(t0, 'retry')[0];
  summary.fail = f && f.data.reason;
  summary.toast = retry && retry.data.text;
  summary.caught = retry && retry.data.caught;
  note(`fail ${JSON.stringify(f && f.data)}, retry ${JSON.stringify(retry && retry.data)}, level at the end ${high}`);
  if (!f || f.data.reason !== 'water_took') return fail(`the fail was not water_took: ${JSON.stringify(f && f.data)}`);
  if (!retry || retry.data.text !== 'The water took them') return fail(`the toast was not "The water took them": ${JSON.stringify(retry && retry.data)}`);
  if (retry.data.caught !== 0) return fail(`the flood counted as a catch: ${JSON.stringify(retry.data)}`);
  // The restart at cp_pups with its clock and its water.
  await until('the restart', () => mevents(t0, 'restart').length > 0, 15, { wallMs: 30000 });
  await until('running again', () => M().status === 'running' && player() && !D.ui('state').loading.visible, 15, { paused: true, wallMs: 30000 });
  await S.waitSim(1.0);
  const back = [...player().pos];
  const left1 = M().objective && M().objective.timerLeft;
  const level1 = level();
  summary.restart = { checkpoint: mevents(t0, 'restart')[0].data.checkpoint ?? null, objective: M().objective && M().objective.id, left: r3(left1), level: r3(level1), rat: back.map(r3), retries: M().retries, timesCaught: M().timesCaught };
  note(`restarted: ${why()}`);
  if (summary.restart.checkpoint !== 'cp_pups') return fail(`restarted at ${summary.restart.checkpoint}, not cp_pups`);
  if (summary.restart.objective !== 'm28_pup3') return fail(`the objective after the restart is ${summary.restart.objective}`);
  if (Math.abs(left1 - left0) > 2) return fail(`the clock after the restart is ${left1} s, not the checkpoint's ${left0}`);
  if (Math.abs(level1 - level0) > 0.006) return fail(`the water after the restart is ${level1} m, not the checkpoint's ${level0} m`);
  if (Math.hypot(back[0] - start[0], back[2] - start[2]) > 0.3) return fail(`the rat restarted at ${JSON.stringify(back.map(r3))}, not on the dais`);
  if (M().timesCaught !== 0) return fail(`Times caught is ${M().timesCaught}`);
  await S.shot('m28_timer_fail_restart');
  return { ok: true, log, summary };
} catch (e) {
  return fail(String((e && e.message) || e));
} finally {
  D.input('move', [0, 0]);
  D.timeScale(1);
}
