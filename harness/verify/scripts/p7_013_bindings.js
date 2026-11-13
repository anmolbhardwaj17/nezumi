// P7-013 / P7-126: the Key bindings page at the window size of the run: whole rows, a one line key hint, Reset and Back
// reachable. Page-side script (shoot --script or a scenario at 1280x720).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = S.key;
const ui = () => D.ui('state');
const focusId = () => (ui().pause || {}).focus;
const moveTo = async (id) => {
  for (let i = 0; i < 24 && focusId() !== id; i++) await key('ArrowDown');
  return focusId() === id;
};
try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  await key('Escape');
  if (!(await moveTo('settings'))) return fail('no Settings row');
  await key('Enter');
  if (!(await moveTo('controls'))) return fail('no Controls row');
  await key('Enter');
  if (!(await moveTo('bindings'))) return fail('no Key bindings row');
  await key('Enter');
  if (ui().pause.page !== 'settings_bindings') return fail(`page is ${ui().pause.page}`);
  await S.uiIdle('the bindings page to settle');
  const box = document.querySelector('.menu-shell:not([hidden]) .menu-list');
  const lr = box.getBoundingClientRect();
  const keys = document.querySelector('.menu-shell:not([hidden]) .menu-keys');
  const kr = keys.getBoundingClientRect();
  const lineH = parseFloat(getComputedStyle(keys).lineHeight) || 16;
  const lines = Math.round(kr.height / lineH);
  const cut = [];
  for (const li of box.querySelectorAll('.menu-row')) {
    const r = li.getBoundingClientRect();
    if (r.top < lr.top - 1 || r.bottom > lr.bottom + 1) cut.push(li.dataset.id);
  }
  log.push(`list ${Math.round(lr.top)}..${Math.round(lr.bottom)}, hint ${Math.round(kr.height)}px (~${lines} line), rows cut: ${cut.join(',') || 'none'} at ${innerWidth}x${innerHeight}`);
  await window.__shot('p7_013_bindings');
  if (!(await moveTo('bind_reset'))) return fail('Reset to defaults is not reachable');
  await S.uiIdle('the list to settle on Reset');
  const rr = document.querySelector('.menu-row[data-id="bind_reset"]').getBoundingClientRect();
  const lr2 = box.getBoundingClientRect();
  log.push(`reset row ${Math.round(rr.top)}..${Math.round(rr.bottom)} list ${Math.round(lr2.top)}..${Math.round(lr2.bottom)}`);
  if (rr.top < lr2.top - 1 || rr.bottom > lr2.bottom + 1) return fail('Reset is cut off even when focused');
  await window.__shot('p7_013_bindings_reset');
  for (let i = 0; i < 6 && ui().screen !== 'play'; i++) await key('Escape'); // leave the menu: the next script needs the sim running
  if (ui().screen !== 'play') return fail(`could not leave the menu: ${ui().screen}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e));
}
