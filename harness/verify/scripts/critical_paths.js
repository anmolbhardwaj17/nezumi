// P4-059 to P4-066 (the P4-058 critical path audit): the new checkpoints, where a catch or a fall restarts, and the moved
// step markers. Page-side: the body of an async function; lockstep. Staging only: mission starts at a checkpoint, steps
// forced done (`mission('complete')`, as a player finishing them), the staged fail (`mission('fail')`, the caught flow), the
// rat placed for a marker read (`cameraPlace`) and, in M22, by the ball in its gutter with one interact press (the pickup).
// Each case quotes the restart position and the facts the task asks for; stills <case>_back (the restart view).
//   M10  cp_salt, the sake done: cp_sake; a catch: back at cp_sake (m10_after_sake), the sake kept, the drain open (the
//        objective the way home). From cp_salt, a catch: back at cp_salt.
//   M16  cp_nests, the gather done: cp_line; a catch: back at cp_line with four pups following close behind (positions).
//        From cp_nests a catch: the pups in their nests.
//   M22  cp_bridge, the bridge done, the ball picked up in its gutter: cp_ball; a fall: back on roof C with the ball in the
//        mouth. From cp_bridge a fall: back at cp_bridge, nothing in the mouth.
//   M23  cp_tunnel, the tunnel done: cp_table; a catch: back at cp_table, the tunnel done and the capsule not taken. From
//        cp_tunnel a catch: back at cp_tunnel. cp_chase keeps the capsule.
//   M27  cp_canyon, the canyon and the tail done: cp_unit; a fall: back at cp_unit on the window unit, the tail done. From
//        cp_canyon a tail fail: back at cp_canyon.
//   M38  cp_drains (P5-035): a start there stands Haru out of the outflow pipe on the drains' east ledge with Ginko out
//        of it behind him, following; a knock out on the way home: back at cp_drains with her, the way home open.
//   M11  the rows step's marker at b_top. M17  the lose step's marker by the start and at the vending row.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const out = {};
const fail = (reason) => ({ ok: false, reason, log, out });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const r2v = (v) => (v ? v.map(r2) : v);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const grounded = () => player() && player().grounded;
const anchor = (n) => D.region('anchorPos', { name: n });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type).map((e) => ({ t: e.t, data: e.data.data || {} }));
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const until = async (label, fn, simSec = 20) => {
  try {
    await S.until(label, fn, simSec);
    return true;
  } catch (e) {
    log.push(`timeout: ${label} (${JSON.stringify({ region: D.state().region, status: M().status, objective: M().objective?.id, cp: M().checkpoint, at: r2v(pos()) })})`);
    return false;
  }
};

