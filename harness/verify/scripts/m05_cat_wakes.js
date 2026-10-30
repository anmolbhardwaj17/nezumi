// M05 "Grates and Gutters" (P2-025): the cat on the beer crates wakes to a sprint and its pounce is a catch. Page-side: the
// body of an async function; lockstep. The scenario starts M05 at its second checkpoint (cp_line: the rat on AC4's top, the
// cat asleep on the crates beside it).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// region('catState') and the HUD facts. No respawn, no teleports, no AI edits.
//   1 sneaking across AC4's top to a run up east of the laundry line's end leaves it asleep;
//   2 sprinting by it (off AC4 onto the crates, along their front edge 15 cm from its body, down onto the vent's ledge, the
//     bot's sneaking route at a sprint) wakes it (cat:state awake; Ginko's "It is awake! Run for the vent!", M05_280); the
//     rat then keeps still on the ledge;
//   3 the cat crouches and pounces (ai:attack windup, pounce, contact hit from alley_cat): the run fails with reason caught
//     through the caught flow: no results page, toast "The cat pounced" (P5-054), control back within 2 s, back on AC4's top (cp_line),
//     Times caught 1.
// Shots: m05_cat_awake, m05_cat_caught.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 1;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const cat = () => {
  const c = D.region('catState', { id: 'alley_cat' });
  return Array.isArray(c) ? c[0] : undefined;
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
  const c = cat();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${player().mode} wading ${player().wading}, cat ${c ? `${c.state} wake ${c.wake.toFixed(2)} sight ${c.sight}` : 'none'}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
/** Steers once per render frame toward (x, z). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.04;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol || (o.stopIf && o.stopIf())) return true;
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 12);
  if (!o.keep) {
    D.input('move', [0, 0]);
    D.input('sprint', false);
    D.input('sneak', false);
  }
};
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const result = {};
try {
  D.timeScale(SCALE);
  const m0 = M();
  if (m0.id !== 'M05' || m0.checkpoint !== 'cp_line') return fail(`not M05 at cp_line: ${m0.id} ${m0.checkpoint}`);
  await until('the cat asleep on the crates', () => cat() && cat().state === 'asleep', 6);
  const top = D.region('anchorPos', { name: 'a_ac4_top' });
  note(`at cp_line: ${ctx()}`);

  // ---- 1. Sneak to the run up on AC4's top (east of the laundry line's end): the cat sleeps on.
  await goto(5.88, 1.21, { sneak: true, tol: 0.03 });
  await S.waitSim(0.3);
  result.runUp = { cat: cat().state, wake: +cat().wake.toFixed(3) };
  if (cat().state !== 'asleep') return fail(`sneaking to the run up disturbed the cat: ${JSON.stringify(result.runUp)}`);

  // ---- 2. Sprint by it: off AC4 onto the crates, along their front edge past the cat, down onto the vent's ledge; then keep
  // still there (a sprint wakes this light sleeper; a sneak along the same edge does not, the bot run's optional).
  const ev1 = D.events().length;
  const t0 = S.clock().t;
  let peak = 0;
  for (const [x, z] of [[6.5, 1.12], [7.05, 1.095], [7.25, 1.08]]) {
    await goto(x, z, { sprint: true, tol: 0.06, keep: true, stopIf: () => ((peak = Math.max(peak, cat().wake)), false) });
  }
  D.input('move', [0, 0]);
  D.input('sprint', false);
  await until("on the vent's ledge after the sprint", () => player().grounded && Math.abs(pos()[1] - 0.64) < 0.03, 3);
  await until('the cat awake', () => ['awake', 'crouch', 'pounce', 'land', 'caught'].includes(cat().state) || D.events().slice(ev1).some((e) => e.type === 'cat:state' && e.data.to === 'awake'), 3);
  const woke = D.events().slice(ev1).find((e) => e.type === 'cat:state' && e.data.to === 'awake');
  result.sprint = { sec: +(S.clock().t - t0).toFixed(2), peak: +peak.toFixed(3), states: D.events().slice(ev1).filter((e) => e.type === 'cat:state').map((e) => e.data.to) };
  note(`sprinted by: ${JSON.stringify(result.sprint)}; ${ctx()}`);
  if (!woke) return fail('no cat:state awake event');
  await S.shot('m05_cat_awake');

  // ---- 3. Keep still: the crouch, the pounce, the catch, the caught flow.
  const retried = () => D.events().slice(ev1).find((e) => e.type === 'retry');
  const retry = await until('the caught retry', () => retried(), 15);
  const evs = D.events().slice(ev1);
  const attacks = evs.filter((e) => e.type === 'ai:attack' && e.data.id === 'alley_cat').map((e) => `${e.data.phase}${e.data.hit !== undefined ? `:${e.data.hit}` : ''}`);
  const line = evs.some((e) => e.type === 'dialogue:line' && e.data && e.data.line === 'M05_280');
  note(`retry ${JSON.stringify(retry.data)}; attacks ${attacks.join(',')}; M05_280 ${line}`);
  if (retry.data.reason !== 'caught') return fail(`the run failed with reason ${retry.data.reason}, not caught`);
  if (!attacks.includes('windup') || !attacks.includes('pounce') || !attacks.includes('contact:true')) return fail(`expected the cat's windup, pounce and a hit: ${attacks.join(',')}`);
  if (!line) return fail("Ginko's 'It is awake! Run for the vent!' (M05_280) did not play");
  await until('the restart', () => D.events().slice(ev1).find((e) => e.type === 'restart'), 10);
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
  await S.waitSim(0.2);
  const m1 = M();
  result.caught = { checkpoint: m1.checkpoint, objective: m1.objective && m1.objective.id, timesCaught: m1.timesCaught, toControlMs: rec.toControlMs, toast: toastEv.data.text, at: flat(pos(), top) };
  note(`after the catch: ${JSON.stringify(result.caught)}`);
  if (resultsFrames) return fail('the results page opened on the catch');
  if (result.caught.at > 0.15 || m1.checkpoint !== 'cp_line' || m1.objective?.id !== 'm05_cat') return fail('the catch did not restart at cp_line');
  if (m1.timesCaught !== 1) return fail(`timesCaught ${m1.timesCaught}`);
  // P4-052: judged load safe (S.controlBack: the measured time, else the fade on its own clock, else not judged on a
  // loaded machine while under twice the budget).
  const back = await S.controlBack(rec);
  if (back.how !== 'measured') note(`control back: ${back.ok ? back.how : back.reason}`);
  if (!back.ok) return fail(back.reason);
  if (toastEv.data.text !== 'The cat pounced') return fail(`toast reads ${JSON.stringify(toastEv.data.text)}`);
  await S.shot('m05_cat_caught');
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
}
