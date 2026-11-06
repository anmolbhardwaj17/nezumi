// P2B-017 audio_music_audible: the placeholder stems are heard, and cheap. Page-side script.
// 1. From the title (its stem rendering) to a chapter 1 mission (M02, the ramen kitchen, through the loading screen) with
//    only music playing (sfx, ambience and voice volumes 0): the master meter reads above -50 dBFS at the music channel's
//    0.6, and under -80 dBFS at music 0 (after the room's reverb tail).
// 2. The music's own CPU a frame (the per frame sync plus every stem render slice, `audio('musicCpu')`) averaged from
//    the mission start is under 0.5 ms; printed with the frame probe's CPU. P2B-114: every stem render slice and piece
//    under 4 ms (P3-043: a longer one passes only when the same piece of work, rendered again, takes under 2 ms).
// 3. Round the mission start (title > loading > kitchen, the bed, tension and chase stems render meanwhile) and round a
//    region swap (a second mission start: kitchen > den, M01): no frame's audio part over 40 ms and no frame's own work
//    (less its render call) over 100 ms (P3-043: unless its audio part is under a quarter of it); a whole frame over
//    100 ms is printed (P2B-114).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const mus = () => st().music;
const ui = () => D.ui('state');
const r2 = (n) => Math.round(n * 100) / 100;
const bed = () => mus().layers.find((l) => l.layer === 'bed' && !l.leaving);
const set = (k, v) => D.ui('setting', { path: `audio.${k}`, value: v });
// Every frame's CPU ms while a step runs (the last 120 frames, sampled often enough to keep them all).
const frameLog = [];
let seen = 0;
const sampleFrames = () => {
  const cpu = D.region('renderTimes').cpu;
  // The newest frames not collected yet (the list is the last 120, newest last).
  const fresh = Math.min(cpu.length, Math.max(0, renderFrameCount() - seen));
  for (const f of cpu.slice(cpu.length - fresh)) frameLog.push(f);
  seen = renderFrameCount();
};
const renderFrameCount = () => D.clock().frame ?? 0;
const worstWhile = async (what, fn) => {
  frameLog.length = 0;
  seen = renderFrameCount();
  let done = false;
  const p = Promise.resolve(fn()).then((v) => {
    done = true;
    return v;
  });
  while (!done) {
    sampleFrames();
    await S.frames(30).catch(() => null);
  }
  await p;
  sampleFrames();
  const top = frameLog.reduce((m, f) => (m === null || f.ms > m.ms ? f : m), null);
  // `audio` is the audio frame (occlusion, reverb, the music director and player); `render` the render call.
  const own = (f) => f.ms - (f.render ?? 0);
  const audioMax = frameLog.reduce((m, f) => Math.max(m, f.audio ?? 0), 0);
  const ownMax = frameLog.reduce((m, f) => Math.max(m, own(f)), 0);
  const over = frameLog.filter((f) => f.ms >= 100);
  const topOwn = frameLog.reduce((m, f) => (m === null || own(f) > own(m) ? f : m), null);
  if (topOwn) note(`${what}: worst own work frame ${JSON.stringify(topOwn)}`);
  note(`${what}: ${frameLog.length} frames, worst CPU frame ${top === null ? 'n/a' : `${r2(top.ms)} ms ${JSON.stringify(top)}`}; audio part max ${r2(audioMax)} ms; own work (less the render call) max ${r2(ownMax)} ms; ${over.length} frames over 100 ms`);
  return top === null ? null : { ms: top.ms, audioMax, ownMax, over, topOwn };
};

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10, { paused: true, wallMs: 15000 });
  await S.until('the title playing its stem', () => mus().scene === 'title' && bed() && bed().playing, 10, { paused: true, wallMs: 15000 });
  // P6-025: the chatter too (P6-001 gave it its own volume): M02's first lines read about -64 dBFS at music 0.
  for (const k of ['sfx', 'ambience', 'voice', 'chatter']) set(k, 0);
  set('music', 0.6);
  D.audio('musicCpu', { reset: true });
  if (typeof D.clock().frame !== 'number') note('debug.clock() has no frame counter: frames are sampled from the last 120 only');

  // 1 + 3. Title > M02 (loading screen, the kitchen): the stems render during the start.
  const worstStart = await worstWhile('mission start M02 (title > kitchen)', async () => {
    await D.startMission('M02');
    await S.until('M02 running', () => D.state().mission === 'M02' && D.mission('state').status === 'running', 30, { wallMs: 60000 });
    await S.until('the chapter 1 bed playing', () => mus().scene === 'mission' && mus().track === 'mus_stealth_ch1' && bed() && bed().playing && bed().mix > 0.99, 20, { wallMs: 30000 });
  });
  const stems = mus().layers.map((l) => `${l.layer}:${l.id} ${l.source}${l.playing ? ' playing' : ''}`);
  note(`M02: ${stems.join(', ')}; music ${st().volumes.music}, sfx ${st().volumes.sfx}, ambience ${st().volumes.ambience}`);
  await S.until('the tension and chase stems rendered', () => ['tension', 'chase'].every((n) => mus().layers.find((l) => l.layer === n)?.source === 'placeholder'), 20, { wallMs: 30000 });
  // Let the 1 s meter window fill with the bed alone.
  const w1 = performance.now();
  await S.until('1.5 s of wall time with the bed', () => performance.now() - w1 > 1500, 60);
  const on = D.audio('meter');
  set('music', 0);
  const w2 = performance.now();
  await S.until('2.2 s of wall time at music 0', () => performance.now() - w2 > 2200, 60);
  const off = D.audio('meter');
  set('music', 0.6);
  note(`meter, only music: music 0.6 rms ${r2(on.rmsDb)} / peak ${r2(on.peakDb)} dBFS; music 0 rms ${r2(off.rmsDb)} / peak ${r2(off.peakDb)} dBFS`);
  if (!(on.rmsDb > -50)) return fail(`the music reads ${r2(on.rmsDb)} dBFS at 0.6 (want above -50)`);
  if (!(off.rmsDb < -80 && off.peakDb < -80)) return fail(`music 0 reads rms ${r2(off.rmsDb)} / peak ${r2(off.peakDb)} dBFS (want under -80)`);

  // 3. A region swap: M01 (the den) from the kitchen.
  const worstSwap = await worstWhile('region swap (M01: kitchen > den)', async () => {
    await D.startMission('M01');
    await S.until('M01 running', () => D.state().mission === 'M01' && D.state().region === 'den' && D.mission('state').status === 'running', 30, { wallMs: 60000 });
    await S.waitSim(1);
  });

  // 2. The music CPU since the reset (title, both starts, the stems' renders) and in steady play.
  const cpuAll = D.audio('musicCpu', { reset: true });
  const perf = D.perf(3000);
  const w3 = performance.now();
  await S.until('3 s of wall time in M01', () => performance.now() - w3 > 3000, 60);
  const fp = await perf;
  const cpuSteady = D.audio('musicCpu');
  note(`music CPU from the title through both starts: ${cpuAll.msMean} ms a frame over ${cpuAll.frames} frames (sync ${cpuAll.syncMsMean} ms, longest ${cpuAll.syncMsMax} ms; stem renders ${cpuAll.renderMs} ms in all, longest slice ${cpuAll.renderSliceMax} ms, ${cpuAll.stemsRendered} stems); steady play ${cpuSteady.msMean} ms a frame over ${cpuSteady.frames} frames; frame probe CPU ${fp && fp.cpuMs ? `p50 ${r2(fp.cpuMs.p50)} p95 ${r2(fp.cpuMs.p95)} ms` : 'n/a'}`);
  if (!(cpuAll.msMean < 0.5)) return fail(`the music CPU is ${cpuAll.msMean} ms a frame (want under 0.5)`);
  if (!(cpuSteady.msMean < 0.5)) return fail(`the music CPU in steady play is ${cpuSteady.msMean} ms a frame (want under 0.5)`);
  // P2B-114: long notes are split into pieces of about 0.05 ms and a slice stops at the first piece past 2.5 ms, so a
  // working slice ends near 2.6 ms. The limit is 4 ms; a slice over it passes only when it did fewer pieces than the
  // median slice (the page was kept from the core: the time was not render work) and no single piece took 4 ms.
  const sliceNote = `stem render: ${cpuAll.slices} slices, longest ${cpuAll.renderSliceMax} ms with ${cpuAll.longestSlicePieces} pieces (median ${cpuAll.slicePiecesMedian} a slice), longest piece ${cpuAll.pieceMsMax} ms`;
  note(sliceNote);
  // P3-043: a slice stops at the first piece past 2.5 ms, so a slice over 4 ms is one long last piece (and a long piece
  // anywhere is one piece). Each piece is a fixed amount of deterministic work: `retimePiece` renders the same stem to the
  // same piece and times it again (fastest of 3). The long time counts against the page unless that same work re-times
  // under 2 ms: then the thread was kept off the core (a sweep at load 24 gave a 17.6 ms slice).
  const retimed = (at) => (at ? D.audio('retimePiece', { id: at.id, index: at.index }) : null);
  const judgePiece = (what, ms, at) => {
    if (ms < 4) return null;
    const again = retimed(at);
    const text = `${what} took ${ms} ms (limit 4): ${at ? `piece ${at.index} of ${at.id}${at.finished ? ' (the last, with its buffer copy)' : ''} ${at.ms} ms, the same work again ${again} ms` : 'no piece recorded'}; ${sliceNote}`;
    if (!(typeof again === 'number' && again < 2)) return fail(text);
    note(`${text}: outside the page`);
    return null;
  };
  const sliceBad = judgePiece('a stem render slice', cpuAll.renderSliceMax, cpuAll.longestSliceLast);
  if (sliceBad) return sliceBad;
  const pieceBad = judgePiece('a stem render piece', cpuAll.pieceMsMax, cpuAll.pieceMaxAt);
  if (pieceBad) return pieceBad;
  // P2B-114: the stems render in idle tasks (judged by their slices above), never in a frame; a frame's music work is its
  // `audio` part (the director and player sync), judged against 40 ms like audio_reverb. A frame over 100 ms passes when
  // its own work (the frame less its render call, which waits on a GPU other pages share: 60 to 150 ms in a 4 page
  // flakecheck) is under 100 ms and its audio part under 40: it is logged as outside the music (loading_m01_m02 owns
  // the mission start frames).
  for (const [what, w] of [['the mission start', worstStart], ['the region swap', worstSwap]]) {
    if (w === null) continue;
    if (!(w.audioMax < 40)) return fail(`an audio frame part of ${r2(w.audioMax)} ms round ${what} (limit 40)`);
    // P3-043: this scenario judges the music. A frame whose own work is 100 ms or more counts against it only when its
    // audio part is a quarter of that or more; otherwise the parts show the time went to the rest of the page's first
    // frames (the rat's first pose, the first steps: loading_m01_m02 owns those) and it is logged with them.
    if (!(w.ownMax < 100)) {
      const f = w.topOwn;
      const text = `a frame with ${r2(w.ownMax)} ms of its own work round ${what} (limit 100; parts ${JSON.stringify(f)})`;
      if (!f || !((f.audio ?? 0) < 0.25 * w.ownMax)) return fail(text);
      note(`${text}: its audio part ${r2(f.audio ?? 0)} ms, the rest outside the music`);
    }
    if (w.over.length > 0) note(`${what}: ${w.over.length} frames over 100 ms outside the music (${w.over.map((f) => `${r2(f.ms)} ms, render ${r2(f.render ?? 0)}, audio ${r2(f.audio ?? 0)}`).join('; ')})`);
  }
  for (const k of ['sfx', 'ambience', 'voice', 'chatter']) set(k, k === 'sfx' ? 0.9 : k === 'ambience' || k === 'chatter' ? 0.7 : 1);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
