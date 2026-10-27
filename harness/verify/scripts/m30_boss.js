// P4-034 M30 "White on the Rooftops": the white cat's boss chase from its checkpoints. Page-side: the body of an async function
// (lockstep). One case per scenario (window.__m30Case):
//   caught  from cp_maze (phase 2, the laundry maze): the white cat comes back at the north west tank and stalks Haru again (out of sight behind the
//           west line's sheet); staged (region('shiro', {op: 'hunt', state: 'chase'})) he chases Haru from 1.2 m in front of him:
//           Haru stands still, the tell, the pounce lands (ai:shiro land hit), the caught flow (toast Caught, no results
//           page), back at cp_maze (maze_mid) on the maze objective with phase 1 kept (m30_tanks done), Times caught 1, the cat
//           back and searching, the boss music (audio state mood boss, track mus_boss_shiro). Shots m30_caught_tell,
//           m30_caught_back.
//   early   from cp_sign (phase 3): staged, the rat is put on the sign's top by the clamp (D.respawn('neon_sign')): the reach
//           objective is done and the lure starts (the white cat back under the board, running for the bay); the stay is
//           gnawed at once (input: gnaw held): the sign comes down before he is under it: sign_tilt, not trapped
//           (sign_early), the fail flow (toast "Too soon. He was not under it"), back at cp_sign (d_leg_foot) on the sign
//           objective with phase 2 kept, the sign upright again (rooftopsNeon cut false, 0 degrees), Times caught 0. Shots
//           m30_early_fall, m30_early_back.
// The rat moves ONLY through window.__nezumi.debug.input (gnaw); the script reads state, events, region('shiro') and the
// mission's state. Staging is marked where used.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__m30Case || 'caught';
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const player = () => D.state().player;
const pos = () => player().pos;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const M = () => D.mission('state');
const sh = () => (D.region('shiro').hunters || []).find((h) => h.id === 'shiro') || null;
const walker = () => (D.region('shiro').walkers || []).find((w) => w.id === 'shiro') || null;
const music = () => D.audio('state').music;
const why = () => {
  const h = sh();
  return `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, cat ${h ? `${h.state} ${h.mode} at ${JSON.stringify(h.pos)}` : 'not hunting'}, mission ${M().status} ${M().objective?.id ?? ''} ${M().checkpoint ?? ''}`;
};
const summary = { case: C };
const fail = (reason) => ({ ok: false, reason: `${reason} (${why()}) | ${log.slice(-6).join(' / ')}`, log, summary });
const until = (what, fn, sec = 20) => S.until(what, fn, sec, { ctx: why });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const shEv = (t, kind) => since(t, 'ai:shiro').filter((e) => !kind || e.data.type === kind);
const raised = (t, type) => since(t, 'mission:event').some((e) => e.data.type === type);
const lineShown = (t, id) => since(t, 'dialogue:line').some((e) => e.data.line === id);

