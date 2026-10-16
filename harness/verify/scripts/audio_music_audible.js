// P2B-017 audio_music_audible: the placeholder stems are heard, and cheap. Page-side script.
// 1. From the title (its stem rendering) to a chapter 1 mission (M02, the ramen kitchen, through the loading screen) with
//    only music playing (sfx, ambience and voice volumes 0): the master meter reads above -50 dBFS at the music channel's
//    0.6, and under -80 dBFS at music 0 (after the room's reverb tail).
// 2. The music's own CPU a frame (the per frame sync plus every stem render slice, `audio('musicCpu')`) averaged from
//    the mission start is under 0.5 ms; printed with the frame probe's CPU.
// 3. No frame over 100 ms round the mission start (title > loading > kitchen, the bed, tension and chase stems render
//    meanwhile) and round a region swap (a second mission start: kitchen > den, M01).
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
  // `pose` holds the audio frame (occlusion, reverb, the music director and player).
  note(`${what}: ${frameLog.length} frames, worst CPU frame ${top === null ? 'n/a' : `${r2(top.ms)} ms ${JSON.stringify(top)}`}`);
  return top === null ? null : top.ms;
};

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10, { paused: true, wallMs: 15000 });
  await S.until('the title playing its stem', () => mus().scene === 'title' && bed() && bed().playing, 10, { paused: true, wallMs: 15000 });
  for (const k of ['sfx', 'ambience', 'voice']) set(k, 0);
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
  if (!(cpuAll.renderSliceMax < 8)) return fail(`a stem render slice took ${cpuAll.renderSliceMax} ms`);
  if (worstStart !== null && !(worstStart < 100)) return fail(`a frame of ${r2(worstStart)} ms round the mission start (limit 100)`);
  if (worstSwap !== null && !(worstSwap < 100)) return fail(`a frame of ${r2(worstSwap)} ms round the region swap (limit 100)`);
  for (const k of ['sfx', 'ambience', 'voice']) set(k, k === 'sfx' ? 0.9 : k === 'ambience' ? 0.7 : 1);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
