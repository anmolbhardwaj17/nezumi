// P7-195 audio_mix: the ship mix pass. Page-side script (an async function body). Reads every mix bus with the audio probe
// (`audio('buses')`, `audio('meter')`; src/audio/mixBus.ts) in seven views at the default sliders:
//   1 den      the den hub between missions (mus_den_theme, the den's rain and drips)
//   2 street   M09 in shotengai, night, heavy rain (the chapter 1 bed, the arcade's rain)
//   3 kitchen  M02 from its first checkpoint: ramen_kitchen at night with the cook mopping
//   4 drains   M40 from its phase 3 checkpoint: Gonzo's arena in the storm, flooded, the current and its flood rush loop on
//   5 fight    FIGHTLAB: three Dobu-kai grunts against the fight bot (the fight layer, bites and hits)
//   6 cutscene CH1_end from the den: mus_sakazuki under voiced dialogue lines
//   7 harbor storm deck (P7-383): the harbor at night in the typhoon on the Kujo boat's deck; footsteps 6 dB or more over the ambience RMS
// Rule: master RMS -24 to -14 dBFS and master peak under -1 dBFS in each view (three 1 s windows: RMS is their power mean,
// peak their max). Each view also quotes every bus, and the footsteps against the ambience (a 1.2 s walk).
// Ducking (in the den hub): a 3 line dialogue (CH1_intro_s8): the music bus and the ambience bus drop at least 6 dB (a 1 s
// window inside the line, the bus before its duck gain against after it) and the ducks are back at 0 dB within 1.5 s after
// the dialogue ends (1.5 s after the end the bus is within 0.5 dB of its input). The bus levels before the line are quoted.
// Sliders (in the den hub): master, music, ambience, sfx, voice and chatter at 0 each put their bus (master: the master
// meter) under -60 dBFS while that bus has sound in it; at the default the same bus reads over -60 dBFS.
// P7-162: after the drains view the next mission loads combat_lab: no storm_drains loop is left playing (the flood rush
// loop was stopped from `dispose`, after the region bus was released), and the log shows its loop:stop.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const st = () => D.audio('state');
const mus = () => st().music;
const ui = () => D.ui('state');
const r1 = (n) => Math.round(n * 10) / 10;
const BUSES = ['music', 'ambience', 'sfx', 'voice', 'chatter', 'reverb'];
const rows = [];
const metrics = { views: rows };
const fail = (reason) => ({ ok: false, reason, log, metrics });
// Rule misses are collected (every number is quoted even when one rule misses); staging errors return at once.
const problems = [];
const miss = (reason) => void problems.push(reason);
const wallNow = () => performance.now() / 1000;
const wall = (what, fn, sec) => S.until(what, fn, 600, { wallMs: sec * 1000, paused: true });
const sleep = async (sec) => {
  const w0 = performance.now();
  await wall(`${sec} s of wall time`, () => performance.now() - w0 >= sec * 1000, sec + 10);
};
const pmean = (dbs) => 10 * Math.log10(dbs.reduce((a, d) => a + Math.pow(10, d / 10), 0) / dbs.length);
const bed = () => mus().layers.find((l) => l.layer === 'bed' && !l.leaving);
const quiet = () => !mus().voiceLine && !st().chatter.playing && mus().duckDb >= -0.01 && st().ambience.rainMix.duck >= 0.999;

/** Three 1 s windows back to back: master RMS (power mean) and peak (max), each bus the same. */
async function read3() {
  const ms = [];
  const bs = [];
  for (let i = 0; i < 3; i++) {
    await sleep(1.0);
    ms.push(D.audio('meter'));
    bs.push(D.audio('buses'));
  }
  const buses = {};
  for (const b of BUSES) buses[b] = { rms: r1(pmean(bs.map((x) => x[b].rmsDb))), peak: r1(Math.max(...bs.map((x) => x[b].peakDb))) };
  return { rms: r1(pmean(ms.map((m) => m.rmsDb))), peak: r1(Math.max(...ms.map((m) => m.peakDb))), buses, windows: ms.map((m) => r1(m.rmsDb)) };
}

