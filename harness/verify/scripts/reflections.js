// P2B-009 wet surface reflections. Page-side script (the body of an async function), run once per preset (scenarios
// reflections_low, reflections_medium, reflections_high: the page's ?quality). For each view: loads the region with its
// variant, places the rat with cameraPlace (the real follow camera at rat height) or a fixed rat height camera, hides the
// HUD, shoots refl_<view>_<preset> and checks what `region('reflections')` reports:
//  - low builds none (no SSR, no cards);
//  - medium draws the cards in one draw call (at most 6 a region, the brief), none while nothing is wet (a dry or clear
//    street look), and no SSR;
//  - high traces SSR exactly when the look is wet in a wet floor region (strength > 0), never on a dry look, and draws the
//    cards under it (their glossy streaks, at a lower gain) in one draw call;
//  - the light gem is the same with the reflections on and pinned off (stealth never reads them), within 0.02.
const D = window.__nezumi.debug;
const S = window.__sim;
const q = new URLSearchParams(location.search).get('quality') || 'medium';
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const views = [
  // The vending row at rat height (rain, then the same pose clear by night: nothing is mirrored when dry).
  { id: 'sg_vend_rain', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [6.15, 0, 2.2], yaw: 0, pitch: 0.2, wet: true },
  { id: 'sg_vend_clear', region: 'shotengai', variant: { time: 'night', weather: 'clear' }, feet: [6.15, 0, 2.2], yaw: 0, pitch: 0.2, wet: false },
  // P6-081: the arcade's only day is the morning after the typhoon (P6-038): its clear day look is wet by design (the day
  // layer's wetness 0.7, the sky puddles and the damp tile mirror the washed sky), so the SSR and the cards are on there.
  { id: 'sg_vend_day', region: 'shotengai', variant: { time: 'day', weather: 'clear' }, feet: [6.15, 0, 2.2], yaw: 0, pitch: 0.2, wet: true },
  // M04's start: the vending row, the lanterns and the kissaten sign across the arcade.
  { id: 'sg_m04_rain', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [6.0, 0, -2.8], yaw: 0, pitch: 0.2, wet: true },
  { id: 'sg_m04_clear', region: 'shotengai', variant: { time: 'night', weather: 'clear' }, feet: [6.0, 0, -2.8], yaw: 0, pitch: 0.2, wet: false },
  // Along the arcade under the lantern line (the shotengai_west perf view).
  { id: 'sg_street_rain', region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [3.2, 0, -0.9], yaw: 1.75, pitch: 0.2, wet: true },
  // The back alley in heavy rain, west toward the sodium lamp over the kitchen door.
  { id: 'alley_sodium', region: 'back_alley', variant: { time: 'night', weather: 'heavy_rain' }, feet: [11.5, 0, 0.5], yaw: 0.6, pitch: 0.12, camYaw: -1.81, wet: true },
  // The den (night, clear outside: the floor stays matt, its drip puddles are wet in any weather), over the puddle by the
  // trench toward the bare bulb over the drain.
  { id: 'den_drain', region: 'den', variant: { time: 'night', weather: 'clear' }, feet: [0.35, 0, 0.6], yaw: 2.55, pitch: 0.2, cam: { pos: [-0.25, 0.2, 1.26], target: [1.75, 0.45, -1.1] }, wet: false, puddles: true },
];

try {
  for (const v of views) {
    await D.loadRegion(v.region, v.variant);
    await S.until(`region ${v.region}`, () => D.state().region === v.region && D.state().player && D.state().player.grounded, 15);
    D.hud(false);
    const placed = D.region('cameraPlace', { feet: v.feet, yaw: v.yaw, pitch: v.pitch, ...(v.camYaw !== undefined ? { camYaw: v.camYaw } : {}) });
    if (!placed || placed.ok === false) return fail(`${v.id}: cameraPlace failed ${JSON.stringify(placed)}`);
    if (v.cam) D.setCamera({ pos: v.cam.pos, target: v.cam.target });
    await S.waitSim(0.8);
    const r = D.region('reflections', {});
    note(`${v.id}: mode ${r.mode}, wet ${r.strength}, ssr ${r.ssr ? (r.ssr.active ? `on (${r.ssr.targetMB} MB)` : 'off') : 'none'}, cards ${r.cards ? `${r.cards.cards} (${r.cards.visible} lit, ${r.cards.drawCalls} call)` : 'none'}`);
    if (q === 'low') {
      if (r.mode !== 'none' || r.ssr || r.cards) return fail(`${v.id}: Low built reflections: ${JSON.stringify(r)}`);
    } else if (q === 'medium') {
      if (r.ssr) return fail(`${v.id}: Medium built the SSR`);
      if (!r.cards) return fail(`${v.id}: Medium has no reflection cards`);
      if (r.cards.drawCalls > 6) return fail(`${v.id}: cards take ${r.cards.drawCalls} draw calls (cap 6)`);
      const shouldDraw = v.wet || v.puddles;
      if (shouldDraw && r.cards.drawCalls !== 1) return fail(`${v.id}: wet, but the cards are not drawn`);
      if (!shouldDraw && r.cards.drawCalls !== 0) return fail(`${v.id}: dry look, but the cards are drawn`);
    } else if (q === 'high') {
      if (!r.ssr) return fail(`${v.id}: High has no SSR`);
      if (r.cards && r.cards.drawCalls > 1) return fail(`${v.id}: cards take ${r.cards.drawCalls} draw calls`);
      if (r.ssr.active !== v.wet) return fail(`${v.id}: SSR ${r.ssr.active ? 'on' : 'off'} on a ${v.wet ? 'wet' : 'dry'} look`);
      if (r.ssr.active && r.ssr.copies < 1) return fail(`${v.id}: the SSR never took its opaque copy`);
    }
    // Stealth: the light gem on this held step with the reflections on and pinned off.
    const gemOn = D.state().player.light;
    D.region('reflections', { ssr: false, cards: false });
    await S.frames(2);
    const gemOff = D.state().player.light;
    D.region('reflections', { ssr: null, cards: null });
    await S.frames(2);
    if (Math.abs(gemOn - gemOff) > 0.02) return fail(`${v.id}: light gem ${gemOn} with reflections, ${gemOff} without`);
    await window.__shot(`refl_${v.id}_${q}`);
  }
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
return { ok: true, log };
