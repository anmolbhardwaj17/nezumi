// P4-070: a finished mission survives a reload at any point after it is won. Page-side: the body of an async function.
// One script, four phases (scenario reload_after_complete runs it between page reloads; the phase and what the save held
// are kept in sessionStorage 'p4070.rac', which survives a reload). Debug only to get there (a fresh save, objectives
// forced done, a load told to stop at its `build` stage); every reload is a real page reload.
//   1. M02 to its results; reload during the results screen.
//   2. The save still has M02 with its rewards; M04 to its results, Enter on Next starts M05's load, which is held at
//      `build`; reload during that load.
//   3. The save still has M02 and M04; M10 runs to its finale: once CH1_end plays, M10 is already in the save (event
//      `saved`, why `finale`); reload during the finale.
//   4. The save has M10 with its reward; the title's Continue goes to the den hub (M10 is not played again).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log: [...earlier, ...log] });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const KEY = 'p4070.rac';
const state = JSON.parse(sessionStorage.getItem(KEY) || '{"phase":1}');
// The report keeps the last script's log only: earlier phases' notes ride along in the state and lead the final log.
const earlier = state.log || [];
const keep = (o) => sessionStorage.setItem(KEY, JSON.stringify({ ...state, ...o, log: [...earlier, ...log] }));
const rewards = (id) => {
  const s = D.mission('save');
  return { completed: s.missions[id]?.completed === true, plays: s.missions[id]?.plays ?? 0, grade: s.missions[id]?.bestGrade ?? null, rewardsApplied: s.rewardsApplied.includes(id), cheese: s.cheese, rank: s.rank, owned: s.cosmetics.owned.length, dishes: s.dishes.length, lastMission: s.lastMission };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function toResults(id) {
  await D.startMission(id);
  await S.until(`${id} running`, () => ms().status === 'running' && ms().id === id, 30, { wallMs: 90000 });
  await S.waitSim(0.3);
  for (let i = 0; i < 400 && ms().status !== 'complete'; i++) {
    const ob = ms().objective;
    if (ob) D.mission('complete', { id: ob.id });
    D.mission('skipDialogue');
    if (ui().cutscene && ui().cutscene.playing) D.ui('cutscene', { skip: true });
    await S.frames(2);
  }
  await S.until('the results screen', () => ui().screen === 'results', 8, { paused: true, wallMs: 30000 });
  await S.uiIdle('the results to draw in');
}
try {
  if (state.phase === 1) {
    D.mission('resetSave');
    D.ui('den', { save: { completed: ['M01'], eventsSeen: ['ch1_intro', 'den_miso_runner'], cardsSeen: ['ch1_start'] } });
    await toResults('M02');
    const m02 = rewards('M02');
    note(`phase 1: M02 at its results: ${JSON.stringify(m02)}; reloading during the results`);
    if (!m02.completed || !m02.rewardsApplied || m02.cheese <= 0) return fail(`M02 is not in the save with its rewards: ${JSON.stringify(m02)}`);
    keep({ phase: 2, m02 });
    return { ok: true, log };
  }
  if (state.phase === 2) {
    const m02 = rewards('M02');
    note(`phase 2, after the reload during the results: M02 ${JSON.stringify(m02)} (before: ${JSON.stringify(state.m02)})`);
    if (!same(m02, state.m02)) return fail('the save lost M02 or its rewards in the reload during the results');
    await toResults('M04');
    const m04 = rewards('M04');
    if (!m04.completed) return fail('M04 is not in the save at its results');
    if (ui().results.focus !== 'next') return fail(`results focus ${ui().results.focus}`);
    D.ui('loadStall', { stage: 'build' });
    await S.key('Enter');
    await S.until('the M05 load held at build', () => ui().loading.visible && D.ui('loadTrouble').watch && D.ui('loadTrouble').watch.stage === 'build', 1, { paused: true, wallMs: 30000 });
    note(`M04 ${JSON.stringify(m04)}; Next pressed, the M05 load is at stage ${D.ui('loadTrouble').watch.stage} (${D.ui('loadTrouble').watch.title}); reloading during the load`);
    keep({ phase: 3, m04 });
    return { ok: true, log };
  }
  if (state.phase === 3) {
    const m02 = rewards('M02');
    const m04 = rewards('M04');
    note(`phase 3, after the reload during the next load: M02 completed ${m02.completed}, M04 ${JSON.stringify(m04)}`);
    if (!m02.completed || !same(m04, state.m04)) return fail(`the save lost a mission in the reload during the next load: ${JSON.stringify(m04)} vs ${JSON.stringify(state.m04)}`);
    // M10 to its finale, then a reload in the middle of it.
    D.ui('den', { save: { completed: ['M01', 'M02', 'M04', 'M05', 'M07', 'M09'] } });
    const cheese0 = D.mission('save').cheese;
    const ev0 = D.clock().t;
    await D.startMission('M10');
    await S.until('M10 running', () => ms().status === 'running', 30, { wallMs: 90000 });
    await S.waitSim(0.3);
    for (let i = 0; i < 400 && !(ui().cutscene && ui().cutscene.playing && ui().cutscene.id === 'CH1_end'); i++) {
      const ob = ms().objective;
      if (ob && ob.id !== 'm10_end') D.mission('complete', { id: ob.id });
      D.mission('skipDialogue');
      await S.frames(2);
    }
    if (!(ui().cutscene && ui().cutscene.playing)) return fail(`the M10 finale did not start (objective ${ms().objective && ms().objective.id})`);
    await S.until('a few seconds into the finale', () => ui().cutscene.t > 3, 30, { wallMs: 60000 });
    const saved = D.events().filter((e) => e.type === 'saved' && e.t >= ev0).map((e) => e.data);
    const m10 = rewards('M10');
    note(`M10 finale ${ui().cutscene.id} at ${ui().cutscene.t.toFixed(1)} s (shot ${ui().cutscene.shot}), mission ${ms().status}; saved events ${JSON.stringify(saved)}; M10 ${JSON.stringify(m10)} (cheese before ${cheese0}); reloading during the finale`);
    if (ms().status !== 'running') return fail(`M10 status ${ms().status} during its finale`);
    if (!m10.completed || m10.cheese <= cheese0 || !saved.some((s) => s.id === 'M10' && s.why === 'finale')) return fail('M10 is not in the save while its finale plays');
    keep({ phase: 4, m10 });
    return { ok: true, log };
  }
  if (state.phase === 4) {
    const m10 = rewards('M10');
    note(`phase 4, after the reload during the finale: M10 ${JSON.stringify(m10)}; resume ${JSON.stringify(D.mission('save').resume)}`);
    if (!same(m10, state.m10)) return fail('the save lost M10 or its reward in the reload during the finale');
    await S.until('the title', () => ui().screen === 'title', 1, { paused: true, wallMs: 15000 });
    await S.uiIdle('the title to draw in');
    if (ui().title.focus !== 'continue') return fail(`title focus ${ui().title.focus}`);
    await S.key('Enter');
    await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
    note(`Continue opened the den hub (mission ${ms().id} ${ms().status}); M10 was not played again`);
    if (ms().status === 'running') return fail('Continue started a mission');
    sessionStorage.removeItem(KEY);
    await S.waitSim(0.5);
    await window.__shot('reload_after_complete_den');
    return { ok: true, log: [...earlier, ...log] };
  }
  return fail(`unknown phase ${state.phase}`);
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log: [...earlier, ...log] };
}
