// P7-357 voice sync on a slow network (Anmol: on a phone and a tablet over the tunnel the voice and captions drift, and on the
// next screen the old line is still heard). Page side async function body, NOT lockstep (real time at time scale 1: the network
// is real time). `window.__netThrottle({latencyMs: 400, kbps: 1600})` (CDP Network.emulateNetworkConditions, cache off, see
// harness/bin/browser.mjs) is on for the whole script, for the voice clips only (a blanket throttle also starves the textures, which
// the game needs to start at all; Anmol's tunnel slows everything, but the voice clips are what this checks).
//   A. M01 starts: its first voice clips load under the loading screen; the opening dialogue (M01_wake) plays. Each voiced line
//      starts its voice within 0.3 s of its caption when the clip was ready, else (a late clip) the caption and the clock held
//      for it, at most about a second.
//   B. the M01_outro cutscene plays (its clips load ahead under the cut and the shots before).
//   C. a slower network (700 ms, 400 kbps) and a line whose clip was not loaded (M18_open, another mission's file): the line goes on without the
//      voice after about a second and the clip, arriving later, is dropped (never played late).
// Over the whole run: no voice starts after its line ended (the next line, the end of the dialogue), none sounds after its line
// ended, no voice is heard once its dialogue was stopped. Reads the audio log (voice:start / voice:stop / voice:drop, wall
// seconds) and the event log (dialogue:line, dialogue:end, cutscene:shot, wall ms).
const D = window.__nezumi.debug;
const log = [];
const note = (s) => {
  log.push(`${(performance.now() / 1000).toFixed(2)}s ${s}`);
  if (window.__sim && window.__sim.progress) window.__sim.progress(s.slice(0, 60)); // marks progress for the stall watch
};
const fail = (reason, extra) => ({ ok: false, reason, log, ...(extra || {}) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitWall = async (what, fn, sec) => {
  const t0 = performance.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if ((performance.now() - t0) / 1000 > sec) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
};
// How long a clip takes to download now (a sanity check that the throttle holds: the scenario is worthless on a fast network).
const probeFetch = async () => {
  const t = performance.now();
  const r = await fetch(`assets/audio/voice/vo_M01_001.mp3?probe=${Math.random()}`, { cache: 'no-store' });
  const n = (await r.arrayBuffer()).byteLength;
  return { ms: Math.round(performance.now() - t), bytes: n };
};
const HOLD_MAX = 1.15; // the hold is a second, plus a frame
const evs = () => D.events();
const voiceLog = [];
const drain = () => {
  const r = D.audio('log');
  for (const e of r.events) if (e.type === 'voice:start' || e.type === 'voice:stop' || e.type === 'voice:drop') voiceLog.push(e);
};
const lineEvents = () => evs().filter((e) => e.type === 'dialogue:line').map((e) => ({ w: e.w / 1000, line: e.data.line, dialogue: e.data.dialogue }));
const endEvents = () => evs().filter((e) => e.type === 'dialogue:end').map((e) => ({ w: e.w / 1000, dialogue: e.data.id }));
const shotEvents = () => evs().filter((e) => e.type === 'cutscene:shot').map((e) => ({ w: e.w / 1000, shot: e.data.shot }));

// The judge: every voice and its line.
function judge(label) {
  drain();
  const lines = lineEvents();
  const ends = endEvents();
  const problems = [];
  const stats = { starts: 0, ready: 0, late: 0, drops: 0, maxHold: 0, maxLag: 0, stale: 0 };
  for (const v of voiceLog.filter((x) => x.line)) {
    const mine = lines.filter((l) => l.line === v.line);
    if (v.type === 'voice:drop') {
      stats.drops++;
      continue;
    }
    if (v.type === 'voice:stop') continue;
    stats.starts++;
    // the caption of this line that was current when the voice started: the last of its events at or before the start (+ a frame)
    const cap = mine.filter((l) => l.w <= v.w + 0.05).pop();
    if (!cap) {
      problems.push(`${label}: ${v.line} voice started at ${v.w.toFixed(2)} s with no caption of its line before it`);
      stats.stale++;
      continue;
    }
    // the line must still be current: no later line and no end of its dialogue before the voice started
    const nextLine = lines.find((l) => l.w > cap.w + 1e-6 && l.w < v.w - 0.05);
    const end = ends.find((e) => e.dialogue === cap.dialogue && e.w > cap.w && e.w < v.w - 0.05);
    if (nextLine || end) {
      stats.stale++;
      problems.push(`${label}: ${v.line} voice started at ${v.w.toFixed(2)} s after its line ended (${nextLine ? `next line ${nextLine.line} at ${nextLine.w.toFixed(2)}` : `dialogue end at ${end.w.toFixed(2)}`})`);
    }
    // its stop: before the next line has been up for 0.25 s (the fade is 60 ms) and before its dialogue's end
    const stop = voiceLog.find((x) => x.type === 'voice:stop' && x.id === v.id && x.w >= v.w);
    const lineEnd = Math.min(...[lines.find((l) => l.w > cap.w + 1e-6)?.w ?? Infinity, ends.find((e) => e.w > cap.w)?.w ?? Infinity]);
    if (stop && stop.w > lineEnd + 0.25) {
      stats.stale++;
      problems.push(`${label}: ${v.line} voice was stopped at ${stop.w.toFixed(2)} s, ${(stop.w - lineEnd).toFixed(2)} s after its line ended`);
    }
    const hold = cap.w - v.ask;
    stats.maxHold = Math.max(stats.maxHold, hold);
    if (hold > HOLD_MAX) problems.push(`${label}: ${v.line} waited ${hold.toFixed(2)} s for its voice (limit ${HOLD_MAX})`);
    const lag = Math.abs(v.w - cap.w);
    if (v.ready) {
      stats.ready++;
      stats.maxLag = Math.max(stats.maxLag, lag);
      if (lag > 0.3) problems.push(`${label}: ${v.line} was preloaded but its voice started ${lag.toFixed(2)} s from its caption`);
    } else {
      stats.late++;
      // a late clip arrived while the caption was held: the caption follows the voice at once
      if (lag > 0.3) problems.push(`${label}: ${v.line} (late clip) voice and caption are ${lag.toFixed(2)} s apart`);
    }
  }
  // a dropped clip: its line went on (a caption) within the hold
  for (const d of voiceLog.filter((x) => x.type === 'voice:drop' && x.line)) {
    const cap = lines.filter((l) => l.line === d.line && l.w >= d.ask - 0.05).shift();
    if (!cap) problems.push(`${label}: ${d.line} clip was dropped but its line never showed`);
    else if (cap.w - d.ask > HOLD_MAX) problems.push(`${label}: ${d.line} waited ${(cap.w - d.ask).toFixed(2)} s before going on without its voice`);
  }
  note(`${label}: ${JSON.stringify(stats)}`);
  return { problems, stats };
}

try {
  const netOk = await window.__netThrottle({ latencyMs: 400, kbps: 1600, only: '*audio/voice/*' });
  if (netOk !== true) return fail(`network throttle: ${netOk}`);
  const slow0 = await probeFetch();
  note(`probe clip download ${JSON.stringify(slow0)}`);
  if (slow0.ms < 500) return fail(`the throttle is not slowing the voice clips: ${JSON.stringify(slow0)}`);
  drain();
  const t0 = performance.now();
  await D.startMission('M01');
  const sec = (performance.now() - t0) / 1000;
  note(`M01 started after ${sec.toFixed(1)} s, voices ${JSON.stringify(D.audio('state').voices)}`);
  const pre = D.audio('state').voices;
  if (!pre || pre.ready < 3) return fail(`the mission's first voice clips were not preloaded under the loading screen: ${JSON.stringify(pre)}`);
  // A. the opening dialogue plays out.
  await waitWall('the opening dialogue (M01_wake) to end', () => endEvents().some((e) => e.dialogue === 'M01_wake'), 40);
  const a = judge('A opening');
  if (a.stats.starts < 3) return fail(`only ${a.stats.starts} opening voices played`, { problems: a.problems });
  // B. the outro cutscene (the den; its shots hold their clock for a late voice).
  const played = D.ui('cutscene', { id: 'M01_outro' });
  note(`ui(cutscene) -> ${played}, scene ${JSON.stringify(D.state().scene)}`);
  try {
    await waitWall('the outro cutscene to start', () => evs().some((e) => e.type === 'cutscene:start' && e.data.id === 'M01_outro'), 20);
  } catch (e) {
    const res = performance.getEntriesByType('resource').slice(-6).map((r) => `${r.name.split('/').pop()} ${Math.round(r.startTime)}+${Math.round(r.duration)}`).join(', ');
    return fail(`${e.message}; resources ${res}; voices ${JSON.stringify(D.audio('state').voices)}; last events ${evs().slice(-10).map((x) => x.type).join(',')}; ui ${played}`);
  }
  await waitWall('the outro cutscene to end', () => evs().some((e) => e.type === 'cutscene:end' && e.data.id === 'M01_outro'), 90);
  await sleep(600);
  const b = judge('B outro');
  const shots = shotEvents().filter((s) => s.shot.startsWith('M01_outro'));
  note(`outro shots ${shots.length}`);
  // no voice may be heard once the cutscene ended
  const st = D.audio('state').away;
  if (st.voicePos !== null && st.voicePos > 0.05 && !D.audio('state').away.voiceHeld) {
    const p1 = st.voicePos;
    await sleep(500);
    const p2 = D.audio('state').away.voicePos;
    if (p2 !== p1) return fail(`a voice is still playing after the cutscene ended (${p1} to ${p2})`);
  }
  // C. a slower network and an unloaded clip: the line goes on after about a second without its voice, the clip is dropped.
  note(`slower network: ${await window.__netThrottle({ latencyMs: 700, kbps: 400, only: '*audio/voice/*' })}, probe ${JSON.stringify(await probeFetch())}`);
  D.ui('say', { stop: true });
  const before = voiceLog.length;
  D.ui('say', { id: 'M18_open' });
  await waitWall('the line to show', () => lineEvents().some((l) => l.dialogue === 'M18_open'), 6);
  await waitWall('the dialogue to end', () => endEvents().some((e) => e.dialogue === 'M18_open'), 12);
  await sleep(3000); // the clip may still be on its way: it must be dropped, not played
  const c = judge('C late clip');
  const lateDrops = voiceLog.slice(before).filter((x) => x.type === 'voice:drop').length;
  const lateStarts = voiceLog.slice(before).filter((x) => x.type === 'voice:start').length;
  note(`late line: ${lateDrops} dropped, ${lateStarts} started`);
  if (lateDrops < 1) return fail('the late clip was not dropped (it should have arrived after the line went on without it)', { problems: c.problems });
  // D. a cutscene (M02_outro) on a poor network (600 ms, 500 kbps): its first clips are late, so shots hold their clock (and
  // captions) for them, at most about a second each, and nothing is heard after its shot or the cutscene ended.
  note(`poor network: ${await window.__netThrottle({ latencyMs: 600, kbps: 500, only: '*audio/voice/*' })}`);
  const dBefore = voiceLog.length;
  D.ui('cutscene', { id: 'M02_outro' });
  await waitWall('the M02 outro to start', () => evs().some((e) => e.type === 'cutscene:start' && e.data.id === 'M02_outro'), 30);
  await waitWall('the M02 outro to end', () => evs().some((e) => e.type === 'cutscene:end' && e.data.id === 'M02_outro'), 120);
  await sleep(4000); // clips still on their way must be dropped or already played in their line, not played late
  const d = judge('D poor network cutscene');
  const dNew = voiceLog.slice(dBefore);
  note(`D: ${dNew.filter((x) => x.type === 'voice:start' && !x.ready).length} late starts, ${dNew.filter((x) => x.type === 'voice:drop').length} dropped`);
  if (dNew.filter((x) => x.type === 'voice:start').length < 1 && dNew.filter((x) => x.type === 'voice:drop').length < 1) return fail('the M02 outro played no voice at all');
  const problems = [...a.problems, ...b.problems, ...c.problems, ...d.problems];
  const seen = new Set();
  const uniq = problems.filter((p) => !seen.has(p) && seen.add(p));
  if (uniq.length) return fail(uniq.slice(0, 6).join(' | '), { problems: uniq });
  note(`ready lines max lag ${Math.max(a.stats.maxLag, b.stats.maxLag).toFixed(2)} s, max hold ${Math.max(a.stats.maxHold, b.stats.maxHold, c.stats.maxHold, d.stats.maxHold).toFixed(2)} s`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  await window.__netThrottle(null);
}