/** A 1.2 s walk: the sfx bus (footsteps) peak against the ambience bus RMS over the same window. */
async function steps() {
  if (!D.state().player) return null;
  D.input('move', [0, 0.6]);
  await sleep(1.2);
  const b = D.audio('buses', { window: 1 });
  D.input('move', [0, 0]);
  return { sfxPeak: r1(b.sfx.peakDb), sfxRms: r1(b.sfx.rmsDb), ambRms: r1(b.ambience.rmsDb), over: r1(b.sfx.peakDb - b.ambience.rmsDb) };
}

async function view(name, extra = {}, opts = {}) {
  // A mission's first lines come a few seconds in: give them the time to start, then wait for them to end.
  if (opts.quiet !== false) await sleep(opts.settle ?? 0);
  if (opts.quiet !== false) await wall(`no voice line in the ${name} view`, quiet, 40).catch(() => note(`${name}: a voice line was still on after 40 s`));
  await sleep(1.3);
  const r = await read3();
  const s = opts.walk === false ? null : await steps();
  const row = { view: name, rms: r.rms, peak: r.peak, windows: r.windows, buses: r.buses, steps: s, track: mus().track, ...extra };
  rows.push(row);
  note(`${name}: master rms ${r.rms} dBFS (windows ${r.windows.join(', ')}), peak ${r.peak}; ${BUSES.map((b) => `${b} ${r.buses[b].rms}/${r.buses[b].peak}`).join(', ')}; steps ${s ? `${s.sfxPeak} peak vs ambience ${s.ambRms} (${s.over} dB)` : 'none'}; track ${row.track}`);
  return row;
}

async function startMission(id, opts = {}) {
  await D.startMission(id, opts);
  await S.until(`${id} running`, () => D.state().mission === id && D.mission('state').status === 'running', 30, { wallMs: 60000 });
  await wall(`${id}: the bed in`, () => bed() && bed().mix > 0.99 && bed().playing, 20);
}

