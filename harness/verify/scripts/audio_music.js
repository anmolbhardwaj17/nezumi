// P2B-016 / P2B-017 audio_music: the music director in the stealth lab (mission LAB, chapter 1 bed). Page-side script.
// 1. Calm: the chapter bed only (mus_stealth_ch1 at 1, tension and chase at 0), playing its placeholder stem.
// 2. The stealth lab hooks drive the cook (region('aiAlert', {at, level}): staging only, the rat never moves):
//    unaware > suspicious (level 0.55, topped up) > alert (spotted far from the rat) > lost (he searches): the probe's
//    layers move to the documented targets in that order (suspicious: tension 0.5; alert: chase 1, bed 0, tension 0.5;
//    hidden: bed 1, chase 0, tension 0), each within its ramp time plus a margin (the unit tests hold the exact times).
//    The tension and chase layers start on the bed's bar grid (playhead offset minus the epoch's elapsed time is a whole
//    number of bars).
// 3. The loud case, at every volume 1: the chase, a hard landing and the caught stinger together, then eight landings and
//    two stingers at once (well over 0 dBFS before the limiter): the master meter's peak stays under -1 dBFS (printed with the limiter's gain reduction). The
//    ambience ducks 3 dB under the stinger.
// 4. A dialogue line (ui('say')) ducks the bed's probe gain by 8 dB (+-1, P7-195; was 6); back to 0 dB within 0.6 s after the line ends.
// 5. Offline renders (OfflineAudioContext, page side): bed + tension + chase through the master limiter stay under -3
//    dBFS (and a 4x hot mix under -1 dBFS); every stem rendered for 2 loops repeats (seamless), its loop is the bar grid
//    within 1 sample, its peak is under -12 dBFS and it has no DC offset.
// Envelopes are wall clock (like the ambience fades), so ramp waits poll the probe with wall caps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const mus = () => st().music;
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const layer = (name) => mus().layers.find((l) => l.layer === name && !l.leaving);
const DB3 = Math.pow(10, -3 / 20);
const TARGETS = {
  calm: { bed: 1, tension: 0, chase: 0 },
  suspicious: { bed: 1, tension: 0.5, chase: 0 },
  investigating: { bed: DB3, tension: 1, chase: 0 },
  alert: { bed: 0, tension: 0.5, chase: 1 },
  hidden: { bed: 1, tension: 0, chase: 0 },
};
const mixes = () => ({ bed: layer('bed')?.mix ?? 0, tension: layer('tension')?.mix ?? 0, chase: layer('chase')?.mix ?? 0 });
const atTargets = (mood) => {
  const m = mus();
  if (m.mood !== mood) return false;
  const x = mixes();
  const t = TARGETS[mood === 'chase' ? 'alert' : mood];
  return Object.keys(t).every((k) => Math.abs(x[k] - t[k]) <= 0.02);
};
const wallNow = () => performance.now() / 1000;
/** Waits (wall clock) until `fn` holds; returns the wall seconds it took. */
const waitWall = async (what, fn, sec) => {
  const w0 = wallNow();
  await S.until(what, fn, 600, { wallMs: sec * 1000, ctx: () => `music ${JSON.stringify({ mood: mus().mood, mix: mixes(), cook: guard() && guard().state })}` });
  return wallNow() - w0;
};
/** Bar offset of a playing layer against the bed's grid (0 = on a bar line), in seconds. */
const gridError = (l, elapsed) => {
  if (!l || l.offset === null || elapsed === null) return null;
  const d = (((l.offset - elapsed) % l.bar) + l.bar) % l.bar;
  return Math.min(d, l.bar - d);
};

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  await S.until('player on the ground', () => D.state().player && D.state().player.grounded, 16);
  if (D.state().mission !== 'LAB') return fail(`mission is ${D.state().mission}, not LAB`);
  if (!guard()) return fail('the lab has no guard named cook');

  // ---- 1. Calm: the bed only, from its placeholder stem.
  await waitWall('the calm bed at 1 and playing', () => atTargets('calm') && layer('bed') && layer('bed').playing, 12);
  const m0 = mus();
  note(`calm: scene ${m0.scene}, chapter ${m0.chapter}, track ${m0.track} (${layer('bed').source}), layers ${m0.layers.map((l) => `${l.layer}:${l.id} ${l.mix}`).join(', ')}`);
  if (m0.scene !== 'mission' || m0.track !== 'mus_stealth_ch1' || m0.chapter !== 1) return fail(`calm: scene ${m0.scene}, track ${m0.track}, chapter ${m0.chapter}`);
  if (layer('bed').source !== 'placeholder') return fail(`the bed plays from ${layer('bed').source}, want its placeholder stem`);
  if (!layer('tension') || !layer('chase')) return fail('the mission has no tension or chase layer in the probe');
  const order = [];

  // ---- 2a. Suspicious (meter 0.55, topped up while the ramp runs; the cook looks east, the rat sits still in the west).
  const sus = [1.9, 0, 0.3];
  D.region('aiAlert', { id: 'cook', at: sus, level: 0.55 });
  await S.until('the cook suspicious', () => guard().state === 'suspicious', 5);
  const wS = wallNow();
  const topUp = () => {
    const g = guard();
    if (g.state === 'suspicious' && g.meter < 0.45) D.region('aiAlert', { id: 'cook', at: sus, level: 0.5 - g.meter });
  };
  await waitWall('the suspicious targets', () => {
    topUp();
    return atTargets('suspicious');
  }, 6);
  const tSus = wallNow() - wS;
  order.push('suspicious');
  const tens = layer('tension');
  const eS = mus().elapsed;
  const gT = gridError(tens, eS);
  note(`suspicious: targets reached ${r2(tSus)} s after the change (tension in over 1.5 s); tension offset ${tens.offset} s at ${eS} s of the bed, ${r3(gT)} s off the bar grid (bar ${tens.bar} s)`);
  if (gT === null || gT > 0.05) return fail(`the tension layer is ${gT} s off the bed's bar grid`);
  if (tSus > 1.5 * 1.15 + 0.4) return fail(`the suspicious ramp took ${r2(tSus)} s of wall time (want 1.5 s)`);

  // ---- 2b. Alert: he "spots" the rat far from where it is (north east); chase in over 0.6 s, the bed out over 1 s.
  D.region('aiAlert', { id: 'cook', at: [2.4, 0, 2.4] });
  await S.until('the cook alert', () => guard().state === 'alert', 3);
  const wA = wallNow();
  await waitWall('the alert targets', () => atTargets('alert'), 5);
  const tAl = wallNow() - wA;
  order.push('alert');
  const ch = layer('chase');
  const eA = mus().elapsed;
  const gC = gridError(ch, eA);
  note(`alert: targets reached ${r2(tAl)} s after the change (bed out over 1 s); chase offset ${ch.offset} s, ${r3(gC)} s off the grid (bar ${ch.bar} s); stingers ${JSON.stringify(mus().stingers.map((s) => s.kind))}`);
  if (gC === null || gC > 0.05) return fail(`the chase layer is ${gC} s off the bed's bar grid`);
  if (tAl > 1 * 1.15 + 0.4) return fail(`the alert ramp took ${r2(tAl)} s of wall time (want 1 s)`);

  // ---- 2c. Lost: he searches (the rat is still in the west); back to the bed over 3 s with a 4 s tension tail.
  await S.until('the cook lost the rat (search)', () => guard().state === 'search', 30);
  const wL = wallNow();
  let tBed = null;
  await waitWall('the hidden targets', () => {
    if (tBed === null && mus().mood === 'hidden' && Math.abs(mixes().bed - 1) <= 0.02) tBed = wallNow() - wL;
    return atTargets('hidden');
  }, 8);
  const tHid = wallNow() - wL;
  order.push('hidden');
  note(`lost: mood ${mus().mood}; the bed back after ${r2(tBed ?? tHid)} s (3 s), the tension tail gone after ${r2(tHid)} s (4 s)`);
  if (tHid > 4 * 1.15 + 0.4) return fail(`the hidden ramps took ${r2(tHid)} s of wall time (want 4 s)`);
  if (tHid < 4 * 0.85) return fail(`the tension tail ended after ${r2(tHid)} s (want 4 s)`);
  if (order.join(' > ') !== 'suspicious > alert > hidden') return fail(`order ${order.join(' > ')}`);

  // ---- 4. A dialogue line ducks the music 8 dB (P7-195); back to 0 dB within 0.6 s after it ends.
  const g0 = layer('bed').gain;
  D.ui('say', { id: 'CH1_den_ginko_1' });
  await waitWall('the voice duck', () => mus().voiceLine && mus().duckDb <= -7.99, 3);
  const g1 = layer('bed').gain;
  const duckDb = 20 * Math.log10(g1 / g0);
  let wEnd = null;
  await waitWall('the line to end', () => {
    if (!mus().voiceLine && wEnd === null) wEnd = wallNow();
    return wEnd !== null;
  }, 30);
  await waitWall('the duck released', () => mus().duckDb >= -0.01, 2);
  const release = wallNow() - wEnd;
  note(`dialogue duck: bed gain ${g0} -> ${g1} (${r2(duckDb)} dB); back to 0 dB ${r2(release)} s after the line ended`);
  if (Math.abs(duckDb + 8) > 1) return fail(`the dialogue duck is ${r2(duckDb)} dB (want -8 +-1)`);
  if (release > 0.6 + 0.1) return fail(`the duck took ${r2(release)} s to release (want 0.6)`);

  // ---- 3. The loud case at full volume: a new alert (the chase in), a hard landing and the caught stinger at once.
  D.region('aiAlert', { id: 'cook', at: [2.4, 0, -2.4] });
  await S.until('the cook alert again', () => guard().state === 'alert', 3);
  await waitWall('the chase at 1 again', () => atTargets('alert'), 5);
  const vol0 = { ...st().volumes };
  for (const k of ['master', 'music', 'sfx', 'ambience', 'voice']) D.ui('setting', { path: `audio.${k}`, value: 1 });
  await S.frames(3);
  const peakOver = async (sec) => {
    let peak = -120;
    let red = 0;
    const w0 = wallNow();
    while (wallNow() - w0 < sec) {
      const mt = D.audio('meter');
      peak = Math.max(peak, mt.peakDb);
      red = Math.min(red, st().music.limiter.reduction ?? 0);
      await S.frames(2);
    }
    return { peak: r2(peak), red: r2(red) };
  };
  const ambBefore = st().loops.filter((l) => l.channel === 'ambience').map((l) => l.gain);
  D.audio('emit', { id: 'sfx_rat_land_hard', gain: 1.5 });
  D.audio('emit', { id: 'sfx_stinger_fail' });
  // The ambience duck comes in over 0.05 s.
  await waitWall('the ambience duck', () => mus().ambienceDuckDb <= -2.99, 0.5).catch(() => null);
  const duckA = mus().ambienceDuckDb;
  const ambDuring = st().loops.filter((l) => l.channel === 'ambience').map((l) => l.gain);
  const loud = await peakOver(2.2);
  for (let i = 0; i < 8; i++) D.audio('emit', { id: 'sfx_rat_land_hard', gain: 1.5 });
  D.audio('emit', { id: 'sfx_stinger_fail' });
  D.audio('emit', { id: 'sfx_stinger_detected' });
  const hot = await peakOver(2.2);
  note(`loud case (every volume 1): chase + hard landing + caught stinger: master peak ${loud.peak} dBFS (limiter reduction ${loud.red} dB); 8 landings + 2 stingers at once: ${hot.peak} dBFS (reduction ${hot.red} dB); ambience duck under the stinger ${duckA} dB (${ambBefore.length} ambience loops ${JSON.stringify(ambBefore)} -> ${JSON.stringify(ambDuring)})`);
  for (const [k, v] of Object.entries(vol0)) D.ui('setting', { path: `audio.${k}`, value: v });
  if (!(loud.peak <= -1)) return fail(`the loud case peaked at ${loud.peak} dBFS (want at most -1)`);
  if (!(hot.peak <= -1)) return fail(`the hot case peaked at ${hot.peak} dBFS (want at most -1)`);
  if (Math.abs(duckA + 3) > 0.5) return fail(`the ambience duck under a stinger is ${duckA} dB (want -3)`);

  // ---- 5. Offline: the three layers through the master limiter, a hot mix, and each stem for 2 loops.
  const mix = await D.audio('musicOffline', { ids: ['mus_stealth_ch1', 'mus_tension_layer', 'mus_chase'], sampleRate: 44100 });
  const hotMix = await D.audio('musicOffline', { ids: ['mus_stealth_ch1', 'mus_tension_layer', 'mus_chase'], gains: [4, 4, 4], sampleRate: 44100 });
  note(`offline bed + tension + chase: dry peak ${mix.dry.peakDb} dBFS, after the limiter ${mix.limited.peakDb} dBFS (rms ${mix.limited.rmsDb}); 4x hot: dry ${hotMix.dry.peakDb}, limited ${hotMix.limited.peakDb} dBFS`);
  if (!(mix.limited.peakDb < -3)) return fail(`the layer sum peaks at ${mix.limited.peakDb} dBFS after the limiter (want under -3)`);
  if (!(hotMix.limited.peakDb < -1)) return fail(`the 4x hot layer sum peaks at ${hotMix.limited.peakDb} dBFS after the limiter (want under -1)`);
  for (const id of ['mus_title', 'mus_den_theme', 'mus_stealth_ch1', 'mus_tension_layer', 'mus_chase', 'mus_cooking']) {
    const r = await D.audio('musicOffline', { ids: [id], loops: 2, sampleRate: 44100 });
    const s = r.stems[0];
    note(`${id}: loop ${s.loopSamples} samples (grid ${s.gridSamples}), loop 2 vs loop 1 max diff ${s.repeatDiff}, peak ${r.dry.peakDb} dBFS, mean ${r.dry.mean}`);
    if (Math.abs(s.loopSamples - s.gridSamples) > 1) return fail(`${id}: loop ${s.loopSamples} samples, grid ${s.gridSamples}`);
    if (!(s.repeatDiff < 1e-3)) return fail(`${id}: loop 2 differs from loop 1 by ${s.repeatDiff}`);
    if (!(r.dry.peakDb < -12)) return fail(`${id}: peak ${r.dry.peakDb} dBFS (want under -12)`);
    if (!(Math.abs(r.dry.mean) < 1e-3)) return fail(`${id}: DC offset ${r.dry.mean}`);
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
