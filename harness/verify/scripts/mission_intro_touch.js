// P7-354: a mission intro on a phone (touch page, 844 x 390) with intros=1. M02 from the den hub (M01 done): its story start
// plays M02_intro, stills of s1 to s3 at phone size (mission_intro_phone_<s>: letterbox, subtitle, camera clear, the touch
// skip button laid over the cutscene's "Hold to skip" prompt), then a real finger held on that button skips it (cutscene:end
// skipped) and M02 has control; intro_M02 is saved seen. P7-359: the button sits 8 px or more below the top edge, 44 px or
// more each way, over its prompt (still mission_intro_phone_skip, the finger down).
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
  // P7-359: the page's first touch offers full screen (in play that touch is on the title). Tap once and answer Not now, as a
  // player would, so the card is not up over the skip prompt later.
  const tap = async (x, y) => {
    await window.__realInput('touchStart', 1, x, y);
    await new Promise((res) => setTimeout(res, 60));
    await window.__realInput('touchEnd', 1);
  };
  await tap(Math.round(innerWidth * 0.75), Math.round(innerHeight * 0.5));
  await new Promise((res) => setTimeout(res, 300));
  const no = document.querySelector('.fs-offer:not([hidden]) .fs-offer-no');
  if (no) {
    const b = no.getBoundingClientRect();
    await tap(b.left + b.width / 2, b.top + b.height / 2);
    await new Promise((res) => setTimeout(res, 200));
  }
  note(`full screen offer ${no ? 'answered Not now' : 'not shown'}, now ${document.querySelector('.fs-offer:not([hidden])') ? 'up' : 'gone'}`);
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
  // P7-359: the button keeps 8 px or more off the top edge (it sat at y -1), at least a 44 px target, and still covers the prompt.
  const pr = document.querySelector('.cut-skip')?.getBoundingClientRect();
  note(`skip prompt ${pr ? [pr.left, pr.top, pr.width, pr.height].map(Math.round).join(',') : 'none'}`);
  if (r.top < 8) return fail(`the skip button sits ${r.top.toFixed(1)} px from the top (wants 8 or more)`);
  if (r.height < 44 || r.width < 44) return fail(`the skip button is ${Math.round(r.width)} x ${Math.round(r.height)} px (wants 44 or more)`);
  if (pr && (pr.left < r.left || pr.right > r.right || pr.top < r.top || pr.bottom > r.bottom)) return fail('the skip button does not cover its prompt');
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  await window.__realInput('touchStart', 1, x, y);
  const t0 = performance.now();
  try {
    // The finger down: the button shows its pressed tint, the still shows where it sits.
    await new Promise((res) => setTimeout(res, 200));
    await S.shot('mission_intro_phone_skip');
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
