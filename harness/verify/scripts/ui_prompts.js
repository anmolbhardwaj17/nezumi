// Device aware prompts (P2-075). Page-side script, run twice by the scenario: at 1920x1080, then at 1280x720 (it names its shots
// by the window size). SHOT SCRIPT for the stills (it places the rat with cameraPlace and spawns a standing cook so the Hide
// prompt shows); the checks drive the real devices: keyboard events on window and a stubbed navigator.getGamepads with an Xbox
// id and a DualSense id, through GamepadDevice -> bindings -> InputManager -> HUD.
//   every run: the Hide prompt and a tutorial hint, shot for keyboard, Xbox and PlayStation (prompts_<device>_<w>x<h>)
//   720p run:  one frame switch (the HUD prompt and hint redraw on the very poll the device changed), rumble on a landing and on
//              detection with the toggle on and none with it off (stubbed actuators), menu key hints and the rebinding page per device
// Timing (P2-122): pad buttons and keys are held for whole render frames (the input is polled once per frame), the jump
// for sim time; play waits are game conditions with sim second timeouts, menu waits (the sim is paused) count wall time
// and menu shots wait for the CSS animations to finish (S.uiIdle). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const hud = () => ui().hud;
const size = `${window.innerWidth}x${window.innerHeight}`;
const XBOX_ID = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const DS_ID = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';

const rig = (window.__promptRig ||= (() => {
  const calls = [];
  const mk = (id, index) => ({
    id,
    index,
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
    // Stubbed actuator: records every effect the game asks for.
    vibrationActuator: { effects: ['dual-rumble'], playEffect: (type, p) => (calls.push({ pad: index, type, ...p }), Promise.resolve('complete')) },
  });
  const pads = { xbox: mk(XBOX_ID, 0), ds: mk(DS_ID, 1) };
  navigator.getGamepads = () => [pads.xbox, pads.ds];
  return { pads, calls, placed: false };
})());
const { pads, calls } = rig;

