// Menus at phone width, 390 x 800 (P1-008). Page-side script; the scenario sets the viewport first.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = async (code) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  await sleep(70);
  window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
  await sleep(90);
};
const ui = () => D.ui('state');
await D.loadRegion('den', { time: 'night', weather: 'rain' });
for (let i = 0; i < 120 && !(D.state().player && D.state().player.grounded); i++) await sleep(50);
await key('Escape');
if (ui().screen !== 'pause') return fail('pause did not open');
await sleep(250);
await window.__shot('ui_pause_mobile');
await key('ArrowDown');
await key('Enter'); // Settings
await key('ArrowDown');
await key('ArrowDown');
await key('Enter'); // Controls
// Key bindings: down to its row by id (P2-075 added the rumble rows above it).
for (let i = 0; i < 10 && ui().pause.focus !== 'bindings'; i++) await key('ArrowDown');
await key('Enter');
await sleep(250);
if (ui().pause.page !== 'settings_bindings') return fail(`expected bindings, got ${ui().pause.page}`);
await window.__shot('ui_bindings_mobile');
// Every menu row must fit inside the panel width (no horizontal overflow).
const panel = document.querySelector('.variant-pause .menu-panel');
const list = panel.querySelector('.menu-list');
if (list.scrollWidth > list.clientWidth + 2) return fail(`list overflows horizontally: ${list.scrollWidth} > ${list.clientWidth}`);
if (document.documentElement.scrollWidth > window.innerWidth + 1) return fail('page scrolls horizontally');
return { ok: true, log };