const setVol = (path, value) => D.ui('setting', { path: `audio.${path}`, value });

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10, { paused: true, wallMs: 15000 });
  await S.until('the title', () => ui().screen === 'title', 5, { paused: true, wallMs: 10000 });
  const vols = st().volumes;
  note(`default sliders ${JSON.stringify(vols)}; bus trims ${BUSES.map((b) => `${b} ${st().buses[b].trim}`).join(', ')}`);

  // ---- 1. The den hub.
  await D.ui('den', { enter: true });
  await wall('the den hub playing mus_den_theme', () => mus().scene === 'den' && mus().track === 'mus_den_theme' && bed() && bed().mix > 0.99, 20);
  await view('den');

  // ---- Ducking: a three line dialogue over the den's music and ambience. The drop is read on the bus itself: the same
  // second of sound before the bus's duck gain (`preRmsDb`) and after it (`rmsDb`), so the music's own swell never counts.
  const pre = D.audio('buses');
  D.ui('say', { id: 'CH1_intro_s8' });
  await wall('the voice ducks in', () => mus().voiceLine && mus().duckDb <= -7.99 && st().ambience.rainMix.duck <= 0.355, 4);
  await sleep(1.1);
  const during = D.audio('buses');
  let wEnd = null;
  await wall('the dialogue to end', () => {
    if (!mus().voiceLine && wEnd === null) wEnd = wallNow();
    return wEnd !== null;
  }, 40);
  let tMusic = null;
  let tAmb = null;
  await wall('both bus ducks back at 0 dB', () => {
    const t = wallNow() - wEnd;
    const b = D.audio('buses', { window: 0.05 });
    if (tMusic === null && b.music.duckDb >= -0.1) tMusic = t;
    if (tAmb === null && b.ambience.duckDb >= -0.1) tAmb = t;
    return tMusic !== null && tAmb !== null;
  }, 5);
  const wait15 = 1.5 - (wallNow() - wEnd);
  if (wait15 > 0) await sleep(wait15);
  const after = D.audio('buses', { window: 0.25 });
  const row = (b) => ({
    before: r1(pre[b].rmsDb),
    during: r1(during[b].rmsDb),
    duringPre: r1(during[b].preRmsDb),
    drop: r1(during[b].preRmsDb - during[b].rmsDb),
    back: r1(b === 'music' ? tMusic : tAmb),
    after15: r1(after[b].preRmsDb - after[b].rmsDb),
  });
  const duck = { music: row('music'), ambience: row('ambience'), voice: { rms: r1(during.voice.rmsDb), overMusic: r1(during.voice.rmsDb - during.music.rmsDb), overAmbience: r1(during.voice.rmsDb - during.ambience.rmsDb) } };
  metrics.duck = duck;
  note(`duck: ${JSON.stringify(duck)}`);
  for (const b of ['music', 'ambience']) {
    const d = duck[b];
    if (!(d.drop >= 6)) miss(`under the dialogue the ${b} bus dropped only ${d.drop} dB (${d.duringPre} before its duck, ${d.during} dBFS after; want 6)`);
    if (!(d.back <= 1.5)) miss(`the ${b} duck took ${d.back} s to come back after the dialogue ended (want 1.5 s)`);
    if (!(Math.abs(d.after15) <= 0.5)) miss(`1.5 s after the line the ${b} bus is still ${d.after15} dB under its input (want 0)`);
  }

  // ---- Sliders at 0, in the den hub: each bus silent while its source plays, and heard at the default.
  const sliders = {};
  const busOf = (path) => (path === 'master' ? D.audio('meter') : D.audio('buses')[path]);
  const feed = async (path) => {
    // What makes sound on the bus for 1.3 s: music and ambience play by themselves; sfx: a hard landing every 0.25 s; voice: a voiced line; chatter: the same line with the voice files off.
    if (path === 'sfx') {
      const w0 = performance.now();
      while (performance.now() - w0 < 1300) {
        D.audio('emit', { id: 'sfx_rat_land_hard' });
        await sleep(0.25);
      }
      return;
    }
    if (path === 'voice' || path === 'chatter') {
      D.audio('voiceFiles', { on: path === 'voice' });
      D.ui('say', { id: 'CH1_intro_s8' });
      await wall('the line to start', () => mus().voiceLine, 4);
      await sleep(1.3);
      return;
    }
    await sleep(1.3);
  };
  for (const path of ['master', 'music', 'ambience', 'sfx', 'voice', 'chatter']) {
    const v0 = st().volumes[path];
    await feed(path);
    const on = busOf(path);
    if (path === 'voice' || path === 'chatter') D.ui('say', { stop: true });
    setVol(path, 0);
    await sleep(1.3); // the reverb tails and the old window out
    await feed(path);
    const off = busOf(path);
    if (path === 'voice' || path === 'chatter') D.ui('say', { stop: true });
    setVol(path, v0);
    D.audio('voiceFiles', { on: true });
    sliders[path] = { at: v0, on: r1(on.rmsDb), onPeak: r1(on.peakDb), zero: r1(off.rmsDb), zeroPeak: r1(off.peakDb) };
    note(`slider ${path}: at ${v0} rms ${sliders[path].on} dBFS; at 0 rms ${sliders[path].zero} / peak ${sliders[path].zeroPeak} dBFS`);
    await wall('the line gone', quiet, 10).catch(() => null);
  }
  metrics.sliders = sliders;
  for (const [path, s] of Object.entries(sliders)) {
    if (!(s.on > -60)) miss(`the ${path} bus read only ${s.on} dBFS at its default (the slider check needs sound on it)`);
    if (!(s.zero < -60 && s.zeroPeak < -60)) miss(`the ${path} slider at 0 left its bus at rms ${s.zero} / peak ${s.zeroPeak} dBFS (want under -60)`);
  }

  // ---- 6. A cutscene with voiced dialogue (CH1_end from the den hub).
  if (!D.ui('cutscene', { id: 'CH1_end' })) return fail('no CH1_end cutscene');
  await wall('CH1_end playing mus_sakazuki with a line on', () => mus().scene === 'cutscene' && bed() && bed().mix > 0.99 && mus().voiceLine, 30);
  await view('cutscene', {}, { quiet: false, walk: false });
  // Dialogue clarity: 0.25 s windows over 8 s of the cutscene; while a line is heard (voice bus over -40 dBFS) the voice
  // against the music and the ambience buses in the same window.
  const talk = [];
  for (let i = 0; i < 32 && mus().scene === 'cutscene'; i++) {
    await sleep(0.25);
    const b = D.audio('buses', { window: 0.25 });
    if (b.voice.rmsDb > -40) talk.push({ music: b.voice.rmsDb - b.music.rmsDb, ambience: b.voice.rmsDb - b.ambience.rmsDb });
  }
  const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const clarity = { windows: talk.length, overMusicMedian: r1(med(talk.map((t) => t.music)) ?? -99), overMusicMin: r1(Math.min(...talk.map((t) => t.music))), overAmbienceMedian: r1(med(talk.map((t) => t.ambience)) ?? -99) };
  metrics.clarity = clarity;
  note(`cutscene dialogue: ${JSON.stringify(clarity)} (dB the voice bus sits over each bus while a line is heard)`);
  if (!(talk.length >= 4)) miss(`only ${talk.length} windows of talk in the cutscene`);
  else if (!(clarity.overMusicMedian >= 6 && clarity.overAmbienceMedian >= 6)) miss(`the cutscene's voice sits only ${clarity.overMusicMedian} dB over the music and ${clarity.overAmbienceMedian} dB over the ambience (median; want 6)`);
  D.ui('cutscene', { skip: true });
  await wall('the cutscene to end', () => mus().scene !== 'cutscene', 20);

  // ---- 2. The street: M09 in shotengai, night, heavy rain.
  await startMission('M09');
  await view('street', { region: D.state().region, weather: st().ambience.conditions?.weather }, { settle: 4 });

  // ---- 3. The kitchen with the cook: M02 from its first checkpoint.
  await startMission('M02', { checkpoint: 1 });
  await view('kitchen', { region: D.state().region }, { settle: 4 });

  // ---- 4. The drains flood: M40 from phase 3 (the arena flooded, valve B's current and its flood rush).
  await startMission('M40', { checkpoint: 3 });
  D.region('health', { refill: true });
  if (!st().loops.some((l) => l.id === 'sfx_amb_arena_flood_rush')) D.region('arena', { op: 'valve', id: 'valve_b', open: true });
  await wall('the flood rush loop on', () => st().loops.some((l) => l.id === 'sfx_amb_arena_flood_rush'), 10);
  await view('drains', { region: D.state().region, weather: st().ambience.conditions?.weather }, { walk: false, settle: 4 });
  D.region('health', { refill: true });
  const drainLoops = st().loops.filter((l) => l.channel === 'sfx').map((l) => l.id);
  D.audio('log');

  // ---- 5. A fight: FIGHTLAB in combat_lab (P7-162: the drains' loops must be gone once it loads).
  await startMission('FIGHTLAB');
  await sleep(1.2);
  const left = st().loops.filter((l) => drainLoops.includes(l.id) || /arena|flood|drain/.test(l.id)).map((l) => l.id);
  const stops = D.audio('log').events.filter((e) => e.type === 'loop:stop' && e.id === 'sfx_amb_arena_flood_rush').length;
  metrics.drainsLeave = { before: drainLoops, after: left, floodRushStops: stops };
  note(`left storm_drains: its sfx loops before ${JSON.stringify(drainLoops)}; still playing in combat_lab ${JSON.stringify(left)}; flood rush loop:stop events ${stops}`);
  if (!drainLoops.includes('sfx_amb_arena_flood_rush')) return fail('the flood rush loop was not playing in the drains view');
  if (left.length > 0) return fail(`after leaving storm_drains these loops still play: ${left.join(', ')}`);
  if (stops < 1) return fail('no loop:stop for the flood rush loop when storm_drains was left');
  await D.fightBot({ timeout: 0 });
  D.region('health', { refill: true });
  const t0 = D.events().at(-1)?.t ?? 0;
  D.region('rivals', { op: 'spawn', rats: [{ id: 'grunt_1', anchor: 'grunt_n', aware: true }, { id: 'grunt_2', anchor: 'grunt_nw', aware: true }, { id: 'grunt_3', anchor: 'grunt_ne', aware: true }] });
  await S.until('fight:start', () => D.events().some((e) => e.t > t0 && e.type === 'fight:start'), 15);
  await wall('the fight layer in', () => mus().layers.some((l) => l.layer === 'fight' && !l.leaving && l.mix > 0.99 && l.playing), 5);
  const bot = D.fightBot({ timeout: 60 });
  await view('fight', {}, { quiet: false, walk: false });
  const b = await bot;
  note(`fight bot: ok ${b.ok}, ${b.sim?.toFixed?.(2)} s`);

  // ---- 7. P7-383: the harbor in the night storm, on the Kujo boat's deck (the tightest footstep margin: the typhoon's beds, the
  // storm spot and the boat's engine and deck rain all in range). Staged with loadRegion and respawn at the kujo_boat anchor.
  D.region('health', { refill: true });
  await D.loadRegion('harbor', { time: 'night', weather: 'storm' });
  if (!D.respawn('kujo_boat')) return fail('no kujo_boat anchor in the harbor');
  await S.until('the harbor storm deck on', () => D.state().region === 'harbor' && st().loops.some((l) => l.id === 'sfx_amb_typhoon_rain_harbor' && l.playing !== false), 20, { wallMs: 30000 });
  await sleep(2);
  const deckRow = await view('harbor storm deck', { region: D.state().region, weather: st().ambience.conditions?.weather }, { quiet: false });
  // The gusts swell the ambience and the footstep peak varies (about 1.5 dB between walks): two more walks from the same spot, the rule reads the mean of three (none under 5).
  const walks = [deckRow.steps];
  for (let i = 0; i < 2; i++) {
    D.respawn('kujo_boat');
    await sleep(1.5);
    walks.push(await steps());
  }
  deckRow.layers = st().loops.filter((l) => l.channel === 'ambience' && !l.leaving).map((l) => `${l.id} ${Math.round(l.gain * 1000) / 1000}`);
  note(`harbor storm deck layers: ${deckRow.layers.join(', ')}`);
  deckRow.stepsAll = walks.map((w) => w && w.over);
  deckRow.stepsMin = r1(Math.min(...walks.filter(Boolean).map((w) => w.over)));
  deckRow.stepsMean = r1(walks.filter(Boolean).reduce((a, w) => a + w.over, 0) / walks.filter(Boolean).length);
  note(`harbor storm deck: footsteps over the ambience RMS in three walks ${JSON.stringify(deckRow.stepsAll)} dB (mean ${deckRow.stepsMean}, worst ${deckRow.stepsMin})`);

  // ---- The table and the rules.
  note(`TABLE view | master rms | master peak | ${BUSES.join(' | ')} (rms/peak dBFS) | steps peak vs ambience rms`);
  for (const r of rows) note(`TABLE ${r.view} | ${r.rms} | ${r.peak} | ${BUSES.map((x) => `${r.buses[x].rms}/${r.buses[x].peak}`).join(' | ')} | ${r.steps ? `${r.steps.sfxPeak} vs ${r.steps.ambRms}` : '-'}`);
  for (const r of rows) {
    if (!(r.rms >= -24 && r.rms <= -14)) miss(`${r.view}: master RMS ${r.rms} dBFS (want -24 to -14)`);
    if (!(r.peak < -1)) miss(`${r.view}: master peak ${r.peak} dBFS (want under -1)`);
  }
  if (rows.length !== 7) miss(`${rows.length} views measured (want 7)`);
  // P7-383: footsteps at the default sliders sit at least 6 dB over the ambience RMS on the harbor storm deck (P7-195's rule 6).
  const deck = rows.find((r) => r.view === 'harbor storm deck');
  if (!deck || !deck.steps) miss('the harbor storm deck view has no footstep reading');
  else if (!(deck.stepsMean >= 6 && deck.stepsMin >= 5)) miss(`harbor storm deck: footsteps ${deck.stepsMean} dB over the ambience RMS on average of three walks ${JSON.stringify(deck.stepsAll)} (want a mean of 6 and none under 5)`);
  if (problems.length > 0) return fail(problems.join('; '));
  return { ok: true, log, metrics };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
