// P2B-013 audio_reverb (Medium) and audio_reverb_low (Low): the reverb per space. Page-side (an async function body).
// 1. The den, ramen_kitchen, shotengai (west) and back_alley each answer with their space in the probe (reverb.space,
//    the space's wet level once the fade is done, the IR in use, its decay within 20 percent of the space's RT60), every
//    ambience loop sends 0.1 and the rat's footsteps 0.3.
// 2. The kitchen pipe trip (den > connector > kitchen, a pass trip): the space goes vault > pipe > kitchen and the wet
//    level, read every frame, moves monotonically down from the vault's to the kitchen's with no step over 0.2 per 0.1 s
//    of wall time; at most 2 convolvers at once (Low: 1, the shared IR, no cross-fade); every IR was made by the build
//    hook ahead of its swap (lateBuilds unchanged); round the hand over the audio part (pose, audio and the swap) stays
//    under 40 ms and the whole frame under 100 ms (P2B-112: a render call waiting on a shared GPU is logged, not failed).
// 3. Medium: an offline render (OfflineAudioContext) of a click through the kitchen and the alley IRs: the kitchen's tail
//    is longer, and the RT60 ratio is within 25 percent of the table's 0.7 / 0.5.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const rv = () => st().reverb;
const region = () => D.state().region;
const ground = (id) => () => region() === id && D.state().player && D.state().player.grounded;
const r3 = (n) => Math.round(n * 1000) / 1000;
// The table of the brief (RT60) and reverb.ts (wet levels).
const SPACE = {
  vault: { rt60: 1.6, wet: 0.6 },
  kitchen: { rt60: 0.7, wet: 0.35 },
  arcade: { rt60: 1.3, wet: 0.5 },
  alley: { rt60: 0.5, wet: 0.28 },
  pipe: { rt60: 0.9, wet: 0.48 },
};
const LOW_RT60 = 0.6;

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  const low = rv().quality === 'low' || D.state().quality === 'low';
  note(`quality ${low ? 'low' : 'medium'}`);

  // ---- 1. The four regions.
  const spots = [
    ['den', 'vault'],
    ['ramen_kitchen', 'kitchen'],
    ['shotengai', 'arcade'],
    ['back_alley', 'alley'],
  ];
  let stepsSeen = 0;
  for (const [id, space] of spots) {
    await D.loadRegion(id, { time: 'night', weather: 'rain' });
    await S.until(id, ground(id), 20);
    const wall0 = performance.now();
    await S.until(`${id}: the reverb settled on ${space}`, () => rv().space === space && !rv().fading && performance.now() - wall0 > 200, 30);
    // A short walk for footsteps (their send), then the probe.
    D.audio('log');
    D.input('move', [0, 1]);
    await S.waitSim(0.7);
    D.input('move', [0, 0]);
    await S.waitSim(0.3);
    const s = st();
    const r = s.reverb;
    const want = SPACE[space];
    const loops = s.loops.filter((l) => l.channel === 'ambience' && !l.leaving);
    const steps = D.audio('log').events.filter((e) => e.type === 'sfx:play' && /^sfx_rat_step_/.test(e.id) && !e.skipped);
    stepsSeen += steps.length;
    note(`${id}: space ${r.space} wet ${r.wet} decay ${r.decay} ir ${r.ir} convolvers ${r.convolvers}; loops ${loops.map((l) => `${l.id} send ${l.send}`).join(', ')}; ${steps.length} steps, sends ${[...new Set(steps.map((e) => e.send))].join(', ')}`);
    if (r.space !== space) return fail(`${id}: reverb space ${r.space}, want ${space}`);
    if (Math.abs(r.wet - want.wet) > 1e-3) return fail(`${id}: wet ${r.wet}, want ${want.wet}`);
    const irWant = low ? 'low_shared' : space;
    if (r.ir !== irWant) return fail(`${id}: IR ${r.ir}, want ${irWant}`);
    const rt = low ? LOW_RT60 : want.rt60;
    if (!(Math.abs(r.decay / rt - 1) <= 0.2)) return fail(`${id}: decay ${r.decay} s, want ${rt} within 20 percent`);
    if (r.convolvers !== 1) return fail(`${id}: ${r.convolvers} convolvers once settled, want 1`);
    if (loops.length === 0) return fail(`${id}: no ambience loop to read a send from`);
    const badLoop = loops.find((l) => l.send !== 0.1);
    if (badLoop) return fail(`${id}: ambience loop ${badLoop.id} sends ${badLoop.send}, want 0.1`);
    const badStep = steps.find((e) => e.send !== 0.3);
    if (badStep) return fail(`${id}: footstep ${badStep.id} sends ${badStep.send}, want 0.3`);
  }
  if (stepsSeen === 0) return fail('no footstep was logged in any region (no send read)');

  // ---- 2. The kitchen pipe trip.
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the den', ground('den'), 20);
  await S.until('the den reverb settled', () => rv().space === 'vault' && !rv().fading, 30);
  const before = D.audio('reverbResetPeak');
  const late0 = before.lateBuilds;
  const samples = [];
  const sample = () => {
    const r = rv();
    samples.push({ w: performance.now() / 1000, wet: r.wet, space: r.space, region: region(), conv: r.convolvers });
  };
  const programKeys = () => new Set(D.region('memory').programKeys);
  // P2B-112: the shader programs held while still on the near side (the last sample before the kitchen): a program made
  // after it means a long render call there was a compile, never a stall from outside the page.
  let keysBefore = programKeys();
  // P2B-112: every frame's CPU parts from the trip's start to the end (the ring holds only the last 120 frames, so it is
  // read as the trip goes; the hand over is always in).
  const frames = [];
  let seenFrame = D.clock().frame;
  const collect = () => {
    const ring = D.region('renderTimes').cpu;
    const now = D.clock().frame;
    const fresh = Math.min(ring.length, Math.max(0, now - seenFrame));
    for (const f of ring.slice(ring.length - fresh)) frames.push(f);
    seenFrame = now;
  };
  const trip = D.region('travel', { via: 'kitchen_pipe', style: 'pass' });
  let arrivedAt = null;
  for (let i = 0; i < 3000; i++) {
    sample();
    const r = rv();
    collect();
    if (region() !== 'ramen_kitchen') keysBefore = programKeys();
    if (region() === 'ramen_kitchen' && arrivedAt === null) arrivedAt = performance.now();
    if (arrivedAt !== null && r.space === 'kitchen' && !r.fading && performance.now() - arrivedAt > 300) break;
    await S.frames(1);
  }
  await trip;
  sample();
  collect();
  // The CPU of every frame of the trip, split into parts (main.ts frameEnd).
  // P2B-112: the 40 ms limit is for the audio part (the frame's pose and audio work, plus the trip's swap, which runs right
  // after a frame's render and sets the new space); the whole frame, render call included, has the usual 100 ms limit.
  // The render call can wait on a GPU that other pages share (51 ms in a 4 page run, 175 ms in a sweep, with 0.5 ms of pose).
  const cpu = frames.map((f) => f.ms);
  const conn = D.region('connector') || {};
  // The trip swaps twice (den > pipe at its start, pipe > kitchen at the hand over): the longer one counts.
  const swapMs = Math.max(...[conn.last && conn.last.swapMs, conn.last && conn.last.entrySwapMs].map((v) => (typeof v === 'number' ? v : 0)));
  const audioPart = (f) => (f.pose || 0) + (f.audio || 0);
  const worstOf = (key) => frames.reduce((m, f, i) => (key(f) > key(frames[m] || { ms: -1 }) ? i : m), 0);
  const worst = worstOf((f) => f.ms);
  const worstAudioAt = worstOf(audioPart);
  // Conservative: the worst frame's audio part and the whole swap, as if they fell in the same frame.
  const audioMs = r3(audioPart(frames[worstAudioAt] || {}) + swapMs);
  const wf = frames[worst] || { ms: 0 };
  const renderShare = typeof wf.render === 'number' ? wf.render : null;
  const ownMs = renderShare === null ? wf.ms : r3(wf.ms - renderShare);
  const madeAfter = [...programKeys()].filter((k) => !keysBefore.has(k));
  note(`worst of the trip's ${frames.length} frames ${JSON.stringify(wf)}, ${worst - frames.length} frames from the end: render share ${renderShare} ms (${renderShare === null ? '?' : Math.round((100 * renderShare) / Math.max(0.1, wf.ms))} percent), own work ${ownMs} ms; programs made in the kitchen ${madeAfter.length}`);
  note(`audio part: worst frame pose + audio ${r3(audioPart(frames[worstAudioAt] || {}))} ms ${JSON.stringify(frames[worstAudioAt] || null)} + longest swap ${swapMs} ms = ${audioMs} ms (limit 40)`);
  const after = rv();
  const spaces = [];
  for (const s of samples) if (spaces[spaces.length - 1] !== s.space) spaces.push(s.space);
  let worstStep = 0;
  let rise = 0;
  for (let i = 1; i < samples.length; i++) {
    rise = Math.max(rise, samples[i].wet - samples[i - 1].wet);
    // The largest change over any 0.1 s window of wall time.
    for (let j = i; j < samples.length && samples[j].w - samples[i - 1].w <= 0.1 + 1e-6; j++) worstStep = Math.max(worstStep, Math.abs(samples[j].wet - samples[i - 1].wet));
  }
  const wets = samples.map((s) => s.wet);
  note(`trip: spaces ${spaces.join(' > ')}; wet ${wets[0]} > ${wets[wets.length - 1]} over ${samples.length} frames; largest rise ${r3(rise)}, largest change in 0.1 s ${r3(worstStep)}; convolvers at most ${Math.max(...samples.map((s) => s.conv))} (probe peak ${after.maxConvolvers}); late IR builds ${after.lateBuilds - late0}; frame CPU max ${r3(Math.max(...cpu))} ms over the last ${cpu.length} frames`);
  const order = spaces.filter((s) => s !== 'none');
  if (order.join(',') !== 'vault,pipe,kitchen') return fail(`the trip's spaces went ${spaces.join(' > ')}, want vault > pipe > kitchen`);
  if (Math.abs(wets[0] - SPACE.vault.wet) > 1e-3 || Math.abs(wets[wets.length - 1] - SPACE.kitchen.wet) > 1e-3) return fail(`the wet level went ${wets[0]} > ${wets[wets.length - 1]}, want ${SPACE.vault.wet} > ${SPACE.kitchen.wet}`);
  if (rise > 1e-4) return fail(`the wet level rose by ${r3(rise)} during the trip (not monotonic)`);
  if (!(worstStep <= 0.2)) return fail(`the wet level changed ${r3(worstStep)} within 0.1 s (want at most 0.2)`);
  if (!low) {
    // The cross-fade is seen: values strictly between the rooms' levels.
    const mid = wets.filter((w) => w < SPACE.vault.wet - 0.01 && w > SPACE.kitchen.wet + 0.01 && Math.abs(w - SPACE.pipe.wet) > 0.01).length;
    if (mid < 5) return fail(`only ${mid} frames between the rooms' wet levels: no cross-fade seen`);
  }
  const maxConv = low ? 1 : 2;
  if (after.maxConvolvers > maxConv) return fail(`${after.maxConvolvers} convolvers at once during the trip (want at most ${maxConv})`);
  if (low && (after.ir !== 'low_shared' || after.fadeSec !== 0)) return fail(`Low: IR ${after.ir}, fade ${after.fadeSec} s (want the shared IR, no fade)`);
  if (after.lateBuilds !== late0) return fail(`${after.lateBuilds - late0} IR(s) made in a swap, not ahead by the build hook`);
  // The wet bus adds no long frame to the trip (its IRs are made in the build hook, its node two frames after the swap).
  // Judged on Low too since P2B-110 (Low's ahead compile made the post variants, so its first kitchen frame compiled the
  // real programs: 170 to 200 ms, 2.4 s under a sweep's load).
  if (!(audioMs <= 40)) return fail(`the audio part round the hand over took ${audioMs} ms (pose + audio ${r3(audioPart(frames[worstAudioAt] || {}))} ms + swap ${swapMs} ms; want at most 40)`);
  // A whole frame over 100 ms counts against the page unless the time went elsewhere (as loading_m01_m02's handOverOutside,
  // P2-184): the page's own work (the frame less its render call) at most 50 ms and no program made. A render call that
  // waits on a GPU shared with other pages is reported, not hidden.
  let outside = false;
  if (wf.ms > 100) {
    outside = renderShare !== null && ownMs <= 50 && madeAfter.length === 0;
    if (!outside) return fail(`a frame of ${wf.ms} ms CPU round the hand over (limit 100; render share ${renderShare} ms, own work ${ownMs} ms)`);
    note(`a ${wf.ms} ms frame with ${ownMs} ms of own work: the render call (${renderShare} ms) waited outside the page`);
  }

  // ---- 3. The offline render (Medium).
  if (!low) {
    const k = await D.audio('reverbOffline', { kind: 'kitchen' });
    const a = await D.audio('reverbOffline', { kind: 'alley' });
    const ratio = k.rt60 / a.rt60;
    const want = SPACE.kitchen.rt60 / SPACE.alley.rt60;
    note(`offline click: kitchen RT60 ${k.rt60} s, -40 dB tail ${k.tail40} s; alley RT60 ${a.rt60} s, tail ${a.tail40} s; ratio ${r3(ratio)} (table ${r3(want)})`);
    if (!(k.tail40 > a.tail40)) return fail(`the kitchen's tail ${k.tail40} s is not longer than the alley's ${a.tail40} s`);
    if (!(Math.abs(ratio / want - 1) <= 0.25)) return fail(`RT60 ratio ${r3(ratio)} is not within 25 percent of ${r3(want)}`);
  }
  return { ok: true, log, summary: { worstFrameMs: wf.ms, worstRenderMs: renderShare, worstOwnMs: ownMs, audioPartMs: audioMs, swapMs, handOverOutside: outside } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
