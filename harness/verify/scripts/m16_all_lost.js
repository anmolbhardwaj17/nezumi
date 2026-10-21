// M16 "White Vans" (P3-031): the mission fails only when all four pups are lost. Page-side: the body of an async function.
// The scenario starts M16 at cp_nests. Rules (VERIFY.md autopilot): the rat is driven ONLY through
// window.__nezumi.debug.input; the script reads state and events. Staging: the four catches go through the same staging
// command as pup_group (region('pupLine', {op: 'grab'}): the `escort:grabbed` a guard's catch of a pup raises).
//   Haru squeaks by the nest crate and the pups come. One, two, three pups taken: each is lost to the van (pup_lost_van),
//   the HUD counts them, the mission runs on. The fourth: the run fails (pups_all_lost, reason pups_lost) through the caught flow, the toast
//   "The van took every pup", no results page, back at cp_nests with the four pups in their nests again. Shots
//   m16_all_lost_three (three lost, still running), m16_all_lost_back (after the restart).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const line = () => D.region('pupLine');
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const men = () => (D.region('aiState') || []).filter((g) => g.id.startsWith('pest_'));
const ctx = () => `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))} | pups ${JSON.stringify(line()?.counts)} | ${M().status} ${M().objective?.id}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};

try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M16' || m0.checkpoint !== 'cp_nests') return fail(`not M16 at cp_nests: ${m0.id} ${m0.checkpoint}`);
  await until('the pups in their nests', () => line()?.counts?.home === 4, 5);
  await until('the men at the van', () => men().length === 2 && men().every((g) => flat(g.pos, pos()) > 6 && g.pos[0] > pos()[0]), 20);
  await until('the squeak ready', () => (player().squeakCooldown ?? 0) <= 0, 6);
  D.input('squeak', true);
  await S.frames(3);
  D.input('squeak', false);
  await until('two pups with Haru', () => (line()?.counts?.line ?? 0) >= 2, 10);
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);
  for (const [i, id] of ['pup1', 'pup2', 'pup3'].entries()) {
    D.region('pupLine', { op: 'grab', id });
    await until(`${id} lost to the van`, () => since().filter((e) => e.type === 'pup_lost_van').length === i + 1, 3);
  }
  await S.waitSim(0.5);
  const hud3 = ui().hud.pups;
  if (M().status !== 'running' || since().some((e) => e.type === 'retry')) return fail(`three pups lost must not fail the run: ${M().status}`);
  if (!hud3 || hud3.lost !== 3) return fail(`the HUD chip does not show three lost: ${JSON.stringify(hud3)}`);
  await S.shot('m16_all_lost_three');
  note(`three lost: ${ctx()} hud ${JSON.stringify(hud3)}`);
  D.region('pupLine', { op: 'grab', id: 'pup4' });
  const retry = await until('the run to fail', () => since().find((e) => e.type === 'retry'), 6);
  const all = since().find((e) => e.type === 'pups_all_lost');
  const toast = await until('the toast', () => since().find((e) => e.type === 'hud:toast'), 6);
  note(`retry ${JSON.stringify(retry.data)}; pups_all_lost ${JSON.stringify(all?.data ?? null)}; toast ${JSON.stringify(toast.data)}`);
  if (retry.data.reason !== 'pups_lost') return fail(`the run failed with reason ${retry.data.reason}, not pups_lost`);
  if (!all) return fail('no pups_all_lost mission event before the retry');
  if (!String(toast.data?.text ?? '').includes('The van took every pup')) return fail(`toast text ${JSON.stringify(toast.data)}`);
  let resultsFrames = 0;
  await until('the caught flow to end', () => {
    const u = ui();
    if (u.results !== null || u.screen === 'results') resultsFrames++;
    return u.retry.phase === 'idle' && M().status === 'running';
  }, 10);
  await S.waitSim(0.5);
  const m1 = M();
  if (resultsFrames) return fail('the results page opened on the fail');
  if (m1.checkpoint !== 'cp_nests' || m1.objective?.id !== 'm16_gather') return fail(`not back at cp_nests on the gather objective: ${m1.checkpoint} ${m1.objective?.id}`);
  if (m1.timesCaught !== 0) return fail(`losing the pups is not a catch of Haru: timesCaught ${m1.timesCaught}`);
  await until('the four pups back in their nests', () => line()?.counts?.home === 4 && line()?.counts?.lost === 0, 5);
  await until('the black overlay clear', () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  await S.shot('m16_all_lost_back');
  note(`after the restart: ${ctx()}`);
  return { ok: true, log, summary: { retry: retry.data, toast: toast.data, hud3 } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.input('move', [0, 0]);
  D.input('squeak', false);
  D.timeScale(1);
}
