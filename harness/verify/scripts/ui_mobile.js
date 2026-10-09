// Menus at phone width, 390 x 800 (P1-008). Page-side script; the scenario sets the viewport first.
// Timing (P2-122): keys are held for whole render frames (S.key); the pause menu stops the sim, so a shot waits for the
// menu's CSS animations to finish (S.uiIdle). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = S.key;
const ui = () => D.ui('state');
await D.loadRegion('den', { time: 'night', weather: 'rain' });
await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
await key('Escape');
if (ui().screen !== 'pause') return fail('pause did not open');
await S.uiIdle('the pause menu to draw in');
await window.__shot('ui_pause_mobile');
await key('ArrowDown');
await key('Enter'); // Settings
await key('ArrowDown');
await key('ArrowDown');
await key('Enter'); // Controls
// Key bindings: down to its row by id (P2-075 added the rumble rows above it).
for (let i = 0; i < 10 && ui().pause.focus !== 'bindings'; i++) await key('ArrowDown');
await key('Enter');
await S.uiIdle('the bindings page to draw in');
if (ui().pause.page !== 'settings_bindings') return fail(`expected bindings, got ${ui().pause.page}`);
await window.__shot('ui_bindings_mobile');
// Every menu row must fit inside the panel width (no horizontal overflow).
const panel = document.querySelector('.variant-pause .menu-panel');
const list = panel.querySelector('.menu-list');
if (list.scrollWidth > list.clientWidth + 2) return fail(`list overflows horizontally: ${list.scrollWidth} > ${list.clientWidth}`);
if (document.documentElement.scrollWidth > window.innerWidth + 1) return fail('page scrolls horizontally');
return { ok: true, log };
