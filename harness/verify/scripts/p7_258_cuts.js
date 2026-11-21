// P7-258: the region cuts inside cutscenes, with the next shot's region built and warmed ahead during the shot before
// (RegionRuntime.preloadAhead). Page side (async function body), not lockstep: frames are timed on the wall clock.
// From the den (the scenario loads it), plays CH1_intro, CH1_end and M28_flood (`ui('cutscene', {id})`, each to its end,
// the intro's chapter card shown) with a requestAnimationFrame recorder and a GPU memory sample every 200 ms. Per cut:
//   - the dip: from the first frame the cut waits (black) to the first frame the next shot is seen (fade under 1);
//   - per new shot: the longest frozen frame in its first second seen (an interval that starts on a seen frame);
//   - the look ahead record (`region('cutAhead')`): ready in ms, skipped and why, the MB estimate.
// The first shot of each cutscene loads from the den here (no shot before it to build ahead in): not judged.
// FAILS (window.__p7258lim, default {dip: 800, stall: 50}): a cut's dip over 75% of its old dip (and over `dip` ms on a page
// alone, `window.__p7258alone`), a stall over `stall` ms in the
// first second of a shot, or a GPU memory sample (textures + renderbuffers) over the preset's budget while two regions are
// resident (the look ahead's own cost; a region alone over the budget is reported, not judged here).
// Negative control NEZUMI_QUERY=cutahead=0 (no look ahead: the old 2 s dips) must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const fail = (reason, extra) => ({ ok: false, reason, log, ...(extra || {}) });
const lim = Object.assign({ dip: 800, stall: 50 }, window.__p7258lim || {});
// The old dips (no look ahead, `cutahead=0`, measured P7-258 at DPR 2 Medium alone, ms). Every cut must be under 75% of its
// old dip, and under `lim.dip` when the page has the machine to itself (`window.__p7258alone`; measured alone: 150 to 390
// ms). Under a parallel verify run the swap's warm up (texture uploads, two full frames) runs slower under the black: the
// opening's s1 to s2 cut measured 608 to 988 ms there. The 800 ms rule of the opening cut is judged by p7_255_s1 (New Game).
// P7-305: s1 and s2 are both in the shotengai now (a plain cut, no dip), so CH1_intro_s2 is no longer judged as a cut here.
// P7-362: the opening lost its kitchen shot (s6) and the clan shots (s5 to s5c): its one region cut is s4 (shotengai) to s7
// (the den), judged against the old cut into the den (s5's 1384 ms).
// P7-395: the opening's cut into the den is now s4 to s8 (s7 is cut); it keeps s7's old dip as its baseline.
const OLD = { CH1_intro_s2: 2678, CH1_intro_s7: 1384, CH1_intro_s8: 1384, CH1_end_s7: 1766, M28_flood_s2: 1001, M28_flood_s6: 803 };
const limitOf = (shot) => Math.min(window.__p7258alone ? lim.dip : Infinity, Math.round(0.75 * (OLD[shot] ?? 1333)));
const IDS = (window.__p7258ids || ['CH1_intro', 'CH1_end', 'M28_flood']);
let frames = [];
let mem = [];
let rec = false;
let lastMem = 0;
const tick = () => {
  if (!rec) return;
  const c = cut();
  const w = performance.now();
  frames.push({ w, shot: c.shot, fade: c.view ? c.view.fade : 1, playing: c.playing, waiting: c.waiting, card: ui().chapterCard.visible });
  if (w - lastMem > 200) {
    lastMem = w;
    const a = D.region('cutAhead');
    if (a && a.gpuMB !== null) mem.push({ w, mb: a.gpuMB, resident: a.resident.join('+') });
  }
  requestAnimationFrame(tick);
};
const seen = (f) => f.playing && !f.card && f.fade < 0.999;
const rows = [];
let budget = 256;
let peak = { mb: 0, resident: '' };
// The peak while two regions are resident (a look ahead held beside the one on screen): the one the budget judges. A region
// alone over the budget is its own problem (measured and reported, not this task's).
let pairPeak = { mb: 0, resident: '' };
try {
  for (const id of IDS) {
    frames = [];
    mem = [];
    rec = true;
    requestAnimationFrame(tick);
    D.ui('cutscene', { id });
    await S.until(`${id} starts`, () => cut().playing && cut().id === id, 20, { paused: true, wallMs: 30000 });
    await S.until(`${id} ends`, () => !cut().playing, 240, { paused: true, wallMs: 300000 });
    rec = false;
    const ahead = D.region('cutAhead');
    budget = ahead.budgetMB;
    for (const m of mem) {
      if (m.mb > peak.mb) peak = { ...m, id };
      if (m.resident.includes('+') && m.mb > pairPeak.mb) pairPeak = { ...m, id };
    }
    const gaps = frames.slice(1).map((f, i) => ({ ...f, ms: f.w - frames[i].w, from: frames[i] }));
    // Shot changes, in order (a shot is entered when the recorder first sees its id).
    const order = [];
    for (const g of gaps) if (g.shot && order[order.length - 1] !== g.shot) order.push(g.shot);
    order.forEach((shot, k) => {
      const firstSeen = gaps.findIndex((g) => g.shot === shot && seen(g));
      if (firstSeen < 0) return;
      const w0 = gaps[firstSeen].w;
      const first = gaps.filter((g, i) => i > firstSeen && seen(g.from) && g.from.w - w0 <= 1000);
      const worst = Math.max(0, ...first.map((g) => g.ms));
      // The whole shot (the look ahead's background work runs after its first second): reported, not judged.
      const whole = gaps.filter((g, i) => i > firstSeen && g.shot === shot && seen(g.from) && g.from.shot === shot && !g.waiting);
      const wholeWorst = Math.max(0, ...whole.map((g) => g.ms));
      const over33 = whole.filter((g) => g.ms > 33).length;
      const prev = k > 0 ? order[k - 1] : null;
      // A region cut: the shot before waited (black) before this one showed.
      const cutAt = prev ? gaps.findIndex((g) => g.shot === prev && g.waiting && !g.card) : -1;
      const dip = cutAt >= 0 && cutAt < firstSeen ? gaps[firstSeen].w - gaps[cutAt].w : null;
      const hidden = cutAt >= 0 && cutAt < firstSeen ? Math.max(0, ...gaps.slice(cutAt, firstSeen + 1).map((g) => g.ms)) : null;
      rows.push({ id, shot, judged: k > 0, dip: dip === null ? null : Math.round(dip), hidden: hidden === null ? null : Math.round(hidden), firstWorst: Math.round(worst * 10) / 10, frames: first.length, wholeWorst: Math.round(wholeWorst), over33 });
    });
    const myRows = rows.filter((r) => r.id === id);
    note(`${id}: ${myRows.map((r) => `${r.shot.replace(`${id}_`, '')}${r.dip !== null ? ` [cut: black ${r.dip} ms, longest hidden ${r.hidden} ms]` : ''} first second longest ${r.firstWorst} ms, whole shot longest ${r.wholeWorst} ms (${r.over33} over 33)`).join('; ')}`);
    note(`${id} look aheads: ${JSON.stringify(ahead.log.map((l) => ({ id: l.id, mode: l.mode, ready: l.ready, skipped: l.skipped, gpuMB: l.gpuMB, addMB: l.addMB, peakMB: l.peakMB })))}`);
    const ms = mem.map((m) => m.mb);
    note(`${id} GPU MB: min ${Math.min(...ms)}, max ${Math.max(...ms)} (budget ${budget}, ${ahead.level}); estimate now ${ahead.estimateMB}`);
    await S.waitSim(0.5);
  }
  note(`peak GPU MB ${peak.mb} with ${peak.resident} in ${peak.id}; with two regions resident ${pairPeak.mb} (${pairPeak.resident || '-'} in ${pairPeak.id || '-'})`);
  const cuts = rows.filter((r) => r.judged && r.dip !== null);
  const badDip = cuts.filter((r) => r.dip > limitOf(r.shot));
  const badStall = rows.filter((r) => r.judged && r.firstWorst > lim.stall);
  const summary = { cuts: cuts.map((r) => ({ shot: r.shot, dip: r.dip, old: OLD[r.shot] ?? null, hidden: r.hidden })), stalls: rows.filter((r) => r.judged).map((r) => ({ shot: r.shot, ms: r.firstWorst })), peakMB: peak.mb, pairPeakMB: pairPeak.mb, budgetMB: budget };
  if (cuts.length === 0) return fail('no region cut was seen', { summary });
  if (badDip.length) return fail(`dips over their limit: ${badDip.map((r) => `${r.shot} ${r.dip} ms (limit ${limitOf(r.shot)}, old ${OLD[r.shot] ?? '-'})`).join(', ')}`, { summary });
  if (badStall.length) return fail(`stalls over ${lim.stall} ms in a shot's first second: ${badStall.map((r) => `${r.shot} ${r.firstWorst} ms`).join(', ')}`, { summary });
  if (pairPeak.mb > budget) return fail(`GPU memory ${pairPeak.mb} MB with two regions resident (${pairPeak.resident} in ${pairPeak.id}), over the ${budget} MB budget`, { summary });
  return { ok: true, log, summary };
} catch (e) {
  rec = false;
  return fail(String(e && e.message ? e.message : e));
}
