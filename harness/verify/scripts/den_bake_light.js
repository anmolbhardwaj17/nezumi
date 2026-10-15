// P2B-006: the baked light never feeds the stealth light. At 8 fixed den positions (the den_light_gem pair plus the nest,
// ladder, stall, Tetsu's mat, the hatch and the pipe bridge), on one held sim step each, `state().player.light` is read with
// the bake on and again with it faded off (`region('bake', {on: false})`, the same frame as ?bake=0): the difference must be
// 0.0. Each position is held at a fixed absolute sim time, so a page opened with ?bake=0 logs the same numbers (A/B across
// pages). Also logs the bake status and its build ms. Page-side script, debug API only. Timing: sim holds (P2-093).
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
  const st = D.region('bake');
  if (!st) return fail('no bake status for the den');
  log.push(`bake ${st.state} ${st.reason || ''} hash ${st.hash ?? '-'} meshes ${st.meshes ?? '-'} verts ${st.verts ?? '-'} +tris ${st.addedTriangles ?? '-'} ms ${JSON.stringify(st.ms || {})}`);
  const lp = D.region('loadProfile');
  if (lp) log.push(`den load: region build ${lp.buildMs} ms, build hooks ${lp.hooksMs} ms (the bake is in the hooks)`);
  const applied = st.state === 'applied';
  const T0 = 6;
  log.push(`sim time at start ${S.hold().t.toFixed(2)}`);
  if (S.hold().t > T0 - 1) return fail(`sim time ${S.hold().t.toFixed(2)} is past the first fixed hold (${T0} s)`);
  let worst = 0;
  const rows = [];
  for (const [i, [id, p]] of POS.entries()) {
    S.release();
    D.region('cameraPlace', { feet: p, yaw: 0, pitch: 0.35 });
    await S.holdAt(T0 + i * 1.5);
    const on = D.region('lightResample');
    const gemOn = D.state().player.light;
    if (applied) D.region('bake', { on: false });
    const off = D.region('lightResample');
    const gemOff = D.state().player.light;
    if (applied) D.region('bake', { on: true });
    const d = Math.abs(gemOn - gemOff);
    worst = Math.max(worst, d);
    rows.push(`${id} ${gemOn}/${gemOff}`);
    if (on !== gemOn || off !== gemOff) return fail(`${id}: lightResample ${on}/${off} but state ${gemOn}/${gemOff}`);
  }
  S.release();
  log.push(`light on/off at t ${T0}+1.5k: ${rows.join(', ')}; max difference ${worst}`);
  if (worst !== 0) return fail(`the light gem changed with the bake (max difference ${worst})`);
  return { ok: true, log };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
