// P7-255: the opening's first shot (CH1_intro_s1; P7-305: a close, low dolly down the shotengai in the rain onto Haru) from New Game. Page side
// (async function body), run by shoot.mjs --script on the title. Not lockstep: the frames are timed on the wall clock.
//   - stills ch1s1_t15, _t30, _t45 at 1.5, 3 and 4.5 s of the shot's clock (P7-305 attempt 2: none in a judged second; a
//     still's checks and screenshot block the page on a loaded machine, and the exact strip is p7_305_strip's, lockstep);
//   - the gap probe: a requestAnimationFrame recorder from New Game on; the longest frozen frame (an interval that starts on
//     a seen frame: the loading screen gone, the fade under 1) in the first 1 s s1 is seen, and in the first 1 s s2 is seen
//     after the rooftops to shotengai load under the black dip; the cost hidden under the cover and the dip is logged;
//   - s1 is not a painted still, its camera did not fall back, and Haru is drawn in frame at its end.
// FAILS on a frozen frame over 100 ms in either first second.
// P7-258: s2's region (the shotengai) is built and warmed ahead during s1, so FAILS also on a cut dip over 800 ms or a frozen
// frame over 50 ms in either first second (`window.__p7255lim` = {dip, stall} overrides; the scenario p7_255_s1).
// P7-305: s1 and s2 are both in the shotengai now, so the cut is a plain cut with no dip (black 0 ms); s2's first second is
// judged from its first seen frame. A dip, if s1 moves to another region again, is judged as before.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const frames = [];
let rec = true;
const tick = () => {
  const c = cut();
  const u = ui();
  frames.push({ w: performance.now(), shot: c.shot, fade: c.view ? c.view.fade : 1, playing: c.playing, waiting: c.waiting, load: u.loading ? u.loading.visible : null, t: c.t });
  if (rec) requestAnimationFrame(tick);
};
const fail = (reason) => ({ ok: false, reason, log });
try {
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  requestAnimationFrame(tick);
  await S.key('Enter');
  await S.until('s1', () => cut().playing && cut().shot === 'CH1_intro_s1', 60, { paused: true, wallMs: 90000 });
  const rec0 = cut().shots.find((s) => s.id === 'CH1_intro_s1');
  note(`s1: still ${rec0.still}, fallback ${rec0.fallback}, clear ${rec0.clear}, region ${D.state().region}`);
  if (rec0.still) return fail('s1 is still a painted card');
  if (rec0.fallback !== 'none') return fail(`s1 camera fell back to ${rec0.fallback}`);
  // P7-305 attempt 2: stills only between s1's first second and the cut (1.5, 3, 4.5 s of the shot's clock), each taken only
  // while it is on time, and timed: a judged frame under a still is logged apart (the harness blocked it, not the game).
  const stills = [];
  await S.until('s1 seen', () => cut().shot !== 'CH1_intro_s1' || ui().loading.visible === false, 30, { wallMs: 30000 });
  for (const at of [1.5, 3, 4.5]) {
    await S.until(`s1 at ${at}`, () => cut().shot !== 'CH1_intro_s1' || cut().shotT >= at, 30, { wallMs: 30000 });
    if (cut().shot !== 'CH1_intro_s1') break;
    if (cut().shotT > at + 0.4) { note(`still at ${at} s skipped: the shot is at ${cut().shotT.toFixed(2)} s`); continue; }
    const a = performance.now();
    await window.__shot(`ch1s1_t${String(at * 10).padStart(2, '0')}`);
    const b = D.region('ratPoints');
    note(`t ${cut().shotT}: fade ${cut().view.fade.toFixed(2)}, caption ${JSON.stringify((cut().view.captions || []).map((k) => k.text))}${b ? `, rat ${JSON.stringify(b).slice(0, 160)}` : ''}`);
    stills.push([a, performance.now()]);
  }
  // P7-305: judged from the recorder (every frame), so a slow screenshot on a loaded machine cannot step past all of s2.
  const s2Shown = (f) => f.shot === 'CH1_intro_s2' && !f.waiting && f.fade < 0.05;
  await S.until('s2 shows', () => s2Shown({ shot: cut().shot, waiting: cut().waiting, fade: cut().view.fade }) || frames.some(s2Shown), 60, { wallMs: 60000 });
  await S.waitSim(1);
  rec = false;
  // The gap probe. A frame is seen when the cutscene is up, the loading screen gone and the fade under 1. A stall the player
  // sees is an interval that starts on a seen frame (the picture froze); one that starts on a black or covered frame only
  // holds the black a moment longer (reported as the hidden cost).
  const seen = (f) => f.playing && f.load === false && f.fade < 0.999;
  const gaps = frames.slice(1).map((f, i) => ({ ...f, ms: f.w - frames[i].w, from: frames[i] }));
  const sorted = gaps.map((g) => g.ms).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1] ?? 0;
  const firstShow = gaps.findIndex((g) => g.shot === 'CH1_intro_s1' && seen(g));
  const w0 = firstShow >= 0 ? gaps[firstShow].w : 0;
  // A frame that overlaps a still's checks and screenshot is the harness's, not the game's: logged, not judged.
  const underStill = (g) => stills.some(([a, b]) => g.from.w < b && g.w > a);
  const harness = gaps.filter(underStill);
  const first = gaps.filter((g, i) => i > firstShow && seen(g.from) && g.from.w - w0 <= 1000 && !underStill(g));
  const firstWorst = Math.max(0, ...first.map((g) => g.ms));
  const hidden0 = Math.max(0, ...gaps.filter((g, i) => i <= firstShow && g.playing).map((g) => g.ms));
  const cutAt = gaps.findIndex((g) => g.shot === 'CH1_intro_s1' && g.waiting);
  const s2At = gaps.findIndex((g) => g.shot === 'CH1_intro_s2' && seen(g));
  const lift = cutAt < 0 ? s2At : gaps.findIndex((g, i) => i > cutAt && g.shot === 'CH1_intro_s2' && seen(g));
  const after = lift >= 0 ? gaps.filter((g, i) => i > lift && seen(g.from) && g.from.w - gaps[lift].w <= 1000 && !underStill(g)) : [];
  const harnessWorst = Math.max(0, ...harness.map((g) => g.ms));
  if (harness.length) note(`stills ${stills.length} (${stills.map(([a, b]) => `${(b - a).toFixed(0)} ms`).join(', ')}): ${harness.length} frames under them, longest ${harnessWorst.toFixed(0)} ms (not judged)`);
  const cutWorst = Math.max(0, ...after.map((g) => g.ms));
  const hidden1 = cutAt >= 0 && lift >= 0 ? Math.max(0, ...gaps.slice(cutAt, lift + 1).map((g) => g.ms)) : null;
  // No wait at the cut (the same region): a plain cut, 0 ms of black.
  const dipMs = lift >= 0 && cutAt >= 0 ? gaps[lift].w - gaps[cutAt].w : lift >= 0 && cutAt < 0 ? 0 : null;
  note(`frames ${gaps.length}, median ${median.toFixed(1)} ms; s1 first seen second: ${first.length} frames, longest ${firstWorst.toFixed(1)} ms (hidden under the cover before it: longest ${hidden0.toFixed(0)} ms); cut to s2: black ${dipMs === null ? '-' : dipMs.toFixed(0)} ms (longest hidden frame ${hidden1 === null ? '-' : hidden1.toFixed(0)} ms), then longest ${cutWorst.toFixed(1)} ms in the first second seen`);
  const lim = Object.assign({ dip: 800, stall: 50 }, window.__p7255lim || {});
  const prof = D.region('loadProfile');
  if (prof) note(`the cut's swap (ms): ${['region', 'buildMs', 'hooksMs', 'texWaitMs', 'nav', 'playerRest', 'setScene', 'warm', 'dispose'].map((k) => `${k} ${prof[k]}`).join(', ')}`);
  const ch = D.audio('state').chatter;
  if (ch) note(`chatter: ${ch.lines} lines, ${ch.preparedHits} of them prepared under the cover (${ch.prepared} prepared), longest start ${ch.msMax} ms`);
  const aheads = D.region('cutAhead');
  if (aheads) note(`look aheads: ${JSON.stringify(aheads.log.map((l) => ({ id: l.id, mode: l.mode, ready: l.ready, skipped: l.skipped, gpuMB: l.gpuMB, peakMB: l.peakMB })))}`);
  if (firstShow < 0) return fail('s1 never showed');
  if (firstWorst > lim.stall) return fail(`a ${firstWorst.toFixed(0)} ms frozen frame in the first second of s1`);
  if (cutWorst > lim.stall) return fail(`a ${cutWorst.toFixed(0)} ms frozen frame in the first second of s2 after the dip`);
  if (dipMs === null || dipMs > lim.dip) return fail(`the cut to s2 was ${dipMs === null ? 'not seen' : `${dipMs.toFixed(0)} ms`} of black (limit ${lim.dip} ms)`);
  return { ok: true, log, summary: { medianMs: median, firstWorstMs: firstWorst, cutWorstMs: cutWorst, hiddenStartMs: hidden0, hiddenCutMs: hidden1, dipMs } };
} catch (e) {
  rec = false;
  return fail(String(e && e.message ? e.message : e));
}
