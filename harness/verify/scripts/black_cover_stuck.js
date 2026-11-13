// P7-227: a full screen cover that something put up and nothing took down clears by itself (src/ui/blackGuard.ts). M01 in
// play; each cover is forced up with nothing to take it down (debug `ui('blackGuard', {force})`): the black fade overlay,
// the black dip of a story change to the loaded region (`loading.dipping`: HUD off, input blocked), the held frame and the
// cutscene view's fade. Each must be gone within its limit (4 to 6 s) plus a second, and the screen back in play.
// Page-side: the body of an async function. Negative control: NEZUMI_QUERY=blackguard=0 turns the guard off: must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const bg = (a) => D.ui('blackGuard', a || {});
const cover = (id) => bg().covers.find((c) => c.id === id);
const wallWait = (ms) => new Promise((r) => setTimeout(r, ms));
const LIMIT = { fade: 6000, dip: 6000, freeze: 6000, cutscene: 4000 };
try {
  await D.startMission('M01');
  await S.until('M01 playable', () => D.mission('state').status === 'running' && D.ui('state').screen === 'play', 30, { wallMs: 90000 });
  await S.waitSim(1);
  note(`guard ${bg().off ? 'OFF (negative control)' : 'on'}`);
  const problems = [];
  for (const id of ['fade', 'dip', 'freeze', 'cutscene']) {
    bg({ force: id });
    const t0 = performance.now();
    while (!cover(id).on && performance.now() - t0 < 2000) await wallWait(50);
    if (!cover(id).on) {
      problems.push(`${id}: the forced cover never went up`);
      continue;
    }
    if (id === 'fade' || id === 'dip') {
      await wallWait(1200);
      await window.__shot(`black_cover_stuck_${id}`);
    }
    const limit = LIMIT[id] + 1500;
    while (cover(id).on && performance.now() - t0 < limit) await wallWait(100);
    const ms = Math.round(performance.now() - t0);
    if (cover(id).on) {
      problems.push(`${id}: still up after ${ms} ms (limit ${limit})`);
      note(`${id}: STILL UP after ${ms} ms, covers ${JSON.stringify(bg().covers)}`);
      continue;
    }
    // The fade lifts over 300 ms; then the screen must be play again.
    const t1 = performance.now();
    while (D.ui('state').screen !== 'play' && performance.now() - t1 < 3000) await wallWait(50);
    note(`${id}: cleared ${ms} ms after it went up; screen ${D.ui('state').screen}`);
    if (D.ui('state').screen !== 'play') problems.push(`${id}: the screen is ${D.ui('state').screen} after the clear, not play`);
    await wallWait(500);
  }
  note(`cleared: ${JSON.stringify(bg().cleared)}`);
  await S.waitSim(0.3);
  await window.__shot('black_cover_cleared');
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