/** P2B-116: a still after a staged catch waits for the caught flow's black to clear first. */
const clearShot = async (name) => {
  await S.until(`the black clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return S.shot(name);
};

async function startAt(id, cp, region) {
  await D.startMission(id, cp ? { checkpoint: cp } : {});
  if (!(await until(`${id} running in ${region}`, () => D.state().region === region && M().status === 'running' && grounded(), 40))) throw new Error(`${id} did not start in ${region}`);
  await S.waitSim(0.8);
}
async function complete(id) {
  await D.mission('complete', { id });
  await S.waitSim(0.3);
}
/** The staged fail (the caught flow): waits for the restart and control back, the black cleared. */
async function catchBack(reason) {
  const t0 = D.events().at(-1)?.t ?? 0;
  D.mission('fail', { reason });
  if (!(await until('the restart', () => mevents(t0, 'restart').length > 0, 15))) throw new Error('no restart');
  if (!(await until('control back', () => M().status === 'running' && grounded() && ui().retry.phase === 'idle', 15))) throw new Error('no control back');
  await S.until('the black clear', () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  await S.waitSim(0.6);
  const retry = mevents(t0, 'retry')[0];
  return { checkpoint: M().checkpoint, objective: M().objective?.id, at: r2v(pos()), back: retry?.data?.back ?? null, step: retry?.data?.step ?? null };
}
const near = (p, a, d = 0.3) => !!a && flat(p, a) <= d;

try {
  D.mission('resetSave');
  D.ui('setting', { path: 'access.subtitles', value: false });

  // ---- M10: cp_sake ----------------------------------------------------------------------------------------------------
  await startAt('M10', 2, 'ramen_kitchen');
  let b = await catchBack('caught');
  out.M10_before = b;
  if (b.checkpoint !== 'cp_salt' || !near(pos(), anchor('m10_shade'))) return fail(`M10: a catch before the sake went to ${b.checkpoint} at ${JSON.stringify(b.at)}`);
  await complete('m10_sake');
  if (M().checkpoint !== 'cp_sake') return fail(`M10: the sake done saved ${M().checkpoint}, not cp_sake`);
  b = await catchBack('caught');
  out.M10_after = { ...b, sakeDone: M().done.includes('m10_sake'), anchor: r2v(anchor('m10_after_sake')) };
  if (b.checkpoint !== 'cp_sake' || b.objective !== 'm10_home' || !near(pos(), anchor('m10_after_sake'))) return fail(`M10: after the sake, back at ${JSON.stringify(b)}`);
  if (!out.M10_after.sakeDone) return fail('M10: the sake is not kept at cp_sake');
  await clearShot('cp_M10_sake_back');

  // ---- M16: cp_line ----------------------------------------------------------------------------------------------------
  await startAt('M16', 1, 'back_alley');
  b = await catchBack('caught');
  const nestsPups = D.region('pupLine') || {};
  out.M16_before = { ...b, pups: (nestsPups.pups || []).map((p) => ({ id: p.id, state: p.state, at: r2v(p.pos) })) };
  if (b.checkpoint !== 'cp_nests') return fail(`M16: a catch before the gather went to ${b.checkpoint}`);
  await complete('m16_gather');
  if (M().checkpoint !== 'cp_line') return fail(`M16: the gather done saved ${M().checkpoint}, not cp_line`);
  b = await catchBack('caught');
  const line = D.region('pupLine') || {};
  const lp = (line.pups || []).map((p) => ({ id: p.id, state: p.state, at: r2v(p.pos), off: r2(flat(p.pos, pos())) }));
  out.M16_after = { ...b, pups: lp, anchor: r2v(anchor('m16_line')) };
  if (b.checkpoint !== 'cp_line' || b.objective !== 'm16_drain' || !near(pos(), anchor('m16_line'))) return fail(`M16: after the gather, back at ${JSON.stringify(b)}`);
  if (lp.length !== 4 || lp.some((p) => p.off > 1.0)) return fail(`M16: the pups at cp_line: ${JSON.stringify(lp)}`);
  await clearShot('cp_M16_line_back');
  // The drain opens only with the line together: walk him to the mouth alone? Kept to the unit test and the bot's run; here
  // the drain objective is still open at the restart (out of the mouth's reach).
  if (M().done.includes('m16_drain')) return fail('M16: the drain step finished at the restart');

  // ---- M22: cp_ball ----------------------------------------------------------------------------------------------------
  await startAt('M22', 3, 'rooftops');
  b = await catchBack('knockout');
  out.M22_out = { ...b, carrying: player().carrying };
  if (b.checkpoint !== 'cp_bridge' || player().carrying) return fail(`M22: a fall on the way out went to ${JSON.stringify(out.M22_out)}`);
  await complete('m22_bridge');
  // By the ball in its gutter, facing it: one interact press picks it up (the zone checkpoint).
  const ball = anchor('gutter_ball');
  D.region('cameraPlace', { feet: [ball[0] + 0.13, 0, ball[2]], yaw: -Math.PI / 2, pitch: 0.3 });
  await S.waitSim(0.6);
  for (let i = 0; i < 4 && !/ball/.test(String(player().carrying)); i++) {
    D.input('interact', true);
    await S.frames(3);
    D.input('interact', false);
    await S.waitSim(0.5);
  }
  if (!(await until('the ball in the mouth', () => /ball/.test(String(player().carrying)), 2))) return fail(`M22: no pickup (${player().carrying}, focus ${player().focus}, at ${JSON.stringify(r2v(pos()))})`);
  if (!(await until('cp_ball saved', () => M().checkpoint === 'cp_ball', 2))) return fail(`M22: the pickup saved ${M().checkpoint}`);
  b = await catchBack('knockout');
  out.M22_back = { ...b, carrying: player().carrying, anchor: r2v(anchor('m22_ball_east')) };
  if (b.checkpoint !== 'cp_ball' || b.objective !== 'm22_ball' || !near(pos(), anchor('m22_ball_east'))) return fail(`M22: the return fall, back at ${JSON.stringify(out.M22_back)}`);
  if (!/ball/.test(String(player().carrying))) return fail('M22: no ball in the mouth at cp_ball');
  await clearShot('cp_M22_ball_back');

  // ---- M23: cp_table ---------------------------------------------------------------------------------------------------
  await startAt('M23', 1, 'inari_shrine');
  b = await catchBack('caught');
  out.M23_tunnel = b;
  if (b.checkpoint !== 'cp_tunnel') return fail(`M23: a catch in the tunnel went to ${b.checkpoint}`);
  await complete('m23_tunnel');
  if (M().checkpoint !== 'cp_table') return fail(`M23: the tunnel done saved ${M().checkpoint}, not cp_table`);
  b = await catchBack('caught');
  out.M23_table = { ...b, tunnelDone: M().done.includes('m23_tunnel'), capsuleTaken: M().done.includes('m23_capsule'), anchor: r2v(anchor('torii_tunnel_end')) };
  if (b.checkpoint !== 'cp_table' || b.objective !== 'm23_capsule' || !near(pos(), anchor('torii_tunnel_end'))) return fail(`M23: a catch at the table, back at ${JSON.stringify(b)}`);
  if (!out.M23_table.tunnelDone || out.M23_table.capsuleTaken) return fail(`M23: cp_table state ${JSON.stringify(out.M23_table)}`);
  await clearShot('cp_M23_table_back');
  await startAt('M23', 3, 'inari_shrine');
  out.M23_chase = { checkpoint: M().checkpoint, capsuleKept: M().done.includes('m23_capsule') };
  if (out.M23_chase.checkpoint !== 'cp_chase' || !out.M23_chase.capsuleKept) return fail(`M23: cp_chase ${JSON.stringify(out.M23_chase)}`);

  // ---- M27: cp_unit ----------------------------------------------------------------------------------------------------
  await startAt('M27', 2, 'rooftops');
  b = await catchBack('tail_lost');
  out.M27_tail = b;
  if (b.checkpoint !== 'cp_canyon') return fail(`M27: a tail fail went to ${b.checkpoint}`);
  await complete('m27_canyon');
  await complete('m27_tail');
  if (!(await until('cp_unit saved', () => M().checkpoint === 'cp_unit', 2))) return fail(`M27: the tail done saved ${M().checkpoint}, not cp_unit`);
  b = await catchBack('knockout');
  out.M27_unit = { ...b, tailDone: M().done.includes('m27_tail'), anchor: r2v(anchor('m27_unit')) };
  if (b.checkpoint !== 'cp_unit' || b.objective !== 'm27_window' || !near(pos(), anchor('m27_unit')) || !out.M27_unit.tailDone) return fail(`M27: a fall at the window jump, back at ${JSON.stringify(out.M27_unit)}`);
  await clearShot('cp_M27_unit_back');

  // ---- M38: cp_drains (P5-035) -----------------------------------------------------------------------------------------
  await startAt('M38', 4, 'storm_drains');
  const withHer = async (label) => {
    const ok = await until(`${label}: Ginko out of the pipe behind Haru`, () => {
      const g = D.region('ally');
      return !!g && flat(g.pos, pos()) < 1.9 && g.ally === 'follow';
    }, 8);
    const g = D.region('ally');
    return { ok, ginko: g ? { at: r2v(g.pos), off: r2(flat(g.pos, pos())), ally: g.ally } : null };
  };
  let her = await withHer('the start');
  out.M38_start = { checkpoint: M().checkpoint, objective: M().objective?.id, at: r2v(pos()), anchor: r2v(anchor('sento_outflow')), ...her };
  if (out.M38_start.checkpoint !== 'cp_drains' || out.M38_start.objective !== 'm38_home' || !near(pos(), anchor('sento_outflow'), 0.4) || !her.ok) return fail(`M38: the cp_drains start ${JSON.stringify(out.M38_start)}`);
  b = await catchBack('knockout');
  her = await withHer('the restart');
  out.M38_back = { ...b, ...her, region: D.state().region };
  if (b.checkpoint !== 'cp_drains' || b.objective !== 'm38_home' || out.M38_back.region !== 'storm_drains' || !near(pos(), anchor('sento_outflow'), 0.4) || !her.ok) return fail(`M38: a knock out on the way home, back at ${JSON.stringify(out.M38_back)}`);
  await clearShot('cp_M38_drains_back');

  // ---- M11: the rows step's marker -------------------------------------------------------------------------------------
  await startAt('M11', 1, 'pachinko');
  await S.waitSim(0.5);
  out.M11 = { objective: M().objective?.id, text: M().objective?.text, goal: r2v(ui().hud.goal?.pos), bTop: r2v(anchor('b_top')) };
  if (out.M11.objective !== 'm11_rows' || !near(ui().hud.goal.pos, anchor('b_top'), 0.05) || Math.abs(ui().hud.goal.pos[1] - anchor('b_top')[1]) > 0.05) return fail(`M11: the rows marker ${JSON.stringify(out.M11)}`);

  // ---- M17: the lose step's marker -------------------------------------------------------------------------------------
  await startAt('M17', 0, 'shotengai');
  await complete('m17_notice');
  await S.waitSim(0.4);
  const start = anchor('ramen_noren');
  out.M17_start = { objective: M().objective?.id, text: M().objective?.text, rat: r2v(pos()), goal: r2v(ui().hud.goal?.pos) };
  const row = anchor('vending_row');
  D.region('cameraPlace', { feet: row, yaw: 0, pitch: 0.3 });
  await S.waitSim(0.6);
  out.M17_row = { rat: r2v(pos()), goal: r2v(ui().hud.goal?.pos), fromStart: r2(flat(ui().hud.goal.pos, start)), fromRat: r2(flat(ui().hud.goal.pos, pos())) };
  if (out.M17_start.objective !== 'm17_lose' || out.M17_row.fromStart < 5) return fail(`M17: the lose marker ${JSON.stringify(out)}`);
  await clearShot('cp_M17_lose_row');

  log.push(JSON.stringify(out));
  return { ok: true, log, out };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('interact', false);
}
