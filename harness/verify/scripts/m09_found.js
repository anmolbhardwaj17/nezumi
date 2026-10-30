// M09 "The Watcher" (P2-033): staying in the open during Mori's search gets the rat found and caught. Page-side: the body of
// an async function; lockstep. The scenario starts M09 at its first checkpoint (cp_cover: Haru behind the bike rack's east
// end after the wrapper cutscene, Mori at his post in front of the tobacco machine, the capsule in the coin return).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// the mission facts, region('aiState') and the HUD. No respawn, no teleports, no AI edits.
//   1 a squeak from the cover: Mori walks out to it (the lure beat is done);
//   2 sneaking west behind the bikes and out by the cans bin to the coin return while he looks round the noise and checks
//     the bikes; the capsule taken (Take prompt, in the mouth);
//   3 no hiding place: the rat stays in the open by the machine. Mori comes back, finds the cup empty and searches round it:
//     he finds the rat (alert, `detected` by mori), and the run fails through the caught flow (reason capsule_seen: the M04
//     rule, an alert with the capsule in the mouth; it counts as a catch), no results page, the toast "Seen with the
//     capsule" (its `hud:toast` event, P2B-106: never a read at a fixed time), control back within 2 s at cp_cover, the capsule back in the cup, Times caught 1.
// Shots: m09_found_open (the rat in the open with the capsule as Mori comes back), m09_found_caught (back at cp_cover).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const CAPSULE = 'm04_capsule_prop';
const MACHINE = [9.1, 0, 3.41];
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const mori = () => {
  const g = D.region('aiState', { id: 'mori' });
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
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const ctx = () => {
  const g = mori();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} carrying ${player().carrying} focus ${player().focus}, mori ${g ? `${g.state} meter ${g.meter} at ${g.pos[0].toFixed(2)},${g.pos[2].toFixed(2)}` : 'none'}, mission ${M().status} ${M().objective && M().objective.id}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 20);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
const mark = () => D.events().length;
const since = (i) => D.events().slice(i);
const result = {};
try {
  D.timeScale(1);
  const m0 = M();
  if (m0.id !== 'M09' || m0.checkpoint !== 'cp_cover' || (m0.objective && m0.objective.id) !== 'm09_lure') return fail(`not M09 at cp_cover on m09_lure: ${m0.id} ${m0.checkpoint} ${m0.objective && m0.objective.id}`);
  const cover = D.region('anchorPos', { name: 'm09_cover' });
  const cupFront = D.region('anchorPos', { name: 'drop_tobacco_machine' });
  await until('Mori at his post', () => mori() && flat(mori().pos, MACHINE) < 1.2, 6);

  // ---- 1. A squeak from the cover; Mori goes to look.
  const e0 = mark();
  await S.press('squeak');
  await until('Mori to go and look (the lure beat done)', () => M().done.includes('m09_lure'), 4);
  note(`lured: ${ctx()}`);

  // ---- 2. Behind the bikes, out by the bin, to the coin return; the capsule.
  await goto(13.9, 3.75, { sneak: true });
  await goto(12.28, 3.75, { sneak: true });
  await until('Mori out at the noise', () => mori() && mori().pos[0] > 13.9, 20);
  await goto(12.26, 3.3, { sneak: true });
  await goto(11.2, 3.2, { sneak: true });
  await goto(cupFront[0], cupFront[2], { tol: 0.05 });
  await until('the Take prompt (creeping at the cup)', () => {
    if (player().focus === 'm09_take_capsule') return true;
    move(0, 1);
    return false;
  }, 3);
  D.input('move', [0, 0]);
  await S.press('interact');
  await until('the capsule in the mouth', () => player().carrying === CAPSULE, 3);
  note(`took the capsule: ${ctx()}`);

  // ---- 3. Stay in the open: Mori comes back and searches round the machine.
  await until('Mori coming back', () => {
    const g = mori();
    return g && (g.state === 'return' || g.state === 'search') && flat(g.pos, MACHINE) < 3.5;
  }, 45);
  await S.shot('m09_found_open');
  const retry = await until('the catch (retry)', () => since(e0).find((e) => e.type === 'retry'), 40);
  const evs = since(e0);
  const det = evs.find((e) => e.type === 'detected');
  result.found = { retry: retry.data, detectedBy: det?.data?.by ?? null, moriStates: evs.filter((e) => e.type === 'ai:state' && e.data.id === 'mori').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`) };
  note(`found: ${JSON.stringify(result.found)}`);
  if (!det || det.data.by !== 'mori') return fail('Mori did not find the rat (no detected by mori before the retry)');
  if (!['caught', 'capsule_seen'].includes(retry.data.reason) || retry.data.caught !== 1) return fail(`the fail is not a catch: ${JSON.stringify(retry.data)}`);
  await until('the restart', () => since(e0).find((e) => e.type === 'restart'), 10);
  let resultsFrames = 0;
  let toastSeen = null;
  await until('the caught flow to end', () => {
    const u = ui();
    if (u.results !== null || u.screen === 'results') resultsFrames++;
    if (u.hud.toast && toastSeen === null) toastSeen = u.hud.toast;
    return u.retry.phase === 'idle' && M().status === 'running';
  }, 10);
  // P2B-106: the toast is wall clock (1.5 s): on a loaded page it can be gone before a read at a fixed time (sweep 860e0ca
  // read null). Wait for the HUD's own `hud:toast` event after the catch (by wall time, so a shifted event log is fine).
  const toastEv = await until('the reason toast (hud:toast after the catch)', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= retry.w), 5);
  const rec = ui().retry.last;
  await S.waitSim(0.3);
  const m1 = M();
  result.caught = { checkpoint: m1.checkpoint, objective: m1.objective && m1.objective.id, timesCaught: m1.timesCaught, toControlMs: rec.toControlMs, parts: S.retryParts(rec), swap: (({ buildMs, warm }) => ({ buildMs, warm }))(D.region('loadProfile') || {}), toast: toastEv.data.text, toastSeen, at: +flat(pos(), cover).toFixed(3), carrying: player().carrying };
  note(`after the catch: ${JSON.stringify(result.caught)}`);
  if (resultsFrames) return fail('the results page opened on the catch');
  if (result.caught.at > 0.15 || m1.checkpoint !== 'cp_cover' || m1.objective?.id !== 'm09_lure') return fail('the catch did not restart at cp_cover on the lure objective');
  if (m1.timesCaught !== 1) return fail(`timesCaught ${m1.timesCaught}`);
  // P4-052: judged load safe (S.controlBack: the measured time, else the fade on its own clock, else not judged on a
  // loaded machine while under twice the budget).
  const back = await S.controlBack(rec);
  if (back.how !== 'measured') note(`control back: ${back.ok ? back.how : back.reason}`);
  if (!back.ok) return fail(back.reason);
  if (!/^.+ (saw|heard) you with the capsule$/.test(toastEv.data.text)) return fail(`toast reads ${JSON.stringify(toastEv.data.text)}`);
  if (player().carrying !== null) return fail('the capsule is still in the mouth after the restart (it goes back in the cup)');
  await S.shot('m09_found_caught');
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
