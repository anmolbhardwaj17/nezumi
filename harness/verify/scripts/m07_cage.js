// M07 "The Night Cook's Trap" (P2-030): walking into the armed cage over the floor drain snaps its door: caught. Page-side:
// the body of an async function; lockstep. The scenario starts M07 at its second checkpoint (cp_freed: Haru east of Kobu's
// glue trap, Kobu free behind her, the cage over the drain still armed, its string not chewed).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// the mission facts and the HUD. No respawn, no teleports, no AI edits.
//   1 sneaking round the south side of the island (out of the cook's sight and hearing) to the cage's open door;
//   2 walking in at the door: the door slams (mission event cage_snapped), the run fails with reason caught through the
//     caught flow: no results page, toast "The trap snapped shut" (P5-054), control back within 2 s, back at cp_freed with the cage armed again,
//     Times caught 1, the drain still shut.
// Shots: m07_cage_door (at the open door), m07_cage_snap (the door shut on her), m07_cage_caught (back at the checkpoint).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const ctx = () => {
  const g = cook();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${player().mode}, cook ${g ? `${g.state} m${g.meter} at ${g.pos[0].toFixed(2)},${g.pos[2].toFixed(2)}` : 'none'}, mission ${M().status} ${M().objective && M().objective.id}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol || (o.stopIf && o.stopIf())) return true;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 15);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const result = {};
try {
  D.timeScale(1);
  const m0 = M();
  if (m0.id !== 'M07' || m0.checkpoint !== 'cp_freed' || (m0.objective && m0.objective.id) !== 'm07_cage') return fail(`not M07 at cp_freed on m07_cage: ${m0.id} ${m0.checkpoint} ${m0.objective && m0.objective.id}`);
  const start = D.region('anchorPos', { name: 'm07_freed' });
  const drain = D.region('anchorPos', { name: 'floor_drain' });
  await until('Kobu free behind Haru', () => {
    const k = D.region('escort');
    return k && !k.stuck;
  }, 6);

  // ---- 1. Sneak round the south of the island to the cage's open door (east end, the drain under the cage).
  for (const [x, z] of [[0.15, 1.42], [0.15, 1.0], [-0.75, 1.0], [-0.85, drain[2]]]) await goto(x, z, { sneak: true, tol: 0.06, timeout: 25 });
  await S.waitSim(0.3);
  note(`at the door: ${ctx()}`);
  if (M().status !== 'running') return fail(`the run is not running at the door: ${ctx()}`);
  await S.shot('m07_cage_door');

  // ---- 2. Walk in at the door.
  const ev1 = mark();
  await goto(drain[0] - 0.05, drain[2], { tol: 0.04, timeout: 8, stopIf: () => since(ev1).some((e) => e.type === 'cage_snapped' || e.type === 'retry') });
  await until('the door to snap', () => since(ev1).some((e) => e.type === 'cage_snapped'), 3);
  await S.shot('m07_cage_snap');
  const retry = await until('the caught retry', () => since(ev1).find((e) => e.type === 'retry'), 6);
  note(`retry ${JSON.stringify(retry.data)}`);
  if (retry.data.reason !== 'caught') return fail(`the run failed with reason ${retry.data.reason}, not caught`);
  await until('the restart', () => since(ev1).find((e) => e.type === 'restart'), 10);
  let resultsFrames = 0;
  await until('the caught flow to end', () => {
    const u = ui();
    if (u.results !== null || u.screen === 'results') resultsFrames++;
    return u.retry.phase === 'idle' && M().status === 'running';
  }, 10);
  const rec = ui().retry.last;
  // P2B-107: the toast is wall clock (1.5 s) and can be gone before a read at a fixed sim time on a loaded page: wait for
  // the HUD's own `hud:toast` event after the catch (by wall time, so a shifted event log is fine).
  const toastEv = await until('the reason toast (hud:toast after the catch)', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= retry.w), 5);
  await S.waitSim(0.3);
  const m1 = M();
  result.caught = { checkpoint: m1.checkpoint, objective: m1.objective && m1.objective.id, timesCaught: m1.timesCaught, toControlMs: rec.toControlMs, toast: toastEv.data.text, at: +flat(pos(), start).toFixed(3) };
  note(`after the catch: ${JSON.stringify(result.caught)}`);
  if (resultsFrames) return fail('the results page opened on the catch');
  if (result.caught.at > 0.15 || m1.checkpoint !== 'cp_freed' || m1.objective?.id !== 'm07_cage') return fail('the catch did not restart at cp_freed on the cage objective');
  if (m1.timesCaught !== 1) return fail(`timesCaught ${m1.timesCaught}`);
  // P4-052: judged load safe (S.controlBack: the measured time, else the fade on its own clock, else not judged on a
  // loaded machine while under twice the budget).
  const back = await S.controlBack(rec);
  if (back.how !== 'measured') note(`control back: ${back.ok ? back.how : back.reason}`);
  if (!back.ok) return fail(back.reason);
  if (toastEv.data.text !== 'The trap snapped shut') return fail(`toast reads ${JSON.stringify(toastEv.data.text)}`);
  const k = D.region('escort');
  if (!k || k.stuck) return fail(`Kobu not back free behind Haru after the restart: ${JSON.stringify(k)}`);
  await S.shot('m07_cage_caught');
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
