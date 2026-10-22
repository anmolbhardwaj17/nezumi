// P4-024: locker 12 and the wet flag. Page-side: the body of an async function; the scenario runs in lockstep. Rules
// (VERIFY.md autopilot): staging only (the humans taken out, respawns at the lockers and the probe anchors); the rat is driven
// ONLY through window.__nezumi.debug.input; the script reads state, events, the HUD state and probes.
//   1. From the lockers anchor the rat walks into locker 12's ventilation slit: the squeeze (player:mode squeeze) into the box.
//   2. On in to Mori's notebook: the Gnaw prompt on mori_page; taps of the one gnaw button (0.3 s on, 0.4 s off) get the
//      delicate page out whole (gnaw:done torn false, never gnaw:torn).
//   3. Back out through the slit (a second squeeze) onto the changing room boards.
//   4. The wet probe (region('moveMetrics') samples): a short walk on the changing room boards reads wet false on every
//      sample, one on the bath hall tiles wet true.
// Shots (the real follow camera, HUD on): sento_locker_slit, sento_locker_inside, sento_locker_gnaw, sento_locker_out.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason, log, summary });
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const hud = () => D.ui('state').hud || {};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type)).map((e) => ({ t: e.t, type: e.type, ...(e.data || {}) }));
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  return [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]];
};
const move = (dx, dz) => D.input('move', stick(dx, dz));
const stop = () => D.input('move', [0, 0]);
const r3 = (n) => Math.round(n * 1000) / 1000;
const shot = async (name) => {
  await S.frames(2);
  await S.shot(name);
};
/** Pushes along world z (`dir` -1 south, +1 north) at x until `done`, steering onto x; sim seconds `timeout`. */
const push = async (dir, x, done, timeout) => {
  const t0 = S.clock().t;
  for (;;) {
    if (done()) return true;
    if (S.clock().t - t0 > timeout) return false;
    const p = pos();
    move((x - p[0]) * 3, dir);
    await S.frames(1);
  }
};
/** A short walk from an anchor with the move probe recording: the wet flags of its samples. */
const wetWalk = async (anchorName, dz) => {
  D.respawn(anchorName);
  await S.waitSim(0.5);
  D.region('moveMetrics', { start: true });
  const p0 = pos();
  await push(dz, p0[0], () => Math.abs(pos()[2] - p0[2]) > 0.5, 3);
  stop();
  await S.waitSim(0.3);
  const rec = D.region('moveMetrics', { stop: true }) || {};
  const samples = (rec.samples || []).filter((s) => s.grounded);
  return { samples: samples.length, wet: samples.filter((s) => s.wet === true).length, dry: samples.filter((s) => s.wet === false).length };
};

try {
  if (D.state().region !== 'sento') return fail(`region is ${D.state().region}`);
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  for (const id of ['attendant', 'bather_bench', 'bather_bath', 'mori']) D.region('aiRemove', { id });
  if (!D.respawn('lockers')) return fail('no lockers anchor');
  await S.waitSim(0.6);
  await shot('sento_locker_slit');

  // 1. Into the slit.
  const tIn = mark();
  const okIn = await push(-1, 6.2, () => mode() === 'ground' && since(tIn, 'player:mode').some((e) => e.to === 'squeeze') && pos()[2] < 0.47, 8);
  const inModes = since(tIn, 'player:mode').map((e) => `${e.to}:${e.reason}`);
  if (!okIn) return fail(`no squeeze into locker 12 (modes ${inModes.join(' ')}, at ${JSON.stringify(pos())})`);
  note(`in: ${inModes.join(' ')} at ${JSON.stringify(pos().map(r3))}`);
  summary.inModes = inModes;
  // 2. On in to the notebook: the Gnaw prompt.
  const okPage = await push(-1, 6.2, () => player().focus === 'gnaw:mori_page', 4);
  stop();
  await S.waitSim(0.3);
  if (!okPage && player().focus !== 'gnaw:mori_page') return fail(`no Gnaw prompt on mori_page inside the locker (focus ${player().focus}, at ${JSON.stringify(pos())})`);
  summary.inside = pos().map(r3);
  summary.prompt = hud().prompt;
  note(`inside at ${JSON.stringify(summary.inside)}, prompt ${hud().prompt}, meter ${JSON.stringify(hud().gnawMeter)}`);
  await shot('sento_locker_inside');
  const tG = mark();
  let maxTear = 0;
  let taps = 0;
  let midShot = false;
  for (let k = 0; k < 60 && since(tG, 'gnaw:done').length === 0; k++) {
    D.input('gnaw', true);
    taps++;
    for (let i = 0; i < 18; i++) {
      await S.frames(1);
      const m = hud().gnawMeter;
      if (m) maxTear = Math.max(maxTear, m.tear);
      if (!midShot && m && m.progress >= 0.45) {
        midShot = true;
        await shot('sento_locker_gnaw');
      }
    }
    D.input('gnaw', false);
    for (let i = 0; i < 24; i++) await S.frames(1);
  }
  const done = since(tG, 'gnaw:done');
  const torn = since(tG, 'gnaw:torn');
  summary.gnaw = { taps, maxTear: r3(maxTear), done: done.map((e) => ({ t: r3(e.t - tG), id: e.id, torn: e.torn })), torn: torn.length, page: (D.region('sentoInfo') || {}).page };
  note(`gnaw ${JSON.stringify(summary.gnaw)}`);
  if (done.length !== 1 || done[0].id !== 'mori_page' || done[0].torn !== false || torn.length !== 0) return fail(`the page did not come out whole: ${JSON.stringify(summary.gnaw)}`);
  // 3. Back out through the slit.
  const tOut = mark();
  const okOut = await push(1, 6.2, () => mode() === 'ground' && since(tOut, 'player:mode').some((e) => e.to === 'squeeze') && pos()[2] > 0.56, 10);
  const outModes = since(tOut, 'player:mode').map((e) => `${e.to}:${e.reason}`);
  stop();
  if (!okOut) return fail(`no squeeze out of locker 12 (modes ${outModes.join(' ')}, at ${JSON.stringify(pos())})`);
  summary.outModes = outModes;
  summary.out = pos().map(r3);
  await S.waitSim(0.4);
  await shot('sento_locker_out');
  // 4. The wet flag under the feet: the boards dry, the hall tiles wet.
  summary.boards = await wetWalk('probe_boards', 1);
  summary.tiles = await wetWalk('probe_wet', 1);
  note(`wet probe: boards ${JSON.stringify(summary.boards)}, hall tiles ${JSON.stringify(summary.tiles)}`);
  if (summary.boards.samples < 10 || summary.boards.wet !== 0) return fail(`the changing room boards read wet: ${JSON.stringify(summary.boards)}`);
  if (summary.tiles.samples < 10 || summary.tiles.dry !== 0) return fail(`the bath hall tiles read dry: ${JSON.stringify(summary.tiles)}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
