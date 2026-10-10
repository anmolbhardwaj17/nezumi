// P2-026 at phone width (390 x 800, the scenario sets the viewport): the den corner and Ginko's briefing card fit the
// screen with no horizontal overflow and every row readable. Staging by debug (the card opens without the walk).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const den = () => D.ui('den');
const inside = (r) => r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5;
try {
  if (!den().active) return fail('not in the den hub');
  const corner = document.querySelector('.den-hud').getBoundingClientRect();
  note(`viewport ${innerWidth}x${innerHeight}, corner ${[corner.left, corner.top, corner.right, corner.bottom].map(Math.round)}`);
  if (!inside(corner)) return fail('the den corner is off screen');
  D.ui('den', { card: true });
  await S.until('the briefing card', () => den().card.visible, 2, { paused: true });
  await S.uiIdle('the card to draw in');
  const panel = document.querySelector('.variant-brief .menu-panel').getBoundingClientRect();
  note(`card panel ${[panel.left, panel.top, panel.right, panel.bottom].map(Math.round)}, page scroll width ${document.documentElement.scrollWidth}`);
  if (!inside(panel)) return fail('the briefing card is off screen');
  if (document.documentElement.scrollWidth > innerWidth) return fail('horizontal overflow');
  for (const row of document.querySelectorAll('.variant-brief .menu-row')) {
    const r = row.getBoundingClientRect();
    if (!inside(r) || row.scrollWidth > row.clientWidth + 1) return fail(`row "${row.textContent}" overflows`);
  }
  for (const t of document.querySelectorAll('.variant-brief .brief-head *')) {
    if (t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).overflow !== 'visible') return fail(`"${t.textContent}" is clipped`);
  }
  await window.__shot('den_hub_phone');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
