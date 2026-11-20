// P2B-012 audio_ambience_mix (was audio_mix until P7-195): the ambience mixer in ramen_kitchen (night, rain). Page-side script (an async function body).
// 1. By the fridge, then on the stove: the probe (debug.audio('state')) lists sfx_amb_fridge_hum, sfx_amb_pot_simmer and
//    sfx_amb_rain_on_window; the fridge is at least 6 dB louder at the fridge than at the stove, the pot at least 6 dB
//    louder at the stove; every loop's gain is its distance gain (from the camera) times the Ambience and master volumes.
// 2. The Ambience slider (settings path audio.ambience) scales every loop's gain in proportion; at 0 the master meter
//    reads under -80 dBFS (the rat stands still: no footsteps).
// 3. A region swap cross-fades (the kitchen's loops leave while the street's come in), and quit to title stops them all.
// Rules: the rat is placed with D.respawn (anchors), it never walks; fades are wall clock (0.8 s), waits poll the probe.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const st = () => D.audio('state');
const dB = (a, b) => 20 * Math.log10(a / b);
const r2 = (n) => Math.round(n * 100) / 100;
const IDS = ['sfx_amb_fridge_hum', 'sfx_amb_pot_simmer', 'sfx_amb_rain_on_window'];
const RADIUS = { sfx_amb_fridge_hum: 3.5, sfx_amb_pot_simmer: 3, sfx_amb_rain_on_window: 6 };
// ambience.ts distanceGain: full inside 20 percent of the radius, (R/d - 1) / 4 after, 0 at R.
const distGain = (d, r) => (d >= r ? 0 : d <= 0.2 * r ? 1 : Math.min(1, (r / d - 1) / 4));
const loopsById = () => {
  const out = {};
  for (const l of st().loops) if (l.channel === 'ambience' && !l.leaving) out[l.id] = l;
  return out;
};
const settled = () => {
  const ls = loopsById();
  return IDS.every((id) => ls[id] && ls[id].fade >= 0.999) ? ls : null;
};

async function at(anchor) {
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  await S.waitSim(1.2);
  const ls = await S.until(`the three kitchen loops fully in at ${anchor}`, settled, 6);
  // One more short wait so the camera and the gains have settled after the fades.
  await S.waitSim(0.3);
  const s = st();
  const vol = s.volumes.ambience * s.volumes.master;
  const cur = loopsById();
  for (const id of IDS) {
    const l = cur[id];
    // P2B-018: times the loop's level (its base gain, and the weather's rain for the rain on the window: 0.6 in rain).
    // P7-355: a rain loop also plays at the rain trim, the stack cap and the voice duck (probe ambience.rainMix).
    const rm = s.ambience.rainMix;
    const rainK = l.rain !== null && l.rain !== undefined ? 0.6 * (rm ? rm.cap * rm.duck : 1) : 1;
    const want = distGain(l.distance, RADIUS[id]) * vol * (l.level ?? 1) * rainK;
    if (Math.abs(l.gain - want) > 0.002 + 0.02 * want) throw new Error(`${anchor}: ${id} gain ${l.gain} is not its distance gain ${r2(want)} (distance ${l.distance} m, volume ${vol})`);
  }
  note(`${anchor}: listener (camera) ${JSON.stringify(s.ambience.listener.pos.map(r2))}; ${IDS.map((id) => `${id.replace('sfx_amb_', '')} ${cur[id].gain} at ${cur[id].distance} m pan ${cur[id].pan}`).join(', ')}`);
  return cur || ls;
}

