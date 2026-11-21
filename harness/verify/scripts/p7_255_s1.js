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
// P7-305 attempt 3: stills only at 1.5 and 3 s of the shot's clock, each at least 1.2 s of wall clock after s1 is first seen
// and ending before the cut minus 0.5 s (none in or next to a judged second: the exact strip, 4.5 s included, is p7_305_strip's).
// P7-314: the cut frame and the s1 tail are judged too. The frame that ends on s2's first seen frame (a plain cut: the interval
// from s1's last frame; `gaps[lift]`) counts against the 50 ms stall limit with the first second of s2, and any frame over
// 100 ms between s1's first second and the cut that is not under a still FAILS (`lim.tail`). Negative control: NEZUMI_QUERY=
// p7255block=80 blocks the main thread 80 ms in every frame of s1's last 0.1 s (`?p7255block=<ms>`, read from the page's query;
// off by default), so the cut frame is over 50 ms and the scenario must FAIL.
// Instrumented: the game's frame trace (`region('frameTrace')`: per frame CPU parts, three's program, texture and geometry
// counts) and the page's long tasks, so every frame over 33 ms after New Game is logged with its shot, shot clock, whether a
// still overlapped it, and what ran in it (programs or textures made, the CPU part, events).
// P7-395: s2 and s2b are cut; the shot after s1 is s4 (the noren), still in the shotengai, so still a plain cut. The
// checks below call it s2 as before (the next shot).
const NEXT_SHOT = 'CH1_intro_s4';
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const frames = [];
let rec = true;
const block = Number(new URLSearchParams(location.search).get('p7255block')) || 0;
const tick = () => {
  // One state read a frame (it builds the whole UI state: two cost the frame they judge).
  const u = ui();
  const c = u.cutscene;
  frames.push({ w: performance.now(), shot: c.shot, fade: c.view ? c.view.fade : 1, playing: c.playing, waiting: c.waiting, load: u.loading ? u.loading.visible : null, t: c.t, st: c.shotT });
  // Negative control only (?p7255block=<ms>): stall the frame after s1's last frames, so the cut frame is over the limit.
  if (block && c.shot === 'CH1_intro_s1' && c.shotT >= SHOT_LEN - 0.1) { const e = performance.now() + block; while (performance.now() < e) { /* busy */ } }
  if (rec) requestAnimationFrame(tick);
};
const fail = (reason) => ({ ok: false, reason, log });
const longTasks = [];
let lto = null;
try {
  lto = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push({ a: e.startTime, b: e.startTime + e.duration }); });
  lto.observe({ type: 'longtask', buffered: false });
} catch { lto = null; }
// Long animation frames (Chrome): a frame's script, style and layout parts; a gap with none was not the main thread's.
const loafs = [];
let loo = null;
try {
  loo = new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      const top = (e.scripts || []).slice().sort((x, y) => y.duration - x.duration)[0];
      loafs.push({ a: e.startTime, b: e.startTime + e.duration, render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0, style: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0, top: top ? `${(top.invoker || top.name || '?').slice(0, 40)} ${top.duration.toFixed(0)}` : '' });
    }
  });
  loo.observe({ type: 'long-animation-frame', buffered: false });
} catch { loo = null; }
const SHOT_LEN = 6.2;
try {
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  D.region('frameTrace', { on: true });
  requestAnimationFrame(tick);
  await S.key('Enter');
  await S.until('s1', () => cut().playing && cut().shot === 'CH1_intro_s1', 60, { paused: true, wallMs: 90000 });
  const rec0 = cut().shots.find((s) => s.id === 'CH1_intro_s1');
  note(`s1: still ${rec0.still}, fallback ${rec0.fallback}, clear ${rec0.clear}, region ${D.state().region}`);
  if (rec0.still) return fail('s1 is still a painted card');
  if (rec0.fallback !== 'none') return fail(`s1 camera fell back to ${rec0.fallback}`);
  // P7-305 attempt 3: stills at 1.5 and 3 s of the shot's clock only, each at least 1.2 s of wall clock after s1's first seen
  // frame and done before the cut minus 0.5 s, so no still lands in or next to a judged second. Timed and logged.
  const stills = [];
  let keys0 = null;
  const seenNow = (f) => f.playing && f.load === false && f.fade < 0.999 && f.shot === 'CH1_intro_s1';
  await S.until('s1 seen', () => cut().shot !== 'CH1_intro_s1' || frames.some(seenNow), 30, { wallMs: 30000 });
  const seenW = (frames.find(seenNow) || { w: performance.now() }).w;
  for (const at of [1.5, 3]) {
    await S.until(`s1 at ${at}`, () => cut().shot !== 'CH1_intro_s1' || (cut().shotT >= at && performance.now() - seenW >= 1200), 30, { wallMs: 30000 });
    if (cut().shot !== 'CH1_intro_s1') break;
    const st0 = cut().shotT;
    if (st0 > at + 0.6 || st0 > SHOT_LEN - 2.5) { note(`still at ${at} s skipped: the shot is at ${st0.toFixed(2)} s`); continue; }
    const a = performance.now();
    // The program keys under the first still's cover (not a judged frame): the ones made later are listed at the end.
    if (!keys0) keys0 = new Set((D.region('memory') || {}).programKeys || []);
    await window.__shot(`ch1s1_t${String(at * 10).padStart(2, '0')}`);
    const st1 = cut().shot === 'CH1_intro_s1' ? cut().shotT : SHOT_LEN;
    const b = D.region('ratPoints');
    note(`still ${at}: shot clock ${st0.toFixed(2)} to ${st1.toFixed(2)} s, wall ${(a - seenW).toFixed(0)} to ${(performance.now() - seenW).toFixed(0)} ms after s1 seen; fade ${cut().view.fade.toFixed(2)}, caption ${JSON.stringify((cut().view.captions || []).map((k) => k.text))}${b ? `, rat ${JSON.stringify(b).slice(0, 120)}` : ''}`);
    stills.push([a, performance.now()]);
    if (st1 > SHOT_LEN - 0.5) note(`still at ${at} s ended at ${st1.toFixed(2)} s, inside the cut's last 0.5 s`);
  }
  // P7-305: judged from the recorder (every frame), so a slow screenshot on a loaded machine cannot step past all of s2.
  const s2Shown = (f) => f.shot === NEXT_SHOT && !f.waiting && f.fade < 0.05;
  await S.until('s2 shows', () => s2Shown({ shot: cut().shot, waiting: cut().waiting, fade: cut().view.fade }) || frames.some(s2Shown), 60, { wallMs: 60000 });
  await S.waitSim(1);
  // A second of wall clock after s2 shows, whatever the sim does.
  await new Promise((r) => setTimeout(r, 1100));
  rec = false;
  const trace = D.region('frameTrace', { on: false }) || [];
  try { lto && lto.disconnect(); loo && loo.disconnect(); } catch { /* none */ }
  const events = (D.events() || []).filter((e) => e.w >= frames[0].w);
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
  const s2At = gaps.findIndex((g) => g.shot === NEXT_SHOT && seen(g));
  const lift = cutAt < 0 ? s2At : gaps.findIndex((g, i) => i > cutAt && g.shot === NEXT_SHOT && seen(g));
  // P7-314: from the cut frame itself (`i >= lift`): in a plain cut its interval starts on s1's last seen frame, so the cut
  // frame counts; after a dip it starts on a covered frame and is not judged here.
  const after = lift >= 0 ? gaps.filter((g, i) => i >= lift && seen(g.from) && g.from.w - gaps[lift].w <= 1000 && !underStill(g)) : [];
  // P7-314: the s1 tail, from s1's first second to the cut: a frame over 100 ms not under a still.
  const tail = gaps.filter((g, i) => i > firstShow && (lift < 0 || i < lift) && g.shot === 'CH1_intro_s1' && seen(g.from) && g.from.w - w0 > 1000 && !underStill(g));
  const tailWorst = Math.max(0, ...tail.map((g) => g.ms));
  const harnessWorst = Math.max(0, ...harness.map((g) => g.ms));
  if (harness.length) note(`stills ${stills.length} (${stills.map(([a, b]) => `${(b - a).toFixed(0)} ms`).join(', ')}): ${harness.length} frames under them, longest ${harnessWorst.toFixed(0)} ms (not judged)`);
  const cutWorst = Math.max(0, ...after.map((g) => g.ms));
  // P7-305 attempt 3, the instrumented list: every frame over 33 ms from s1's first seen frame to 1 s after s2 shows, with
  // its frame index, shot and shot clock, whether a still overlapped it or ended within 150 ms before it, and what the
  // game's frames that ended inside it did (CPU ms and its biggest part, programs, textures and geometries made), the long
  // tasks in it and the events that fired in it. Judged ones (in a first seen second, under no still) are marked J.
  const judged = new Set([...first, ...after, ...tail.filter((g) => g.ms > 100)]);
  const nearStill = (g) => stills.some(([a, b]) => g.from.w < b + 150 && g.w > a - 150);
  const endW = lift >= 0 ? gaps[lift].w + 1000 : Infinity;
  let prev = trace.find((t) => t.w <= (firstShow >= 0 ? gaps[firstShow].from.w : 0)) || trace[0];
  const flagged = [];
  gaps.forEach((g, i) => {
    if (i < firstShow || g.from.w > endW || g.ms <= 33) return;
    const inside = trace.filter((t) => t.w > g.from.w && t.w <= g.w);
    const before = trace.filter((t) => t.w <= g.from.w).pop() || prev;
    const last = inside[inside.length - 1] || before;
    const big = inside.map((t) => { const top = Object.entries(t.parts).sort((x, y) => y[1] - x[1])[0]; return `${t.ms.toFixed(0)} ms (${top ? `${top[0]} ${top[1].toFixed(0)}` : '-'}${t.ev ? `; handlers ${Object.entries(t.ev).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''})`; }).join(' + ') || 'no game frame';
    const lt = longTasks.filter((t) => t.a < g.w && t.b > g.from.w).map((t) => `${(t.b - t.a).toFixed(0)} ms`).join(', ') || 'none';
    const lf = loafs.filter((t) => t.a < g.w && t.b > g.from.w).map((t) => `${(t.b - t.a).toFixed(0)} ms (render step ${t.render.toFixed(0)}, style and layout ${t.style.toFixed(0)}${t.top ? `, ${t.top}` : ''})`).join('; ') || 'none (the main thread was free: GPU or compositor)';
    const ev = events.filter((e) => e.w > g.from.w && e.w <= g.w).map((e) => (e.type === 'noise:emit' ? `noise ${JSON.stringify(e.data).slice(0, 90)}` : e.type)).slice(0, 6).join(', ') || 'none';
    flagged.push(`${judged.has(g) ? 'J' : '-'} frame ${i + 1} ${g.ms.toFixed(0)} ms, ${g.shot} at ${Number(g.st || 0).toFixed(2)} s${underStill(g) ? ', under a still' : nearStill(g) ? ', next to a still' : ''}: game ${big}; programs +${last && before ? last.prog - before.prog : '?'}, textures +${last && before ? last.tex - before.tex : '?'}, geometries +${last && before ? last.geo - before.geo : '?'}; long tasks ${lt}; long frames ${lf}; events ${ev}`);
    prev = last;
  });
  const worstOf = (arr) => { const g = arr.reduce((m, x) => (x.ms > (m ? m.ms : -1) ? x : m), null); return g ? `${g.ms.toFixed(1)} ms at ${g.shot} ${Number(g.st || 0).toFixed(2)} s (frame ${gaps.indexOf(g) + 1})` : '-'; };
  note(`worst judged frames: s1 first second ${worstOf(first)}; s2 cut frame and first second ${worstOf(after)}; s1 tail ${worstOf(tail)}`);
  const progAt = (w) => (trace.filter((t) => t.w <= w).pop() || { prog: '?', tex: '?' });
  if (lift >= 0) { const p0 = progAt(gaps[lift].from.w), p1 = progAt(endW); note(`programs at the cut ${p0.prog} then ${p1.prog} 1 s later; textures ${p0.tex} then ${p1.tex}`); }
  if (keys0) {
    const made = ((D.region('memory') || {}).programKeys || []).filter((k) => !keys0.has(k));
    // Each new key against the closest key of the same program name made before (only the parts that differ).
    const diff = (k) => {
      const name = k.split('|')[0];
      const twins = [...keys0].filter((o) => o.split('|')[0] === name);
      if (!twins.length) return `${name} (new name)`;
      const a = k.split(',');
      const diffs = twins.map((t) => { const b = t.split(','); return a.map((v, i) => (v !== b[i] ? `#${i} ${b[i]}>${v}` : null)).filter(Boolean); }).sort((x, y) => x.length - y.length);
      return `${name} (${twins.length} made before; the closest differs in ${diffs[0].slice(0, 8).join(' ')})`;
    };
    note(`programs made after the first still: ${made.length}${made.length ? `: ${made.map(diff).join(' / ')}` : ''}`);
  }
  note(`next views drawn ahead: ${JSON.stringify(cut().prewarmed || [])}`);
  note(`frames over 33 ms after s1 is seen: ${flagged.length}${flagged.length ? '' : ' (none)'}`);
  for (const f of flagged.slice(0, 20)) note(f);
  const hidden1 = cutAt >= 0 && lift >= 0 ? Math.max(0, ...gaps.slice(cutAt, lift + 1).map((g) => g.ms)) : null;
  // No wait at the cut (the same region): a plain cut, 0 ms of black.
  const dipMs = lift >= 0 && cutAt >= 0 ? gaps[lift].w - gaps[cutAt].w : lift >= 0 && cutAt < 0 ? 0 : null;
  note(`frames ${gaps.length}, median ${median.toFixed(1)} ms; s1 first seen second: ${first.length} frames, longest ${firstWorst.toFixed(1)} ms (hidden under the cover before it: longest ${hidden0.toFixed(0)} ms); cut to s2: black ${dipMs === null ? '-' : dipMs.toFixed(0)} ms (longest hidden frame ${hidden1 === null ? '-' : hidden1.toFixed(0)} ms), then longest ${cutWorst.toFixed(1)} ms from the cut frame through the first second seen; s1 tail longest ${tailWorst.toFixed(1)} ms (${tail.length} frames)`);
  const lim = Object.assign({ dip: 800, stall: 50, tail: 100 }, window.__p7255lim || {});
  const prof = D.region('loadProfile');
  if (prof) note(`the cut's swap (ms): ${['region', 'buildMs', 'hooksMs', 'texWaitMs', 'nav', 'playerRest', 'setScene', 'warm', 'dispose'].map((k) => `${k} ${prof[k]}`).join(', ')}`);
  const ch = D.audio('state').chatter;
  if (ch) note(`chatter: ${ch.lines} lines, ${ch.preparedHits} of them prepared under the cover (${ch.prepared} prepared), longest start ${ch.msMax} ms`);
  const aheads = D.region('cutAhead');
  if (aheads) note(`look aheads: ${JSON.stringify(aheads.log.map((l) => ({ id: l.id, mode: l.mode, ready: l.ready, skipped: l.skipped, gpuMB: l.gpuMB, peakMB: l.peakMB })))}`);
  if (firstShow < 0) return fail('s1 never showed');
  if (firstWorst > lim.stall) return fail(`a ${firstWorst.toFixed(0)} ms frozen frame in the first second of s1`);
  if (cutWorst > lim.stall) return fail(`a ${cutWorst.toFixed(0)} ms frozen frame on the cut frame or in the first second of s2`);
  if (tailWorst > lim.tail) return fail(`a ${tailWorst.toFixed(0)} ms frozen frame in s1 after its first second (limit ${lim.tail} ms)`);
  if (dipMs === null || dipMs > lim.dip) return fail(`the cut to s2 was ${dipMs === null ? 'not seen' : `${dipMs.toFixed(0)} ms`} of black (limit ${lim.dip} ms)`);
  return { ok: true, log, summary: { medianMs: median, firstWorstMs: firstWorst, cutWorstMs: cutWorst, tailWorstMs: tailWorst, hiddenStartMs: hidden0, hiddenCutMs: hidden1, dipMs } };
} catch (e) {
  rec = false;
  try { D.region('frameTrace', { on: false }); lto && lto.disconnect(); } catch { /* none */ }
  return fail(String(e && e.message ? e.message : e));
}
