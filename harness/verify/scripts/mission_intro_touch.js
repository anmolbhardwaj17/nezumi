// P7-354: a mission intro on a phone (touch page, 844 x 390) with intros=1. M02 from the den hub (M01 done): its story start
// plays M02_intro, stills of s1 to s3 at phone size (mission_intro_phone_<s>: letterbox, subtitle, camera clear, the touch
// skip button laid over the cutscene's "Hold to skip" prompt), then a real finger held on that button skips it (cutscene:end
// skipped) and M02 has control; intro_M02 is saved seen.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const cut = () => ui().cutscene;
const sub = () => {
  const b = document.querySelector('.subtitle-box');
  return b && !b.hidden ? b.textContent : null;
};
const wallMark = () => D.events().reduce((m, e) => Math.max(m, Number(e.w) || 0), 0);
const endsSince = (w) => D.events().filter((e) => e.type === 'cutscene:end' && Number(e.w) > w).map((e) => e.data);

try {
  D.mission('resetSave');
  D.ui('den', { save: { completed: ['M01'], eventsSeen: ['den_miso_runner', 'intro_M01'], cardsSeen: ['ch1_start'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const w0 = wallMark();
  await D.startMission('M02', { story: true });
  await S.until('M02_intro', () => cut().playing && cut().id === 'M02_intro', 30, { paused: true, wallMs: 60000 });
  const tl = cut().timeline;
  for (const t of tl.slice(0, 3)) {
    await S.until(`shot ${t.id}`, () => cut().shot === t.id && !cut().waiting && cut().view.fade < 0.05, 60, { wallMs: 120000 });
    if (t.lines.length > 0) await S.until(`a line in ${t.id}`, () => sub() !== null || cut().shot !== t.id, 10);
    await S.waitSim(Math.min(1.4, Math.max(0.3, (t.end - t.start) * 0.3)));
    const c = cut();
    const info = D.region('cameraInfo');
    const rec = c.shots[c.shots.length - 1];
    note(`${t.id}: fallback ${rec.fallback}, clear ${info.clear}, bars ${c.view.bars}, line "${(sub() || '').slice(0, 40)}"`);
    if (c.view.bars < 0.99) return fail(`${t.id}: no letterbox`);
    if (t.lines.length > 0 && sub() === null) return fail(`${t.id}: no subtitle`);
    if (!info.clear || rec.fallback !== 'none') return fail(`${t.id}: camera clear ${info.clear}, fallback ${rec.fallback}`);
    await S.shot(`mission_intro_phone_${t.id.replace('M02_intro_', '')}`);
  }
  // The touch skip: a finger held on the button over the cutscene's prompt.
  const btn = document.querySelector('.touch-skip');
  const r = btn ? btn.getBoundingClientRect() : null;
  note(`skip button ${r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : 'none'}`);
  if (!r || r.width < 30 || r.height < 30) return fail('no touch skip button over the cutscene');
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  await window.__realInput('touchStart', 1, x, y);
  const t0 = performance.now();
  try {
    await S.until('the touch skip', () => !cut().playing, 6, { paused: true, wallMs: 8000 });
  } finally {
    await window.__realInput('touchEnd', 1);
  }
  const held = performance.now() - t0;
  await S.until('M02 after the skip', () => ms().status === 'running' && ms().id === 'M02' && !ui().loading.visible && !cut().playing, 40, { paused: true, wallMs: 60000 });
  const ends = endsSince(w0).filter((e) => e.id === 'M02_intro');
  note(`held ${Math.round(held)} ms; ends ${JSON.stringify(ends)}; saved ${JSON.stringify((D.mission('save').eventsSeen || []).filter((k) => k.startsWith('intro_')))}`);
  if (held < 900) return fail(`skipped after ${Math.round(held)} ms`);
  if (ends.length !== 1 || !ends[0].skipped) return fail('the touch hold did not skip M02_intro');
  if (!(D.mission('save').eventsSeen || []).includes('intro_M02')) return fail('intro_M02 is not saved');
  await S.waitSim(1.0);
  await S.shot('mission_intro_phone_play');
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  await window.__realInput('touchEnd', 1).catch(() => {});
  return fail(String(e && e.message ? e.message : e));
}
