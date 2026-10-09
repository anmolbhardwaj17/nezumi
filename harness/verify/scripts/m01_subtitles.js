// The subtitle box must never cover the rat. Starts M01 (Haru wakes and talks at the spawn), waits for the box, lets the
// camera ease, and takes a shot named by window.__subShot. The shot step itself fails the scenario when the rat's screen
// box and the subtitle box overlap (harness/bin/browser.mjs, debug.region('ratScreen')).
// Timing (P2-122): waits are a game condition or sim time (window.__sim); the shot holds the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
try {
  await D.startMission('M01');
  const box = () => document.querySelector('.subtitle-box');
  await S.until('a subtitle line at the M01 start', () => box() && !box().hidden, 15).catch(() => null);
  if (!box() || box().hidden) return { ok: false, reason: 'no subtitle line played at the M01 start', log };
  await S.waitSim(1.4);
  const r = D.region('ratScreen');
  const q = box().getBoundingClientRect();
  log.push(`viewport ${window.innerWidth}x${window.innerHeight} rat ${JSON.stringify(r)} box ${Math.round(q.top)}..${Math.round(q.bottom)} text "${box().textContent.slice(0, 40)}"`);
  if (!r || !r.visible) return { ok: false, reason: 'the rat is not on screen at the M01 start', log };
  await S.shot(window.__subShot || 'm01_subtitles');
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
