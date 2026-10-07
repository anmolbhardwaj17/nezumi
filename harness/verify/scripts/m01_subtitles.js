// The subtitle box must never cover the rat. Starts M01 (Haru wakes and talks at the spawn), waits for the box, lets the
// camera ease, and takes a shot named by window.__subShot. The shot step itself fails the scenario when the rat's screen
// box and the subtitle box overlap (harness/bin/browser.mjs, debug.region('ratScreen')).
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
try {
  await D.startMission('M01');
  const t0 = performance.now();
  const box = () => document.querySelector('.subtitle-box');
  while (performance.now() - t0 < 15000 && (!box() || box().hidden)) await sleep(80);
  if (!box() || box().hidden) return { ok: false, reason: 'no subtitle line played at the M01 start', log };
  await sleep(1400);
  const r = D.region('ratScreen');
  const q = box().getBoundingClientRect();
  log.push(`viewport ${window.innerWidth}x${window.innerHeight} rat ${JSON.stringify(r)} box ${Math.round(q.top)}..${Math.round(q.bottom)} text "${box().textContent.slice(0, 40)}"`);
  if (!r || !r.visible) return { ok: false, reason: 'the rat is not on screen at the M01 start', log };
  await window.__shot(window.__subShot || 'm01_subtitles');
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
