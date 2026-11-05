// P6-004: the results with every card at a phone's 844x390 (M10: rank up, chain, dish). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const ms = () => D.mission('state');
try {
  D.mission('resetSave');
  await D.startMission('M10');
  await S.until('M10 running', () => ms().status === 'running', 60, { wallMs: 90000 });
  await S.waitSim(0.3);
  for (let i = 0; i < 400 && ms().status !== 'complete'; i++) {
    const o = ms().objective;
    if (o) D.mission('complete', { id: o.id });
    D.mission('skipDialogue');
    await S.frames(3);
  }
  await S.until('the results', () => D.ui('state').screen === 'results', 8, { paused: true, wallMs: 20000 });
  await S.until('the preview', () => D.ui('results').preview.current, 10, { paused: true, wallMs: 20000 });
  await new Promise((r) => setTimeout(r, 300));
  const r = D.ui('results');
  log.push(`viewport ${innerWidth}x${innerHeight}, panel ${JSON.stringify(r.panel)}, cards ${JSON.stringify(r.cards)}`);
  if (innerWidth !== 844) return fail(`viewport ${innerWidth}`);
  if (r.panel[0] < 0 || r.panel[2] > innerWidth) return fail('the panel leaves the screen');
  for (const c of r.cards) {
    if (c.box[0] < r.panel[2] || c.box[2] > innerWidth || c.box[3] > innerHeight || c.box[1] < 0) return fail(`a card leaves the screen or sits on the panel: ${JSON.stringify(c)}`);
  }
  const next = document.querySelector('.variant-results .menu-row[data-id="next"]').getBoundingClientRect();
  log.push(`Next row ${Math.round(next.top)} to ${Math.round(next.bottom)}`);
  if (next.height < 20 || next.bottom > r.panel[3] || next.top < r.panel[1]) return fail('Next is not on the card');
  await window.__shot('results_celebrate_phone');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