/** A pad button held for `frameCount` render frames (or `o.sec` of sim), then released for two frames. */
const press = async (pad, b, frameCount = 5, o = {}) => {
  pad.buttons[b] = { pressed: true, value: 1 };
  if (o.sec) await S.waitSim(o.sec);
  else await S.frames(frameCount);
  pad.buttons[b] = { pressed: false, value: 0 };
  await S.frames(2);
};
const key = S.key;
const ctx = () => `hud ${JSON.stringify({ prompt: hud().prompt, dev: hud().promptDevice, hint: hud().hint, hintDev: hud().hintDevice })}, device ${ui().promptDevice}`;
/** In play: `simSec` of sim. In a menu (the sim is paused) pass `o.paused`. */
const until = (what, fn, simSec = 6, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const menu = { paused: true, wallMs: 10000 };
// A harmless input on each device: an unbound key, the Guide / PS button (bound to nothing in play).
const use = {
  keyboard: () => key('KeyL'),
  xbox: () => press(pads.xbox, 16),
  playstation: () => press(pads.ds, 16),
};
const want = {
  keyboard: { prompt: 'E Hide', hint: 'Hold C to sneak, then E to hide' },
  xbox: { prompt: 'X Hide', hint: 'Hold RS to sneak, then X to hide' },
  playstation: { prompt: 'Square Hide', hint: 'Hold R3 to sneak, then Square to hide' },
};
const place = async () => {
  D.region('cameraPlace', { feet: [-1.5, 0, 1.48], yaw: 0.25, pitch: 0.22 });
  await S.waitSim(0.4);
};

try {
  if (D.state().region !== 'ramen_kitchen') return fail(`expected ramen_kitchen, got ${D.state().region}`);
  if (!rig.placed) {
    await until('player on the ground', () => D.state().player && D.state().player.grounded, 10);
    // The Hide prompt needs an AI human in the region (P2-043): a cook standing by the fridge, far from the dish rack.
    if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'under_fridge', route: [] } })) return fail('could not spawn the cook');
    D.ui('demoObjective', { title: 'Kitchen After Close', text: 'Get under the dish rack cloth before the cook turns', step: 2, total: 5, hint: 'Hold {sneak} to sneak, then {interact} to hide' });
    rig.placed = true;
  }
  await place();
  await until('the Hide prompt', () => D.state().player.focus === 'hide:hide_dish_rack' && hud().prompt && hud().prompt.includes('Hide'));
  log.push(`${size}: focus ${D.state().player.focus}`);

  // ---- The same prompt and hint on each device.
  for (const dev of ['keyboard', 'xbox', 'playstation']) {
    await use[dev]();
    await until(`${dev} prompt`, () => hud().promptDevice === dev && hud().hintDevice === dev);
    const h = hud();
    log.push(`${size} ${dev}: prompt "${h.prompt}" (${h.promptGlyph.kind}), hint "${h.hint}" [${h.hintGlyphs.map((g) => `${g.label}:${g.kind}`).join(' ')}]`);
    if (h.prompt !== want[dev].prompt) return fail(`${dev} prompt is "${h.prompt}", expected "${want[dev].prompt}"`);
    if (h.hint !== want[dev].hint) return fail(`${dev} hint is "${h.hint}", expected "${want[dev].hint}"`);
    const glyphs = document.querySelectorAll('.hud-prompt .glyph svg, .hud-prompt .glyph .keycap, .hud-hint .glyph');
    if (glyphs.length < 3) return fail(`${dev}: only ${glyphs.length} glyph elements drawn`);
    if (document.querySelector('.hud-prompt img, .hud-hint img')) return fail('a prompt uses an image file');
    await S.waitSim(0.15);
    await S.shot(`prompts_${dev}_${size}`);
  }
  if (window.innerWidth !== 1280) return { ok: true, log };

  // ---- One frame switch: the prompt and the hint are redrawn on the same input poll that saw the new device.
  for (const [dev, go] of [['xbox', () => (pads.xbox.buttons[16] = { pressed: true, value: 1 })], ['keyboard', () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }))], ['playstation', () => (pads.ds.buttons[16] = { pressed: true, value: 1 })]]) {
    const f0 = ui().frame;
    go();
    let s = ui();
    for (let i = 0; i < 30 && s.promptDevice !== dev; i++) {
      await frame();
      s = ui();
    }
    const h = s.hud;
    const frames = s.frame - f0;
    log.push(`switch to ${dev}: input saw it on poll ${s.promptChangedAt}, prompt drawn on poll ${h.promptSerial}, hint on ${h.hintSerial}, ${frames} frame(s) after the input`);
    if (s.promptDevice !== dev) return fail(`device did not switch to ${dev}`);
    if (h.promptDevice !== dev || h.promptSerial !== s.promptChangedAt) return fail(`prompt redraw lagged: poll ${h.promptSerial} vs device change ${s.promptChangedAt}`);
    if (h.hintDevice !== dev || h.hintSerial !== s.promptChangedAt) return fail(`hint redraw lagged: poll ${h.hintSerial} vs device change ${s.promptChangedAt}`);
    if (frames > 2) return fail(`switch took ${frames} frames`);
    pads.xbox.buttons[16] = pads.ds.buttons[16] = { pressed: false, value: 0 };
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyL' }));
    await S.waitSim(0.15);
  }

  // ---- Rumble: a real full jump on the Xbox pad (A held 0.3 s, a 0.5 m fall) and the cook spotting the rat.
  const jump = async () => {
    const before = calls.length;
    await until('grounded', () => D.state().player.grounded && D.state().player.mode === 'ground', 4);
    await press(pads.xbox, 0, 0, { sec: 0.32 });
    await until('landed', () => D.state().player.grounded && D.state().player.mode === 'ground', 4);
    await S.waitSim(0.2);
    return calls.slice(before);
  };
  D.ui('setting', { path: 'controls.rumble', value: true });
  const on = await jump();
  const land = D.state().player.lastLanding;
  log.push(`rumble on: landing ${JSON.stringify(land)} -> ${on.length} effect(s) ${JSON.stringify(on)}; log ${JSON.stringify(ui().rumble.last)}`);
  if (!(on.length >= 1 && on[0].pad === 0 && on[0].type === 'dual-rumble' && on[0].strongMagnitude > 0)) return fail('no rumble on the Xbox pad for the landing');
  D.ui('setting', { path: 'controls.rumble', value: false });
  const off = await jump();
  log.push(`rumble off: ${off.length} effect(s), skipped ${ui().rumble.skipped}`);
  if (off.length !== 0) return fail(`rumble played with the toggle off: ${JSON.stringify(off)}`);
  D.ui('setting', { path: 'controls.rumble', value: true });
  // ---- Menus: key hints and the rebinding page per device (Start on the DualSense opens the pause menu).
  await press(pads.ds, 9);
  await until('pause', () => ui().screen === 'pause', 6, menu);
  const go = async (id) => {
    for (let i = 0; i < 12 && ui().pause.focus !== id; i++) await press(pads.ds, 13);
    if (ui().pause.focus !== id) throw new Error(`could not focus ${id}`);
    await press(pads.ds, 0);
  };
  await go('settings');
  await go('controls');
  const rows = ui().pause.items.map((i) => i.id);
  if (!rows.includes('rumble') || !rows.includes('rumble_strength')) return fail(`controls rows ${rows.join(' ')}`);
  await go('bindings');
  if (ui().pause.page !== 'settings_bindings') return fail(`expected the bindings page, got ${ui().pause.page}`);
  const hints = {};
  for (const dev of ['playstation', 'xbox', 'keyboard']) {
    if (dev !== 'playstation') await use[dev]();
    await until(`${dev} key hints`, () => ui().promptDevice === dev && (dev === 'keyboard' ? ui().pause.keyHint.includes('Enter') : true), 6, menu);
    await S.uiIdle(`the ${dev} hints to draw`);
    hints[dev] = ui().pause.keyHint;
    const padGlyphs = [...document.querySelectorAll('.menu-shell[data-menu="pause"] .menu-row .glyph')].map((g) => g.dataset.device);
    log.push(`${dev}: hints "${hints[dev]}", row glyph devices ${[...new Set(padGlyphs)].join(',')}`);
    await window.__shot(`prompts_bindings_${dev}`);
  }
  if (!hints.playstation.includes('Cross Select') || !hints.playstation.includes('Circle Back')) return fail(`PlayStation hints: ${hints.playstation}`);
  if (!hints.xbox.includes('A Select') || !hints.xbox.includes('B Back')) return fail(`Xbox hints: ${hints.xbox}`);
  if (!hints.keyboard.includes('Enter Select') || !hints.keyboard.includes('Esc Back')) return fail(`keyboard hints: ${hints.keyboard}`);
  // Leave the menus.
  for (let i = 0; i < 6 && ui().screen === "pause"; i++) await key("Escape");
  if (ui().screen !== 'play') return fail(`menus did not close: ${ui().screen}`);
  // ---- Rumble on detection: the cook spots the rat (staged), the buzz goes to the pad in use.
  await press(pads.ds, 16); // the DualSense is now the pad in use: rumble goes there
  const b4 = calls.length;
  D.region('aiAlert', { id: 'cook' });
  await until('detection rumble', () => calls.length > b4, 3);
  const det = calls.slice(b4);
  log.push(`detection on the DualSense: ${JSON.stringify(det)}`);
  if (det[0].pad !== 1) return fail('the detection rumble did not go to the pad in use (DualSense)');

  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
