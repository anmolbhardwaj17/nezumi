// P5-053 the optional goal before and during play: the HUD row and the pause footnote (M05 from cp_line, its optional "The
// cat never stirs"). Page-side: the body of an async function. Part `open` (default): the row shows "Extra  The cat never
// stirs" open, clear of the tracker, the prompts and every other HUD box (shot optional_row_open); the pause footnote names
// it under the objective (shot optional_pause); staging for UI shots only (never the autopilot): debug.mission('markOptional')
// marks it done as the mission's code would: the row ticks green (`hud:optional` done, shot optional_row_done).
// Part `lost` (window.__optPart = 'lost', a fresh start): the cat is woken (region('catWake'), staging): the script keeps
// its stirred key, the row greys out (`hud:optional` lost, shot optional_row_lost). Part `big`: the same at 1920 x 1080.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const part = window.__optPart || 'open';
const wall = { paused: true, wallMs: 8000 };
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
/** The row's box against every other HUD box (tracker, tail meter, chips, prompts, toast, eyes) and the rat. */
const clear = (label) => {
  const o = D.ui('hudOverlap');
  const row = o.items.find((i) => i.name === 'optional');
  if (!row) return `${label}: no optional row box`;
  const others = o.items.filter((i) => i.name !== 'optional' && hit(row.rect, i.rect)).map((i) => i.name);
  const tr = o.items.find((i) => i.name === 'tracker');
  note(`${label}: row ${JSON.stringify(row.rect)}, tracker ${JSON.stringify(tr && tr.rect)}, rat ${JSON.stringify(o.rat)}, viewport ${innerWidth}x${innerHeight}`);
  if (others.length) return `${label}: the optional row overlaps ${others.join(', ')}`;
  if (o.rat && hit(row.rect, o.rat)) return `${label}: the optional row is on the rat`;
  if (!tr || row.rect[1] < tr.rect[3]) return `${label}: the row is not under the tracker`;
  if (row.rect[3] - row.rect[1] > 40) return `${label}: the row is not small (${row.rect[3] - row.rect[1]} px high)`;
  return null;
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M05' || m0.checkpoint !== 'cp_line') return fail(`not M05 at cp_line: ${m0.id} ${m0.checkpoint}`);
  await S.until('the optional row', () => ui().hud.optional, 4, wall);
  if (part === 'open') {
    const r0 = ui().hud.optional;
    note(`row ${JSON.stringify(r0)}, facts ${JSON.stringify(M().optional)}`);
    if (r0.text !== 'The cat never stirs' || r0.state !== 'open') return fail(`row ${JSON.stringify(r0)}`);
    const c0 = clear('open');
    if (c0) return fail(c0);
    await S.shot('optional_row_open');
    // The pause footnote: the objective and the Extra line under it.
    await S.key('Escape');
    await S.until('the pause menu', () => ui().screen === 'pause', 3, wall);
    await S.uiIdle('the pause menu to draw in');
    const foot = ui().pause.footnote;
    note(`pause footnote ${JSON.stringify(foot)}`);
    if (!/^Objective: .+\nExtra: The cat never stirs$/.test(foot || '')) return fail(`pause footnote ${JSON.stringify(foot)}`);
    await S.shot('optional_pause');
    await S.key('Escape');
    await S.until('play again', () => ui().screen === 'play', 3, wall);
    const w0 = performance.now();
    const t0 = S.clock().t;
    if (!D.mission('markOptional')) return fail('markOptional refused');
    const ev = await S.until('the row ticks done', () => D.events().find((e) => e.type === 'hud:optional' && e.w >= w0), 3, wall);
    await S.until('the row drawn done', () => ui().hud.optional && ui().hud.optional.state === 'done', 2, wall);
    const chimes = (D.audio('state').oneShots || []).filter((o) => o.id === 'sfx_ui_optional_done' && o.t >= t0 - 0.02);
    note(`done: ${JSON.stringify(ev.data)}, chime ${JSON.stringify(chimes)}`);
    if (chimes.length !== 1) return fail(`the done chime played ${chimes.length} times`);
    if (ev.data.state !== 'done') return fail(`event ${JSON.stringify(ev.data)}`);
    const c1 = clear('done');
    if (c1) return fail(c1);
    await S.uiIdle('the row to settle');
    await S.shot('optional_row_done');
    return { ok: true, log };
  }
  // lost / big: the cat wakes, the script keeps its stirred key, the row greys out with its soft sound.
  const w0 = performance.now();
  const t0 = S.clock().t; // the audio probe's clock is the sim clock
  if (!D.region('catWake')) return fail('no cat to wake');
  const ev = await S.until('the row greys out', () => D.events().find((e) => e.type === 'hud:optional' && e.w >= w0), 6, wall);
  note(`lost: ${JSON.stringify(ev.data)}, row ${JSON.stringify(ui().hud.optional)}`);
  if (ev.data.state !== 'lost' || ui().hud.optional.state !== 'lost') return fail(`event ${JSON.stringify(ev.data)} row ${JSON.stringify(ui().hud.optional)}`);
  // The soft lost sound (the kit's buzz class) went out once.
  const shots = (D.audio('state').oneShots || []).filter((o) => o.id === 'sfx_ui_optional_lost' && o.t >= t0 - 0.02);
  note(`lost sound ${JSON.stringify(shots)}`);
  if (shots.length !== 1) return fail(`the lost sound played ${shots.length} times: ${JSON.stringify(shots)} events ${JSON.stringify(D.events().filter((e) => e.type === "hud:optional").map((e) => [e.w, e.data.state]))}`);
  const c = clear(part);
  if (c) return fail(c);
  await S.uiIdle('the row to settle');
  await S.shot(part === 'big' ? 'optional_row_lost_1080' : 'optional_row_lost');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