try {
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });

  if (C === 'caught') {
    await D.startMission('M30', { checkpoint: 2 });
    await until('M30 running at the maze checkpoint', () => M().status === 'running' && D.state().region === 'rooftops' && player() && player().grounded, 40);
    const mid = D.region('anchorPos', { name: 'maze_mid' });
    if (M().objective?.id !== 'm30_maze') return fail(`not on the maze objective: ${M().objective?.id}`);
    if (!M().done.includes('m30_tanks')) return fail('phase 1 is not kept at cp_maze');
    const bossEv = () => D.events().filter((e) => e.type === 'music:boss' || (e.type === 'mission:event' && (e.data.type === 'start' || e.data.type === 'restart'))).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data)}`);
    try {
      await until('the boss music', () => music().mood === 'boss' && music().track === 'mus_boss_shiro', 6);
    } catch (e) {
      const m = music();
      return fail(`no boss music: mood ${m.mood} track ${m.track} boss ${m.boss} scene ${m.scene}; ${bossEv().join(' | ')}`);
    }
    await until('the white cat back and hunting', () => sh() && sh().state !== 'idle', 8);
    const m0 = music();
    summary.music = { mood: m0.mood, track: m0.track, boss: m0.boss, bed: (m0.layers.find((l) => l.layer === 'bed') || {}).source };
    note(`phase 2: cat ${sh().state} at ${JSON.stringify(sh().pos)}; music ${JSON.stringify(summary.music)}`);
    // Staged: he chases Haru from 1.8 m in front of him (his face to Haru); Haru stands still.
    const R = pos();
    // In front of him (he faces the north east cell at maze_mid): in the play camera's view, no sheet between them.
    const at = [R[0] + 1.0, R[1], R[2] - 0.6];
    const e0 = mark();
    D.region('shiro', { op: 'hunt', at, yaw: Math.atan2(R[0] - at[0], R[2] - at[2]), state: 'chase' });
    const tell = await until('the tell', () => shEv(e0, 'tell')[0], 4);
    await S.shot('m30_caught_tell');
    const land = await until('the pounce lands', () => shEv(e0, 'land')[0], 3);
    note(`tell at ${tell.t.toFixed(2)} aim ${JSON.stringify(tell.data.data.aim)}; land ${JSON.stringify(land.data.data)}`);
    if (!land.data.data.hit) return fail(`the pounce missed a still rat (${land.data.data.why})`);
    await until('the caught flow', () => raised(e0, 'caught') || since(e0, 'ai:caught').length > 0, 3);
    await until('the restart', () => raised(e0, 'restart') && M().status === 'running' && player() && player().grounded, 30);
    await S.waitSim(1.0);
    const m = M();
    Object.assign(summary, { timesCaught: m.timesCaught, checkpoint: m.checkpoint, objective: m.objective?.id, done: m.done, at: pos().map(r2), lastFail: m.lastFail });
    if (m.status !== 'running') return fail(`after the catch the mission is ${m.status}`);
    if (m.timesCaught !== 1) return fail(`times caught ${m.timesCaught}`);
    if (m.checkpoint !== 'cp_maze' || m.objective?.id !== 'm30_maze') return fail(`restarted at ${m.checkpoint} on ${m.objective?.id}`);
    if (!m.done.includes('m30_tanks') || !m.done.includes('m30_cross')) return fail(`phase 1 was lost in the restart: ${m.done.join(',')}`);
    if (flat(pos(), mid) > 0.3) return fail(`restarted at ${JSON.stringify(pos().map(r2))}, not at maze_mid`);
    if (D.ui('state').screen === 'results') return fail('the catch showed the results page');
    await until('the cat back again', () => walker() !== null, 5);
    await until('hunting again', () => sh() && sh().state !== 'idle', 8);
    if (!lineShown(e0, 'M30_300') && !raised(e0, 'retry')) return fail('no retry beat after the catch');
    await until('the boss music after the restart', () => music().mood === 'boss', 6);
    summary.musicAfter = { mood: music().mood, track: music().track };
    await S.waitSim(0.6);
    await S.shot('m30_caught_back');
    note(`back at cp_maze: ${JSON.stringify(summary)}`);
  }

  if (C === 'early') {
    await D.startMission('M30', { checkpoint: 3 });
    await until('M30 running at the sign checkpoint', () => M().status === 'running' && D.state().region === 'rooftops' && player() && player().grounded, 40);
    if (M().objective?.id !== 'm30_sign') return fail(`not on the sign objective: ${M().objective?.id}`);
    if (!M().done.includes('m30_maze')) return fail('phase 2 is not kept at cp_sign');
    const leg = D.region('anchorPos', { name: 'd_leg_foot' });
    const n0 = D.region('rooftopsNeon');
    if (!n0 || n0.cut || n0.poseDeg !== 0) return fail(`the sign is not upright at the start: ${JSON.stringify(n0)}`);
    // Staged: the rat on the sign's top by the clamp (the route up is the solution's).
    const e0 = mark();
    if (!D.respawn('neon_sign')) return fail('no neon_sign anchor');
    await until('the lure starts (the sign reached)', () => M().objective?.id === 'm30_lure', 4);
    await until('the white cat back under the board', () => sh() && sh().lured === true, 4);
    note(`lure: cat ${sh().state} at ${JSON.stringify(sh().pos)}, spot ${sh().spot}`);
    // The stay gnawed at once (input): the sign comes down before he is under it.
    D.region('cameraPlace', { yaw: 0 });
    await S.frames(2);
    D.input('gnaw', true);
    await until('the stay parts', () => D.region('rooftopsNeon').cut === true, 6);
    D.input('gnaw', false);
    const tilt = await until('the sign down (sign_tilt)', () => since(e0, 'mission:event').find((e) => e.data.type === 'sign_tilt'), 3);
    const catAt = sh() ? sh().pos : null;
    note(`sign_tilt ${JSON.stringify(tilt.data.data)} with the cat at ${JSON.stringify(catAt)} (on the catwalk ${raised(e0, 'shiro_on_catwalk')}, in the bay ${raised(e0, 'shiro_in_bay')})`);
    await S.shot('m30_early_fall');
    await until('not trapped: sign_early', () => raised(e0, 'sign_early'), 2);
    if (raised(e0, 'shiro_trapped')) return fail('the cat counted as trapped');
    await until('the fail flow', () => raised(e0, 'fail') || M().status === 'retrying', 3);
    await until('the restart', () => raised(e0, 'restart') && M().status === 'running' && player() && player().grounded, 30);
    await S.waitSim(1.0);
    const m = M();
    const n1 = D.region('rooftopsNeon');
    Object.assign(summary, { catAtTilt: catAt, tilt: tilt.data.data, checkpoint: m.checkpoint, objective: m.objective?.id, lastFail: m.lastFail, timesCaught: m.timesCaught, retries: m.retries, signAfter: { cut: n1.cut, down: n1.down, poseDeg: n1.poseDeg }, at: pos().map(r2), hunting: !!sh() });
    if (!m.lastFail || m.lastFail.reason !== 'sign_early') return fail(`last fail ${JSON.stringify(m.lastFail)}`);
    if (m.lastFail.text !== 'Too soon. He was not under it') return fail(`toast ${m.lastFail.text}`);
    if (m.checkpoint !== 'cp_sign' || m.objective?.id !== 'm30_sign') return fail(`restarted at ${m.checkpoint} on ${m.objective?.id}`);
    if (!m.done.includes('m30_maze')) return fail('phase 2 was lost in the restart');
    if (m.timesCaught !== 0) return fail(`times caught ${m.timesCaught}: a sign fall is not a catch`);
    if (n1.cut || n1.down || n1.poseDeg !== 0) return fail(`the sign did not reset: ${JSON.stringify(n1)}`);
    if (flat(pos(), leg) > 0.3) return fail(`restarted at ${JSON.stringify(pos().map(r2))}, not at d_leg_foot`);
    if (sh()) return fail('the white cat hunts before the lure');
    await S.waitSim(0.6);
    await S.shot('m30_early_back');
    note(`back at cp_sign: ${JSON.stringify(summary)}`);
  }
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('gnaw', false);
  D.input('move', [0, 0]);
}
