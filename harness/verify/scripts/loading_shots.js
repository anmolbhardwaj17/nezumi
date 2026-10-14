// P2-112 shots: the loading screen as a still (debug loadingDemo, a real tip from tips.json) with a tip that has an
// {action} token: keyboard glyph, then an Xbox pad (fake navigator.getGamepads, one button press so the prompts switch),
// then phone width (390 x 800) with the longest Chapter 1 tip. Checks that the glyph is drawn and nothing overflows.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const uiIdle = S.uiIdle || (async () => {
  const busy = () => document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  await S.until('the UI animations to finish', () => busy().length === 0, 1, { paused: true, wallMs: 8000 });
  await S.frames(1);
});
/**
 * P2-184: the key art is in the DOM, loaded and decoded before a shot. `every` on an empty list was true, so about 1 shot in 3
 * was taken before the art's img existed. Waits for the loading screen to be up with its art slot holding the key art
 * (`loading.art === 'keyart'`), at least one img, every img complete with pixels, then `decode()` (the img decodes async, so
 * a complete img can still paint blank for a frame) and two frames.
 */
const artImgs = () => [...document.querySelectorAll('#loading-screen .ink-art-slot img')];
const imgsLoaded = async () => {
  await S.until('the key art in the DOM and loaded', () => {
    const l = ui().loading;
    const imgs = artImgs();
    return !!l && l.visible && l.art === 'keyart' && imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0);
  }, 2, { paused: true, wallMs: 10000 });
  await Promise.all(artImgs().map((i) => (typeof i.decode === 'function' ? i.decode().catch(() => null) : null)));
  await S.frames(2);
};
/** The art is still there right before the shot (nothing hid or replaced the loading screen meanwhile). */
const artProblem = () => {
  const l = ui().loading;
  const imgs = artImgs();
  if (!l || !l.visible) return `the loading screen is not up (${JSON.stringify(l && { phase: l.phase, art: l.art })})`;
  if (l.art !== 'keyart' || imgs.length === 0) return `no key art in the loading screen (art ${l.art}, ${imgs.length} img)`;
  const bad = imgs.filter((i) => !i.complete || !i.naturalWidth);
  return bad.length ? `${bad.length} key art img not loaded` : null;
};
const overflow = () => {
  const out = [];
  for (const sel of ['.loading-caption', '.loading-tip-text', '.ink-title', '.loading-progress']) {
    const e = document.querySelector(sel);
    const r = e.getBoundingClientRect();
    if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5) out.push(`${sel} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
    if (sel !== '.loading-caption' && e.scrollWidth > e.clientWidth + 1) out.push(`${sel} scrolls ${e.scrollWidth} > ${e.clientWidth}`);
  }
  if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
  return out;
};
try {
  const view = innerWidth;
  if (view === 1280) {
    const k = D.ui('loadingDemo', { chapter: 1, title: 'Kitchen After Close', tipId: 'tip_ch1_27', progress: 0.62 });
    await imgsLoaded();
    await uiIdle();
    note(`keyboard: "${k.tipLabel}" glyphs ${JSON.stringify(ui().loading.glyphs)}`);
    if (!ui().loading.glyphs.length) return fail('no glyph drawn for {sneak}');
    if (document.querySelectorAll('.loading-tip-text .glyph').length !== 1) return fail('expected one glyph in the tip');
    const art_keys = artProblem();
    if (art_keys) return fail(`before loading_screen_keys_1280x720: ${art_keys}`);
    note(`loading_screen_keys_1280x720: art ${ui().loading.art} ${ui().loading.image}, ${artImgs().length} img`);
    await window.__shot('loading_screen_keys_1280x720');
    const pad = { connected: true, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [pad];
    pad.buttons[12] = { pressed: true, value: 1 };
    await S.frames(3);
    pad.buttons[12] = { pressed: false, value: 0 };
    await S.until('the pad prompts', () => ui().promptDevice !== 'keyboard', 2, { paused: true, wallMs: 5000 });
    await S.frames(3);
    const p = ui().loading;
    note(`pad (${ui().promptDevice}): "${p.tipLabel}" glyphs ${JSON.stringify(p.glyphs)}`);
    if (!p.glyphs.length || p.glyphs[0] === k.glyphs?.[0]) return fail(`the tip glyph did not switch to the pad: ${JSON.stringify(p.glyphs)}`);
    const bad = overflow();
    if (bad.length) return fail(`overflow at 1280: ${bad.join('; ')}`);
    const art_pad = artProblem();
    if (art_pad) return fail(`before loading_screen_pad_1280x720: ${art_pad}`);
    note(`loading_screen_pad_1280x720: art ${ui().loading.art} ${ui().loading.image}, ${artImgs().length} img`);
    await window.__shot('loading_screen_pad_1280x720');
  } else {
    const long = (window.__scriptData?.tips || []).filter((t) => t.chapter === 1).sort((a, b) => b.text.length - a.text.length)[0];
    D.ui('loadingDemo', { chapter: 1, title: 'Kitchen After Close', tipId: long.id, progress: 0.4 });
    await imgsLoaded();
    await uiIdle();
    const bad = overflow();
    note(`phone ${innerWidth}x${innerHeight}, tip ${long.id} (${long.text.length} chars), overflow ${JSON.stringify(bad)}`);
    if (bad.length) return fail(`overflow at ${innerWidth}: ${bad.join('; ')}`);
    const art_390x800 = artProblem();
    if (art_390x800) return fail(`before loading_screen_390x800: ${art_390x800}`);
    note(`loading_screen_390x800: art ${ui().loading.art} ${ui().loading.image}, ${artImgs().length} img`);
    await window.__shot('loading_screen_390x800');
  }
  D.ui('loadingDemo', { hide: true });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
