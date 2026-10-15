// P2B-007: the character light probes in the den at night. Checks: the den's probe grid is applied (fresh hash), Haru and
// the other characters sample it every frame (CPU microseconds logged), the follow fill follows it, and the light gem never
// reads it: `state().player.light` at the 8 den positions of den_bake_light, each on one held sim step, is identical with
// the probes on and pinned off (`region('probes', {on})`). On Low (`quality: low` in the scenario) the probes stay off and
// the fill is the preset's. Page-side script, debug API only. Timing: sim holds (P2-093).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const POS = [
  ['lit', [-0.48, 0, -1.17]],
  ['dark', [-1.25, 0, 1.3]],
  ['nest', [-2.1, 0, 1.01]],
  ['ladder', [-2.01, 0, -0.85]],
  ['stall', [-0.05, 0, 1.25]],
  ['tetsu', [3.0, 0, 0.75]],
  ['hatch', [4.45, 0, -0.3]],
  ['bridge_w', [0.3, 0, -0.5]],
];
try {
  const low = D.ui('state').quality === 'low' || new URLSearchParams(location.search).get('quality') === 'low';
  const st = D.region('probes', { reset: true });
  if (!st) return fail('no probe status for the den');
  log.push(`probes ${st.state} ${st.reason || ''} hash ${st.hash ?? '-'} dims ${JSON.stringify(st.dims ?? null)} step ${JSON.stringify(st.step ?? null)} ref ${st.ref ?? '-'} load ${st.ms ?? '-'} ms`);
  if (st.state !== 'applied') return fail(`the den's probes are ${st.state} (${st.reason || ''})`);
  await S.waitSim(0.5);
  const run = D.region('probes');
  log.push(`after 0.5 s: ${run.cpu.actors} actors sampled of ${run.cpu.registered} registered, ${run.cpu.usMean} us a frame mean, ${run.cpu.usMax} us worst over ${run.cpu.frames} frames; fill ${JSON.stringify(run.fill)}`);
  if (low) {
    if (run.cpu.actors !== 0) return fail(`Low: ${run.cpu.actors} actors sampled (the probes must stay off on Low)`);
    if (!run.fill || run.fill.fillColor !== '#ffd9b0') return fail(`Low: the follow fill is ${run.fill && run.fill.fillColor}, not the night preset #ffd9b0`);
  } else {
    if (run.cpu.actors < 1) return fail('no actor sampled the probes');
    if (!run.player) return fail('the player rat has no probe sample');
    if (run.cpu.usMean > 300) return fail(`probes cost ${run.cpu.usMean} us a frame (cap 300)`);
  }
  const T0 = Math.max(6, Math.ceil(S.hold().t) + 1);
  let worst = 0;
  const rows = [];
  for (const [i, [id, p]] of POS.entries()) {
    S.release();
    D.region('cameraPlace', { feet: p, yaw: 0, pitch: 0.35 });
    await S.holdAt(T0 + i * 1.5);
    D.region('probes', { on: true });
    await D.frames(2);
    const on = D.region('lightResample');
    const fillOn = D.region('probes').fill;
    D.region('probes', { on: false });
    await D.frames(2);
    const off = D.region('lightResample');
    D.region('probes', { on: null });
    const d = Math.abs(on - off);
    worst = Math.max(worst, d);
    rows.push(`${id} ${on}/${off} fill ${fillOn ? fillOn.fillIntensity + ' ' + fillOn.fillColor : '-'}`);
  }
  S.release();
  log.push(`light on/off: ${rows.join(', ')}; max difference ${worst}`);
  if (worst !== 0) return fail(`the light gem changed with the probes (max difference ${worst})`);
  return { ok: true, log };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
