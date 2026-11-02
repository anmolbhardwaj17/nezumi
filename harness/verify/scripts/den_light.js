// Light sampling and the light gem in the den at night (P2-007). Page-side script, debug API only.
// Asserts: under the stove lantern the light is at least 0.6, behind the chest pier at most 0.3 (with a shadow ray really
// blocked there), the readability fill and rim lights change neither value, the 10 Hz player sample and the HUD gem follow,
// and one sample costs under 0.3 ms. Shoots den_light_gem_lit and den_light_gem_dark.
// Timing (P2-122): waits are sim time, render frames or game conditions (window.__sim); shots hold the sim. No sleeps.
// P5-086: the den candles flutter (the gem follows them by the region's visual clock), so the two levels are judged over
// held visual clock phases (S.gemRanges): the lit spot at its darkest phase, the dark one at its brightest. The rest (the
// rays, the fill and rim switch, the 10 Hz player sample) is read with the visual clock held on those phases.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => {
  D.region('visualClock', { at: null });
  return { ok: false, reason, log };
};
const LIT = [-0.48, 0, -1.17]; // 25 cm from the stove lantern (a candle 12 cm over the floor)
const DARK = [-1.25, 0, 1.3]; // west of the chest pier, away from the candles
try {
  await D.loadRegion('den', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);

  const info = D.region('lightInfo');
  log.push(`ambient ${info.ambient} sources ${info.sources.length}`);
  if (!(info.ambient < 0.2)) return fail(`night ambient should be under 0.2, got ${info.ambient}`);
  if (info.sources.length < 5) return fail(`expected the den lights as sources, got ${info.sources.length}`);

  const ranges = await S.gemRanges([['lit', LIT], ['dark', DARK]]);
  log.push(`over the held candle phases: lit ${ranges.lit.min} to ${ranges.lit.max}, dark ${ranges.dark.min} to ${ranges.dark.max}`);
  if (ranges.lit.min < 0.6) return fail(`under the stove lantern should be at least 0.6 on every candle phase, got ${ranges.lit.min}`);
  if (ranges.dark.max > 0.3) return fail(`behind the chest pier should be at most 0.3 on every candle phase, got ${ranges.dark.max}`);

  // Both points and the fill and rim switch happen in one synchronous block on a held phase (the dark spot's brightest).
  D.region('visualClock', { at: ranges.dark.maxAt });
  await S.waitSim(0.04);
  const probe = (() => {
    const lit = D.region('lightAt', { pos: LIT, detail: true });
    const dark = D.region('lightAt', { pos: DARK, detail: true });
    D.region('readability', { scale: 0 });
    const litOff = D.region('lightAt', { pos: LIT });
    const darkOff = D.region('lightAt', { pos: DARK });
    D.region('readability', { scale: 1 });
    return { lit, dark, litOff, darkOff };
  })();
  log.push(`lit ${JSON.stringify(probe.lit)} dark ${JSON.stringify(probe.dark)} fill/rim off: ${probe.litOff} ${probe.darkOff}`);
  if (probe.dark.blocked.length < 1) return fail('no shadow ray was blocked behind the pier');
  if (probe.litOff !== probe.lit.level || probe.darkOff !== probe.dark.level) return fail('switching fill and rim off changed the light level');

  // Speed: 1000 samples in one call, timed with performance.now.
  const bench = D.region('lightBench', { n: 1000 });
  log.push(`bench ${JSON.stringify(bench)}`);
  if (!(bench.msPerCall < 0.3)) return fail(`a sample must cost under 0.3 ms, got ${bench.msPerCall}`);

  // The player's own 10 Hz sample and the HUD gem follow the rat.
  const yaw = 0;
  D.region('visualClock', { at: ranges.lit.minAt });
  D.region('cameraPlace', { feet: LIT, yaw: Math.PI, pitch: 0.35 });
  await S.waitSim(0.7);
  const litState = D.state().player.light;
  const litHud = D.ui('state').hud;
  log.push(`player lit ${litState} gem step ${litHud.lightStep} ${litHud.lightLabel}`);
  if (litState < 0.6) return fail(`state().player.light under the lantern should be at least 0.6, got ${litState}`);
  if (litHud.lightStep < 2) return fail(`gem should be Lit or Bright, step ${litHud.lightStep}`);
  await S.shot('den_light_gem_lit');

  D.region('visualClock', { at: ranges.dark.maxAt });
  D.region('cameraPlace', { feet: DARK, yaw: Math.PI / 2, pitch: 0.35 });
  await S.waitSim(0.7);
  const darkState = D.state().player.light;
  const darkHud = D.ui('state').hud;
  log.push(`player dark ${darkState} gem step ${darkHud.lightStep} ${darkHud.lightLabel}`);
  if (darkState > 0.3) return fail(`state().player.light behind the pier should be at most 0.3, got ${darkState}`);
  if (darkHud.lightStep > 1) return fail(`gem should be Hidden or Dim, step ${darkHud.lightStep}`);
  if (darkHud.lightStep >= litHud.lightStep) return fail('the gem did not change between the lit and the dark spot');
  await S.shot('den_light_gem_dark');
  D.region('visualClock', { at: null });
  void yaw;
  return { ok: true, log };
} catch (e) {
  D.region('readability', { scale: 1 });
  D.region('visualClock', { at: null });
  return fail(String(e && e.message ? e.message : e));
}
