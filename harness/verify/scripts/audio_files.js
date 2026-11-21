// P7-192 audio_files: a delivered audio file wins over the procedural placeholder as soon as the manifest lists it, it plays on
// its own mix bus, and a file that will not load or decode falls back to the placeholder. Fixture files (harness/verify/
// fixtures/audio, never in public/) are served by browser.mjs `__fixtureRoute` and laid over the real manifest with
// `audio('stageFiles')` from the fixture manifest. One id per kind works, one per kind is broken:
// A. sfx_coin_pickup (a 0.25 s tone): file:play on the sfx bus, no class take, the sfx bus hears it and the music bus does not.
// B. sfx_ui_purchase (broken): file:fail, its placeholder plays (a class take: kit.synth goes up), still on the sfx bus.
// C. mus_stealth_ch1 (a 2 s loop): the bed layer plays from the file on the music bus; the sfx bus stays quiet.
// D. mus_chase (broken): the layer falls back to its procedural stem (source placeholder) and is heard on the music bus.
// E. vo_M01_001 (a 1.2 s tone): voice:start, no chatter, heard on the voice bus.
// F. vo_M01_002 (broken): the P7-154 fallback: the line chatters (chatter:start, chatter.failed + 1) on the chatter bus.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${(performance.now() / 1000).toFixed(2)}w ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wall = async (what, fn, sec) => {
  const t0 = performance.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (performance.now() - t0 > sec * 1000) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
};
const buses = (w = 0.5) => {
  const b = D.audio('buses', { window: w });
  return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, { rms: Math.round(v.rmsDb * 10) / 10, peak: Math.round(v.peakDb * 10) / 10 }]));
};
const events = [];
const drain = () => {
  const ev = D.audio('log').events;
  events.push(...ev);
  return ev;
};
const QUIET = -70;
const HEARD = -45;
const metrics = {};
try {
  await wall('a running AudioContext', () => st().context.created && st().context.state === 'running', 15);
  await D.loadRegion('test_room');
  await S.frames(10);
  // Only the file under test is heard: no ambience and no rat foley.
  D.ui('setting', { path: 'audio.ambience', value: 0 });
  D.audio('stopMusic');
  if ((await window.__fixtureRoute(true)) !== true) return fail('the fixture route is not available (browser.mjs __fixtureRoute)');
  const res = await fetch('/__fixtures/audio/manifest.json');
  if (!res.ok) return fail(`fixture manifest: HTTP ${res.status}`);
  const fixture = await res.json();
  const staged = D.audio('stageFiles', { audio: fixture.audio });
  note(`staged ${JSON.stringify(staged)}`);
  if (staged.some((s) => !s.url || !s.url.includes('/__fixtures/'))) return fail(`a staged id does not resolve to its fixture: ${JSON.stringify(staged)}`);
  await sleep(1200);
  drain();
  const quiet = buses(1);
  note(`quiet before: ${JSON.stringify(quiet)}`);
  metrics.quiet = quiet;

  // A. a delivered sfx file.
  const synth0 = st().kit.synth;
  const peakA = { sfx: -120, music: -120 };
  for (let i = 0; i < 6; i++) {
    D.audio('emit', { id: 'sfx_coin_pickup', gain: 1 });
    await sleep(160);
    const b = buses(0.2);
    peakA.sfx = Math.max(peakA.sfx, b.sfx.peak);
    peakA.music = Math.max(peakA.music, b.music.peak);
  }
  await wall('file:play for sfx_coin_pickup', () => drain().length >= 0 && events.some((e) => e.type === 'file:play' && e.id === 'sfx_coin_pickup'), 5);
  const aPlay = events.filter((e) => e.type === 'file:play' && e.id === 'sfx_coin_pickup');
  const aShots = events.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_coin_pickup');
  const aFail = events.filter((e) => e.type === 'file:fail' && e.id === 'sfx_coin_pickup');
  metrics.sfx = { filePlays: aPlay.length, bus: aPlay[0]?.bus, sfxPlayEvents: aShots.length, synthTagged: aShots.filter((e) => e.synth).length, fails: aFail.length, classTakes: st().kit.synth - synth0, busPeakDb: peakA };
  note(`A sfx file: ${JSON.stringify(metrics.sfx)}`);
  if (aFail.length) return fail('the good sfx fixture failed to load');
  if (aPlay.some((e) => e.bus !== 'sfx')) return fail(`the sfx file played on bus ${aPlay[0]?.bus}, not sfx`);
  if (aShots.some((e) => e.synth)) return fail('sfx_coin_pickup was routed to its class take although a file is listed');
  if (st().kit.synth - synth0 > 0) return fail(`${st().kit.synth - synth0} class takes played while only the file should`);
  if (peakA.sfx < HEARD) return fail(`the sfx bus did not hear the file (peak ${peakA.sfx} dBFS)`);
  if (peakA.music > QUIET) return fail(`the music bus heard the sfx file (peak ${peakA.music} dBFS)`);

  // B. a broken sfx file: its placeholder plays.
  await sleep(600);
  events.length = 0;
  drain();
  const synth1 = st().kit.synth;
  let peakB = -120;
  for (let i = 0; i < 3; i++) {
    D.audio('emit', { id: 'sfx_ui_purchase', gain: 1 });
    await sleep(250);
    peakB = Math.max(peakB, buses(0.25).sfx.peak);
  }
  await wall('file:fail for sfx_ui_purchase', () => drain().length >= 0 && events.some((e) => e.type === 'file:fail' && e.id === 'sfx_ui_purchase'), 5);
  const bFail = events.filter((e) => e.type === 'file:fail' && e.id === 'sfx_ui_purchase');
  const bPlay = events.filter((e) => e.type === 'file:play' && e.id === 'sfx_ui_purchase');
  metrics.sfxBroken = { fails: bFail.length, fallback: bFail[0]?.fallback, bus: bFail[0]?.bus, filePlays: bPlay.length, classTakes: st().kit.synth - synth1, busPeakDb: peakB };
  note(`B sfx broken: ${JSON.stringify(metrics.sfxBroken)}`);
  if (bPlay.length) return fail('the broken sfx fixture reported file:play');
  if (bFail.length !== 3) return fail(`expected 3 fallbacks (one per play), got ${bFail.length}`);
  if (bFail[0].fallback === 'blip' || st().kit.synth - synth1 < 3) return fail(`the broken file did not fall back to its class take (${bFail[0].fallback}, ${st().kit.synth - synth1} takes)`);
  if (peakB < HEARD) return fail(`the fallback was not heard on the sfx bus (peak ${peakB} dBFS)`);

  // C. a delivered music file on the bed layer.
  await sleep(800);
  D.audio('music', { id: 'mus_stealth_ch1', layer: 'bed', gain: 1, fade: 0.2 });
  const layerC = await wall('the bed playing from the file', () => st().music.layers.find((l) => l.id === 'mus_stealth_ch1' && l.playing && l.mix > 0.9), 12);
  await sleep(1100);
  const bC = buses(1);
  metrics.music = { source: layerC.source, layer: layerC.layer, mix: layerC.mix, buses: { music: bC.music, sfx: bC.sfx, voice: bC.voice } };
  note(`C music file: ${JSON.stringify(metrics.music)}`);
  if (layerC.source !== 'file') return fail(`mus_stealth_ch1 plays from ${layerC.source}, not the file`);
  if (bC.music.rms < HEARD) return fail(`the music bus does not hear the file (${bC.music.rms} dBFS RMS)`);
  if (bC.sfx.peak > QUIET) return fail(`the sfx bus hears the music file (${bC.sfx.peak} dBFS peak)`);

  // D. a broken music file: the procedural stem plays.
  D.audio('stopMusic');
  await sleep(600);
  D.audio('music', { id: 'mus_chase', layer: 'bed', gain: 1, fade: 0.2 });
  const layerD = await wall('mus_chase playing from a source', () => st().music.layers.find((l) => l.id === 'mus_chase' && l.playing && l.mix > 0.9), 20);
  await sleep(1100);
  const bD = buses(1);
  metrics.musicBroken = { source: layerD.source, musicBus: bD.music };
  note(`D music broken: ${JSON.stringify(metrics.musicBroken)}`);
  if (layerD.source !== 'placeholder') return fail(`mus_chase plays from ${layerD.source}, not its placeholder stem`);
  if (bD.music.rms < HEARD) return fail(`the stem fallback is not heard on the music bus (${bD.music.rms} dBFS RMS)`);
  D.audio('stopMusic');
  await sleep(1500);

  // E. a delivered voice file.
  events.length = 0;
  drain();
  const c0 = st().chatter;
  const hE = D.audio('speak', { speaker: 'ginko', text: 'Fixture line.', seconds: 2, voice: 'vo_M01_001', key: 'fixture_e' });
  await wall('voice:start for vo_M01_001', () => drain().length >= 0 && events.some((e) => e.type === 'voice:start' && e.id === 'vo_M01_001'), 6);
  await sleep(600);
  const bE = buses(0.5);
  const c1 = st().chatter;
  metrics.voice = { real: hE.real, voiceStart: events.filter((e) => e.type === 'voice:start').length, chatterStarts: events.filter((e) => e.type === 'chatter:start').length, failed: c1.failed - c0.failed, buses: { voice: bE.voice, chatter: bE.chatter, sfx: bE.sfx } };
  note(`E voice file: ${JSON.stringify(metrics.voice)}`);
  if (!hE.real) return fail('speak with a staged voice file did not take the file path');
  if (metrics.voice.chatterStarts > 0) return fail('the chatter played over a delivered voice file');
  if (bE.voice.rms < HEARD) return fail(`the voice bus does not hear the file (${bE.voice.rms} dBFS RMS)`);
  if (bE.chatter.peak > QUIET) return fail(`the chatter bus is not quiet under a voice file (${bE.chatter.peak} dBFS peak)`);
  await sleep(2200);

  // F. a broken voice file: the line chatters (P7-154).
  events.length = 0;
  drain();
  const f0 = st().chatter;
  D.audio('speak', { speaker: 'ginko', text: 'Fixture line that will not load.', seconds: 2.5, voice: 'vo_M01_002', key: 'fixture_f' });
  await wall('chatter:start after the voice failed', () => drain().length >= 0 && events.some((e) => e.type === 'chatter:start'), 6);
  await sleep(300);
  const bF = buses(0.3);
  const f1 = st().chatter;
  metrics.voiceBroken = { failed: f1.failed - f0.failed, voiceStart: events.filter((e) => e.type === 'voice:start').length, chatterStarts: events.filter((e) => e.type === 'chatter:start').length, buses: { chatter: bF.chatter, voice: bF.voice } };
  note(`F voice broken: ${JSON.stringify(metrics.voiceBroken)}`);
  if (metrics.voiceBroken.failed !== 1) return fail(`chatter.failed went up by ${metrics.voiceBroken.failed}, not 1`);
  if (metrics.voiceBroken.voiceStart > 0) return fail('the broken voice fixture started');
  if (bF.chatter.peak < HEARD) return fail(`the chatter fallback is not heard on the chatter bus (${bF.chatter.peak} dBFS peak)`);
  await window.__fixtureRoute(false);
  return { ok: true, log, metrics };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
