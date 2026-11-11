// P4-030 M26 "Steam": the page torn by a held gnaw, the optional lost, the mission still completes; and the evidence room
// code: the save's four digits are the ones written on Mori's page (a close up). Page-side: the body of an async function; the
// scenario runs in lockstep. Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; staging is
// only the checkpoint start, the attendant taken out (she is not what this checks), the page's look staged for the code close
// up (the freed page shown for one still, then whole again), the camera for the stills, the escape forced done and the end
// talk skipped line by line.
//   1 M26 at cp_lockers (in front of locker 12). The save's code (codes.evidence_room) is four digits and the region's page
//     carries the same code (sentoInfo). Still m26_torn_code: a close up of the page as it lies once free, the digits on it.
//   2 Into the box through the slit (input), the Gnaw prompt on the page; gnaw HELD: the tear meter fills, gnaw:torn, then
//     gnaw:done {torn: true}; the page lies in two halves (sentoInfo page torn); mission event page_torn. Still
//     m26_torn_halves: the torn halves close up (each keeps two of the digits).
//   3 Take the torn page (input), out of the slit (input): m26_page and m26_out done; no page_whole event.
//   4 Staging: the drain forced done, the end talk skipped: the mission completes; Ginko's "Not one tear" (M26_240) is not
//     said; the results show the optional not done; the save has M26 completed without page_whole and the same code.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const info = () => D.region('sentoInfo') || {};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type)).map((e) => ({ t: e.t, type: e.type, ...(e.data || {}) }));
const missionEv = (t, type) => D.events().filter((e) => e.t > t && e.type === 'mission:event' && e.data && e.data.type === type);
const lineId = (e) => (e.data && (typeof e.data.line === 'string' ? e.data.line : e.data.line && e.data.line.id)) || null;
const heard = new Set();
const collect = () => {
  for (const e of D.events()) if (e.type === 'dialogue:line' && lineId(e)) heard.add(lineId(e));
};
const ctx = () => (player() ? `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${mode()} | page ${info().page}` : 'no player');
const until = (what, fn, simSec = 20, o = {}) => S.until(what, () => (collect(), fn()), simSec, { ctx, ...o });
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  return [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]];
};
const stop = () => D.input('move', [0, 0]);
/** Pushes along world z (`dir` -1 south, +1 north) at x until `done` (sim seconds `timeout`). */
const push = async (dir, x, done, timeout) => {
  const t0 = S.clock().t;
  for (;;) {
    collect();
    if (done()) return true;
    if (S.clock().t - t0 > timeout) return false;
    const p = pos();
    D.input('move', stick((x - p[0]) * 3, dir));
    await S.frames(1);
  }
};
const L12_X = 6.2;
/** A still from a camera pose, the HUD off, the follow camera given back after. */
const still = async (name, cam) => {
  const yaw0 = camYaw();
  D.hud(false);
  D.setCamera(cam);
  await S.frames(3);
  await S.shot(name);
  D.hud(true);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.startMission('M26', { checkpoint: 1 });
  const m0 = M();
  if (m0.id !== 'M26' || m0.checkpoint !== 'cp_lockers') return fail(`not M26 at cp_lockers: ${m0.id} ${m0.checkpoint}`);
  await until('the rat in front of locker 12', () => player() && player().grounded && D.state().region === 'sento', 20);
  D.timeScale(1);
  D.region('aiCones', { on: false });
  D.region('aiRemove', { id: 'attendant' });
  const t0 = mark();
  await S.waitSim(0.6);
  // 1 The code: the save's and the page's.
  const save0 = D.mission('save');
  const code = save0 && save0.codes ? save0.codes.evidence_room : null;
  summary.code = code;
  summary.regionCode = info().code;
  note(`save codes ${JSON.stringify(save0 && save0.codes)}; the page in the region carries ${JSON.stringify(info().code)}`);
  if (!/^\d{4}$/.test(String(code))) return fail(`the save holds no four digit evidence room code: ${JSON.stringify(save0 && save0.codes)}`);
  if (info().code !== code) return fail(`the page carries ${info().code}, the save ${code}`);
  // The freed page's look for one still (it lies loose by the door), then whole again in the notebook.
  D.region('sentoStage', { page: { state: 'free' } });
  await S.frames(2);
  await still('m26_torn_code', { pos: [6.16, 0.17, 0.47], target: [6.18, 0.02, 0.33] });
  D.region('sentoStage', { page: { state: 'whole' } });
  await S.frames(2);
  if (info().page !== 'whole') return fail(`the page did not go back whole: ${info().page}`);

  // 2 Into the box and a held gnaw.
  D.input('sneak', true);
  const okIn = await push(-1, L12_X, () => mode() === 'ground' && pos()[2] < 0.42 && since(t0, 'player:mode').some((e) => e.to === 'squeeze'), 12);
  if (!okIn) return fail(`no squeeze into locker 12 (${ctx()})`);
  const okPage = await push(-1, L12_X, () => player().focus === 'gnaw:mori_page', 4);
  stop();
  await S.waitSim(0.3);
  if (!okPage && player().focus !== 'gnaw:mori_page') return fail(`no Gnaw prompt on the page (${ctx()}, focus ${player().focus})`);
  const tG = mark();
  D.input('gnaw', true);
  await until('the page torn', () => since(tG, 'gnaw:done').length > 0, 8);
  D.input('gnaw', false);
  const torn = since(tG, 'gnaw:torn');
  const done = since(tG, 'gnaw:done');
  const prog = since(tG, 'gnaw:progress').map((e) => [+(e.t - tG).toFixed(2), +e.progress.toFixed(3), e.tear]);
  summary.gnaw = { torn: torn.map((e) => ({ t: +(e.t - tG).toFixed(2), progress: e.progress })), done: done.map((e) => ({ t: +(e.t - tG).toFixed(2), id: e.id, torn: e.torn })), pulses: prog };
  note(`held gnaw: ${JSON.stringify(summary.gnaw)}`);
  if (torn.length !== 1 || torn[0].id !== 'mori_page') return fail(`no gnaw:torn on the page: ${JSON.stringify(summary.gnaw)}`);
  if (done.length !== 1 || done[0].torn !== true) return fail(`gnaw:done is not torn: ${JSON.stringify(summary.gnaw)}`);
  if (info().page !== 'torn') return fail(`the region shows the page ${info().page}, not torn`);
  const evTorn = missionEv(t0, 'page_torn');
  if (evTorn.length !== 1) return fail(`no page_torn mission event (${evTorn.length})`);
  await S.waitSim(0.3);
  // The torn halves close up: the rat stands at the notebook, the camera low by the door over them.
  await still('m26_torn_halves', { pos: [6.2, 0.31, 0.47], target: [6.2, 0.02, 0.33] });

  // 3 Take it and out.
  const tT = mark();
  for (let k = 0; k < 4 && !M().done.includes('m26_page'); k++) {
    await until('the Take prompt', () => player().focus === 'm26_take_page' || M().done.includes('m26_page'), 4);
    if (M().done.includes('m26_page')) break;
    D.input('interact', true);
    await S.frames(3);
    D.input('interact', false);
    await S.waitSim(0.4);
  }
  if (!M().done.includes('m26_page')) return fail(`the torn page was not taken (${ctx()})`);
  if (player().carrying !== 'item_page') return fail(`the page is not in the teeth: ${player().carrying}`);
  if (info().page !== 'taken') return fail(`the region still shows the page: ${info().page}`);
  const taken = missionEv(tT, 'page_taken').map((e) => e.data.data || {});
  note(`taken: ${JSON.stringify(taken)}`);
  if (taken.length !== 1 || taken[0].torn !== true || taken[0].code !== code) return fail(`page_taken ${JSON.stringify(taken)}`);
  const okOut = await push(1, L12_X, () => M().done.includes('m26_out'), 12);
  stop();
  D.input('sneak', false);
  if (!okOut) return fail(`not out of the locker (${ctx()})`);
  if (missionEv(t0, 'page_whole').length > 0) return fail('a page_whole event though the page tore');

  // 4 Staging: the escape done, the end talk skipped.
  D.mission('complete', { id: 'm26_drain' });
  await until('the mission complete', () => {
    if (M().status === 'running' && M().objective && M().objective.id === 'm26_end') D.mission('skipDialogue');
    // P7-180: the end talk is the outro cutscene now: skipped the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
    return M().status === 'complete';
  }, 40);
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  collect();
  const res = M().results || {};
  const save1 = D.mission('save');
  const rec = save1.missions && save1.missions.M26;
  summary.results = { optional: res.optional, grade: res.grade };
  summary.save = { m26: rec, codes: save1.codes };
  note(`results optional ${JSON.stringify(res.optional)}; save M26 ${JSON.stringify(rec)}; codes ${JSON.stringify(save1.codes)}; lines ${[...heard].filter((l) => /^M26_/.test(l)).join(',')}`);
  if (heard.has('M26_240')) return fail('"Not one tear. Mori will never know." played though the page tore');
  if (!res.optional || res.optional.id !== 'page_whole' || res.optional.done !== false) return fail(`the results' optional is not "not done": ${JSON.stringify(res.optional)}`);
  if (!rec || rec.completed !== true || (rec.optionalDone || []).includes('page_whole')) return fail(`the save's M26 record: ${JSON.stringify(rec)}`);
  if (!save1.codes || save1.codes.evidence_room !== code) return fail(`the code changed: ${JSON.stringify(save1.codes)}`);
  await S.shot('m26_torn_results');
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
} finally {
  D.input('gnaw', false);
  D.input('interact', false);
  D.input('sneak', false);
  D.input('move', [0, 0]);
}