try {
  // The context runs (the key press before this script was a user gesture; the harness has the autoplay flag).
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'rain' });
  await S.waitSim(0.5);
  if (st().ambience.region !== 'ramen_kitchen') return fail(`the mixer's region is ${st().ambience.region}`);

  // 1. By the fridge, then on the stove.
  const fridge = await at('under_fridge');
  const stove = await at('stove_top');
  const fridgeDiff = dB(fridge.sfx_amb_fridge_hum.gain, stove.sfx_amb_fridge_hum.gain);
  const potDiff = dB(stove.sfx_amb_pot_simmer.gain, fridge.sfx_amb_pot_simmer.gain);
  note(`fridge hum ${r2(fridgeDiff)} dB louder at the fridge; pot ${r2(potDiff)} dB louder at the stove`);
  if (!(fridge.sfx_amb_fridge_hum.gain > fridge.sfx_amb_pot_simmer.gain)) return fail('at the fridge the pot is louder than the fridge');
  if (!(stove.sfx_amb_pot_simmer.gain > stove.sfx_amb_fridge_hum.gain)) return fail('at the stove the fridge is louder than the pot');
  if (!(fridgeDiff >= 6)) return fail(`the fridge is only ${r2(fridgeDiff)} dB louder at the fridge than at the stove (want 6)`);
  if (!(potDiff >= 6)) return fail(`the pot is only ${r2(potDiff)} dB louder at the stove than at the fridge (want 6)`);
  for (const [spot, ls] of [['fridge', fridge], ['stove', stove]]) {
    const order = IDS.slice().sort((a, b) => ls[a].distance / RADIUS[a] - ls[b].distance / RADIUS[b]);
    const dg = (id) => ls[id].gain / (ls[id].level || 1) / (ls[id].rain !== null && ls[id].rain !== undefined ? 0.6 : 1);
    for (let i = 1; i < order.length; i++) if (dg(order[i]) > dg(order[i - 1]) + 1e-4) return fail(`${spot}: distance gains out of order by distance: ${order.map((id) => `${id} ${r2(dg(id))}`).join(', ')}`);
  }

  // 2. The Ambience slider: half the volume halves every loop's gain; 0 is silence on the meter.
  const before = ui().settings.audio.ambience;
  if (before !== 0.7) return fail(`the Ambience setting starts at ${before}, want the default 0.7`);
  const g0 = loopsById();
  D.ui('setting', { path: 'audio.ambience', value: 0.35 });
  await S.waitSim(0.3);
  const g1 = loopsById();
  for (const id of IDS) {
    const k = g1[id].gain / g0[id].gain;
    if (Math.abs(k - 0.5) > 0.02) return fail(`Ambience 0.35: ${id} gain went ${g0[id].gain} -> ${g1[id].gain} (x${r2(k)}), want x0.5`);
  }
  note(`Ambience 0.35: gains ${IDS.map((id) => g1[id].gain).join(', ')} (x0.5)`);
  const loud = D.audio('meter');
  D.ui('setting', { path: 'audio.ambience', value: 0 });
  const wall0 = performance.now();
  // P2B-013: the kitchen's reverb tail (RT60 0.7 s) rings on after the loops fall silent: the 1 s meter window starts
  // 1.2 s after the change (the tail is then 100 dB down).
  await S.until('2.2 s of wall time at Ambience 0', () => performance.now() - wall0 > 2200, 30);
  const quiet = D.audio('meter');
  const g2 = loopsById();
  const other = D.audio('log').events.filter((e) => e.type === 'sfx:play' && !e.skipped && e.t > 0).length;
  note(`meter: Ambience 0.35 rms ${r2(loud.rmsDb)} dBFS; Ambience 0 rms ${r2(quiet.rmsDb)} / peak ${r2(quiet.peakDb)} dBFS over ${r2(quiet.sec)} s; loop gains ${IDS.map((id) => g2[id].gain).join(', ')}; ${other} one-shots logged`);
  if (!(loud.rmsDb > -90)) return fail(`the ambience is not heard at 0.35: meter ${r2(loud.rmsDb)} dBFS`);
  if (IDS.some((id) => g2[id].gain !== 0)) return fail('Ambience 0 left a loop with a gain');
  if (!(quiet.rmsDb < -80 && quiet.peakDb < -80)) return fail(`Ambience 0: the meter read rms ${r2(quiet.rmsDb)} / peak ${r2(quiet.peakDb)} dBFS, want under -80`);
  D.ui('setting', { path: 'audio.ambience', value: before });

  // 3. Swap to the street: the kitchen's loops fade out (leaving) while the street's fade in; then only the street's.
  D.audio('log');
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  let saw = null;
  await S.until('the cross-fade (kitchen loops leaving, street loops coming in)', () => {
    const ls = st().loops.filter((l) => l.channel === 'ambience');
    const out = ls.filter((l) => l.leaving && l.region === 'ramen_kitchen');
    const inn = ls.filter((l) => !l.leaving && l.region === 'shotengai');
    if (out.length > 0 && inn.length > 0) saw = { out: out.map((l) => `${l.id} ${l.fade}`), inn: inn.map((l) => `${l.id} ${l.fade}`) };
    return saw || (out.length === 0 && inn.length > 0 ? 'late' : null);
  }, 5);
  if (!saw) return fail('the swap did not overlap the two regions (no cross-fade seen)');
  note(`cross-fade: out ${saw.out.join(', ')}; in ${saw.inn.join(', ')}`);
  const wall1 = performance.now();
  await S.until('the kitchen loops gone 1.2 s after the swap', () => performance.now() - wall1 > 1200 && st().loops.every((l) => l.region !== 'ramen_kitchen'), 30);
  const street = st().loops.filter((l) => l.channel === 'ambience');
  note(`shotengai: ${street.map((l) => `${l.id}${l.bed ? ' (bed)' : ''} ${l.gain}`).join(', ')}`);
  if (!street.some((l) => l.id === 'sfx_amb_rain_glass_roof' && l.bed && l.pos === null)) return fail('shotengai: no rain bed on the arcade roof');

  // Quit to title: every loop stops.
  await S.key('Escape');
  await S.until('the pause menu', () => ui().screen === 'pause', 3, { paused: true });
  for (let i = 0; i < 10 && ui().pause.focus !== 'quit'; i++) await S.key('ArrowDown');
  if (ui().pause.focus !== 'quit') return fail(`pause focus ${ui().pause.focus}`);
  await S.key('Enter');
  await S.until('the title', () => ui().screen === 'title', 3, { paused: true, wallMs: 10000 });
  const t = st();
  const stops = D.audio('log').events.filter((e) => e.type === 'ambience:stop').length;
  note(`title: ${t.loops.length} loops, mixer region ${t.ambience.region}, ${stops} ambience:stop events`);
  if (t.loops.length !== 0) return fail(`quit to title left ${t.loops.length} loops: ${t.loops.map((l) => l.id).join(', ')}`);
  if (t.ambience.region !== null) return fail(`quit to title left the mixer on ${t.ambience.region}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
