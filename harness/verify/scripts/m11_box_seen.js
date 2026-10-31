// M11 "Golden Dragon" (P3-030), the drop into the bagman's cigarette box. Page-side: the body of an async function. The
// scenario starts M11 at cp_duct (in the tin duct over the staff corridor, the capsule back in the mouth). Rules (VERIFY.md
// autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events and
// region('aiState'). No respawn, no teleports, no AI edits.
//   Along the duct into the staff room, out onto the steel cabinet and down onto the desk while the bagman counts, to the
//   cigarette box; then it waits for him to look up from the cash and presses Drop it in while he looks: the drop is seen
//   (bagman_saw_drop), the run fails with capsule_seen through the caught flow (no results page), the rat is back at cp_duct
//   with the capsule in its mouth again, Times caught 1. Shots m11_box_seen_up (the press), m11_box_seen_back (after).
const D = window.__nezumi.debug;
const S = window.__sim;
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
const clearShot = async (name) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  return S.shot(name);
};
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const CAPSULE = 'm04_capsule_prop';
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const bagman = () => {
  const g = D.region('aiState', { id: 'bagman' });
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
  const b = bagman();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} ${player().mode} carrying ${player().carrying} focus ${player().focus}, bagman ${b ? `${b.state} meter ${b.meter.toFixed(2)} seated ${b.seated} counting ${JSON.stringify(b.counting)} age ${b.age.toFixed(1)}` : 'none'}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const goto = async (x, z, tol = 0.06, simSec = 20) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    D.input('sneak', true);
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    move(x - p[0], z - p[2]);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
};
const onTop = (h) => () => player().mode === 'ground' && Math.abs(pos()[1] - h) < 0.04;
const headDown = (sec) => () => {
  const b = bagman();
  const c = b?.counting;
  return !!b && !!c && c.eyesDown && !c.up && c.start - b.age >= sec && b.meter < 0.05;
};

try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M11' || m0.checkpoint !== 'cp_duct') return fail(`not M11 at cp_duct: ${m0.id} ${m0.checkpoint}`);
  await until('the capsule in the mouth', () => player().carrying === CAPSULE, 5);
  await until('the bagman at his desk', () => bagman()?.seated === true, 10);
  note(`at cp_duct: ${ctx()}`);
  // Along the duct (sneaking over the staff room), out of its end onto the cabinet, to its edge over the desk.
  await goto(19.23, 8.3, 0.06, 30);
  await goto(19.5, 8.3, 0.08, 8);
  await until('on the cabinet', onTop(1.8), 4);
  await goto(19.32, 8.45, 0.05, 6);
  await until('the bagman counting, head down', headDown(3.4), 60);
  await goto(19.3, 8.82, 0.08, 6);
  await until('on the desk', onTop(0.72), 4);
  await goto(18.69, 8.99, 0.04, 8);
  await until('the Drop it in prompt', () => player().focus === 'm11_cig_box', 3);
  note(`at the box: ${ctx()}`);
  // He looks up from the cash: Drop it in, now, under his eyes.
  await until('the bagman looks up', () => {
    const c = bagman()?.counting;
    return !!c && !c.eyesDown;
  }, 20);
  const e0 = D.events().length;
  const t0 = S.clock().t;
  D.input('interact', true);
  await S.frames(2);
  D.input('interact', false);
  await S.shot('m11_box_seen_up');
  const after = () => D.events().filter((e) => e.t >= t0 - 0.05);
  const retry = await until('the capsule_seen retry', () => after().find((e) => e.type === 'retry'), 6);
  const saw = after().find((e) => e.type === 'bagman_saw_drop');
  const seen = after().find((e) => e.type === 'capsule_seen');
  note(`retry ${JSON.stringify(retry.data)}; bagman_saw_drop ${JSON.stringify(saw?.data ?? null)}; capsule_seen ${JSON.stringify(seen?.data ?? null)}; events since ${e0}`);
  if (retry.data.reason !== 'capsule_seen') return fail(`the run failed with reason ${retry.data.reason}, not capsule_seen`);
  if (!saw || !seen) return fail('no bagman_saw_drop and capsule_seen mission events before the retry');
  if (after().some((e) => e.type === 'capsule_delivered' || (e.type === 'objective_complete' && e.data?.id === 'm11_box'))) return fail('the capsule went in under his eyes');
  let resultsFrames = 0;
  await until('the caught flow to end', () => {
    const u = ui();
    if (u.results !== null || u.screen === 'results') resultsFrames++;
    return u.retry.phase === 'idle' && M().status === 'running';
  }, 10);
  await S.waitSim(0.3);
  const m1 = M();
  if (resultsFrames) return fail('the results page opened on the catch');
  // (P5-075: cp_duct restarts in the duct on the crawl step, its marker at the duct's lit end.)
  if (m1.checkpoint !== 'cp_duct' || m1.objective?.id !== 'm11_crawl') return fail(`not back at cp_duct on the crawl objective: ${m1.checkpoint} ${m1.objective?.id}`);
  if (m1.timesCaught !== 1) return fail(`the drop under his eyes must count as a catch: timesCaught ${m1.timesCaught}`);
  await until('the capsule back in the mouth after the restart', () => player().carrying === CAPSULE, 3);
  await clearShot('m11_box_seen_back');
  note(`after the catch: ${ctx()}, checkpoint ${m1.checkpoint}, timesCaught ${m1.timesCaught}`);
  return { ok: true, log, summary: { retry: retry.data, saw: saw.data, timesCaught: m1.timesCaught } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('interact', false);
  D.timeScale(1);
}
