// P7-198 audio_twins: the build's compressed audio twins (build/mediaEncode.mjs: Opus in WebM, AAC in m4a) are what the
// game fetches and they play. Needs the verify build (dist/index.html names assets/variants.json).
// A. The format probe picked a twin (Chromium decodes Opus WebM: 'webm') and a delivered voice clip resolves to its twin.
// B. Fixture files (harness/verify/fixtures/audio, twins made by the same encoder, laid over the manifest by
//    audio('stageFiles') from manifest_twins.json): for webm and for m4a, the voice fixture plays on the voice bus with no
//    chatter, and the sfx fixture plays as a file on the sfx bus. The music fixture plays from the file on the music bus (webm;
//    the m4a twin is decoded in the page).
// C. A real delivered voice clip (vo_M01_003) plays from its .webm twin and from its .m4a twin, heard on the voice bus.
const D = window.__nezumi.debug;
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
const HEARD = -45;
const QUIET = -70;
const metrics = {};
let n = 0;

/** Says a line with a voice id and proves the file (not chatter) is heard on the voice bus. */
async function voiceLine(id, fmt, label) {
  events.length = 0;
  drain();
  const c0 = st().chatter.failed;
  const url = D.audio('urls', { ids: [id] })[0].url;
  if (!url || !url.split('?')[0].endsWith(`.${fmt}`)) return `${label}: ${id} resolves to ${url}, not a .${fmt} twin`;
  const h = D.audio('speak', { speaker: 'ginko', text: `Twin line ${++n}.`, seconds: 2.5, voice: id, key: `twin_${n}` });
  await wall(`voice:start for ${id} (${fmt})`, () => drain().length >= 0 && events.some((e) => e.type === 'voice:start' && e.id === id), 8);
  await sleep(500);
  const b = buses(0.4);
  const m = { url: url.slice(url.lastIndexOf('/') + 1), real: h.real, chatterStarts: events.filter((e) => e.type === 'chatter:start').length, failed: st().chatter.failed - c0, voice: b.voice, chatter: b.chatter };
  metrics[label] = m;
  note(`${label}: ${JSON.stringify(m)}`);
  await sleep(2600);
  if (!h.real) return `${label}: speak did not take the file path`;
  if (m.failed > 0 || m.chatterStarts > 0) return `${label}: the ${fmt} file failed and the line chattered`;
  if (b.voice.rms < HEARD) return `${label}: the voice bus does not hear the ${fmt} file (${b.voice.rms} dBFS RMS)`;
  return null;
}

try {
  await wall('a running AudioContext', () => st().context.created && st().context.state === 'running', 15);
  await D.loadRegion('test_room');
  D.ui('setting', { path: 'audio.ambience', value: 0 });
  D.audio('stopMusic');
  // A. the probe and a real clip's twin.
  const comp = D.region('memory').compressed;
  metrics.probe = comp.audioFormat;
  note(`compressed: ${JSON.stringify(comp)}`);
  if (comp.audioFormat !== 'webm') return fail(`the format probe chose ${comp.audioFormat}, not webm (Chromium decodes Opus in WebM)`);
  const real = D.audio('urls', { ids: ['vo_M01_003'] })[0].url;
  if (!/vo_M01_003\.webm$/.test(real ?? '')) return fail(`vo_M01_003 resolves to ${real}, not its .webm twin (is dist/assets/variants.json there?)`);

  // B. fixtures.
  if ((await window.__fixtureRoute(true)) !== true) return fail('the fixture route is not available (browser.mjs __fixtureRoute)');
  const res = await fetch('/__fixtures/audio/manifest_twins.json');
  if (!res.ok) return fail(`fixture manifest: HTTP ${res.status}`);
  const fixture = await res.json();
  D.audio('stageFiles', { audio: fixture.audio });
  await sleep(1000);
  for (const fmt of ['webm', 'm4a']) {
    D.audio('format', { format: fmt });
    const err = await voiceLine('vo_M01_005', fmt, `fixtureVoice_${fmt}`);
    if (err) return fail(err);
    // the sfx fixture (fileSound decodes per url)
    events.length = 0;
    drain();
    let peak = -120;
    for (let i = 0; i < 4; i++) {
      D.audio('emit', { id: 'sfx_coin_pickup', gain: 1 });
      await sleep(180);
      peak = Math.max(peak, buses(0.2).sfx.peak);
    }
    await wall(`file:play for sfx_coin_pickup (${fmt})`, () => drain().length >= 0 && events.some((e) => (e.type === 'file:play' || e.type === 'file:fail') && e.id === 'sfx_coin_pickup'), 6);
    const plays = events.filter((e) => e.type === 'file:play' && e.id === 'sfx_coin_pickup');
    const fails = events.filter((e) => e.type === 'file:fail' && e.id === 'sfx_coin_pickup');
    metrics[`fixtureSfx_${fmt}`] = { url: D.audio('urls', { ids: ['sfx_coin_pickup'] })[0].url, plays: plays.length, fails: fails.length, bus: plays[0]?.bus, peak };
    note(`fixture sfx ${fmt}: ${JSON.stringify(metrics[`fixtureSfx_${fmt}`])}`);
    if (fails.length || !plays.length) return fail(`the ${fmt} sfx fixture did not play as a file (${plays.length} plays, ${fails.length} fails)`);
    if (peak < HEARD) return fail(`the sfx bus did not hear the ${fmt} fixture (peak ${peak} dBFS)`);
    await sleep(600);
  }
  // music: the bed from the webm twin (the player keeps one buffer per id, so the m4a twin is decoded in the page instead).
  D.audio('format', { format: 'webm' });
  D.audio('music', { id: 'mus_stealth_ch1', layer: 'bed', gain: 1, fade: 0.2 });
  const layer = await wall('the bed playing from the file', () => st().music.layers.find((l) => l.id === 'mus_stealth_ch1' && l.playing && l.mix > 0.9), 12);
  await sleep(1100);
  const bm = buses(1);
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const m4a = await ctx.decodeAudioData(await (await fetch('/__fixtures/audio/music_loop.m4a')).arrayBuffer());
  metrics.fixtureMusic = { source: layer.source, music: bm.music, sfx: bm.sfx, m4aDecoded: { seconds: Math.round(m4a.duration * 1000) / 1000, channels: m4a.numberOfChannels, rate: m4a.sampleRate } };
  note(`fixture music: ${JSON.stringify(metrics.fixtureMusic)}`);
  D.audio('stopMusic');
  if (layer.source !== 'file') return fail(`mus_stealth_ch1 plays from ${layer.source}, not the webm file`);
  if (bm.music.rms < HEARD) return fail(`the music bus does not hear the webm fixture (${bm.music.rms} dBFS RMS)`);
  if (bm.sfx.peak > QUIET) return fail(`the sfx bus hears the music (${bm.sfx.peak} dBFS peak)`);
  if (Math.abs(m4a.duration - 2) > 0.1) return fail(`the m4a music twin decodes to ${m4a.duration} s, not about 2 s`);
  await sleep(1500);

  // C. a real delivered clip, both twins.
  for (const fmt of ['webm', 'm4a']) {
    D.audio('format', { format: fmt });
    const err = await voiceLine('vo_M01_003', fmt, `realVoice_${fmt}`);
    if (err) return fail(err);
  }
  D.audio('format', { format: 'webm' });
  return { ok: true, metrics, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
