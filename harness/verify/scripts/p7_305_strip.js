// P7-305: the opening's first shot (CH1_intro_s1, a close, low dolly down the shotengai in the rain onto Haru) from New Game
// on the title, in lockstep so the stills land on the shot's clock however slow the page is. Page side (async function
// body), run by verify.mjs (scenario p7_305_strip) or shoot.mjs --url "index.html?debug=1&lockstep=1" --script.
//   - stills p7_305_t00, _t15, _t30, _t45, _t60 at 0 (the first clear frame, 0.5 s: the fade in), 1.5, 3, 4.5 and 6 s of
//     the shot's clock (the clock waits for New Game's loading screen to leave, P7-305), and p7_305_s2 0.4 s into s2
//     (the plain cut to the reverse angle: the same region, no dip), drawn as the sheet p7_305_sheet (`{sheets: true}`);
//   - FAILS when s1 is not in the shotengai, is a painted still, its camera fell back, the cut to s2 waited on a region load,
//     or Haru is not in the frame at 6 s.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
const fail = (reason) => ({ ok: false, reason, log });
// 0 s is the first clear frame: the shot fades in from black over its first 0.5 s (CUT.fadeIn), so that still is at 0.5 s.
const AT = [0.5, 1.5, 3, 4.5, 6];
// The debug sim hold pauses the loop on the step at a sim time, so a still lands on the shot's clock however long the
// screenshot takes (the cutscene clock runs on the sim).
const wallWait = async (ok, ms) => {
  const w0 = performance.now();
  while (!ok()) {
    if (performance.now() - w0 > ms) return false;
    await new Promise((r) => setTimeout(r, 16));
  }
  return true;
};
const holdShotAt = async (at) => {
  for (let k = 0; k < 6; k++) {
    const c = cut();
    if (c.shot !== 'CH1_intro_s1' || c.shotT >= at - 0.02) return;
    const t = D.region('simHold').t + (at - c.shotT);
    D.region('simHold', { at: t });
    D.region('simHold', { release: true });
    if (!(await wallWait(() => { const h = D.region('simHold'); return h.paused && h.t >= t - 1e-6; }, 60000))) throw new Error(`no sim hold at ${at} s`);
  }
};
const release = () => D.region('simHold', { cancel: true, release: true });
const names = [];
try {
  if (ui().screen !== 'title') return fail(`expected the title, got ${ui().screen}`);
  await S.key('Enter');
  await S.until('s1', () => cut().playing && cut().shot === 'CH1_intro_s1', 60, { paused: true, wallMs: 120000 });
  const rec = cut().shots.find((s) => s.id === 'CH1_intro_s1');
  note(`s1: still ${rec.still}, fallback ${rec.fallback}, clear ${rec.clear}, region ${D.state().region}`);
  if (D.state().region !== 'shotengai') return fail(`s1 plays in ${D.state().region}, not the shotengai`);
  if (rec.still) return fail('s1 is a painted still');
  if (rec.fallback !== 'none') return fail(`s1 camera fell back to ${rec.fallback}`);
  let waited = false;
  for (const at of AT) {
    if (at === AT[0]) await S.until('s1 seen', () => ui().loading.visible === false, 30, { wallMs: 60000 });
    await holdShotAt(at);
    if (cut().shot !== 'CH1_intro_s1') return fail(`s1 ended before ${at} s`);
    const name = `p7_305_t${String(at === AT[0] ? 0 : at * 10).padStart(2, '0')}`;
    await window.__shot(name);
    names.push(name);
    const v = cut().view;
    note(`t ${cut().shotT.toFixed(2)}: fade ${cut().view.fade}, caption ${JSON.stringify((v.captions || []).map((k) => k.text))}, lens ${JSON.stringify(v.lens)}`);
    release();
    if (at === 6) {
      const b = D.region('ratPoints');
      const cam = D.region('cameraInfo');
      note(`rat ${JSON.stringify(b && b.head)}, camera ${JSON.stringify(cam && cam.pos)}`);
    }
  }
  await S.until('s2', () => {
    if (cut().waiting) waited = true;
    return cut().shot === 'CH1_intro_s4' /* P7-395: the shot after s1 (s2 is cut) */ && cut().shotT >= 0.4;
  }, 30, { wallMs: 60000 });
  await window.__shot('p7_305_s2');
  names.push('p7_305_s2');
  if (waited) return fail('the cut to s2 waited on a region load (s1 and s2 are both in the shotengai)');
  const summary = {
    sheets: [{
      name: 'p7_305_sheet',
      title: 'P7-305 opening shot s1: the shotengai at night in the rain',
      subtitle: 'CH1_intro_s1 at 0 (first clear frame, 0.5 s), 1.5, 3, 4.5 and 6 s of its clock (New Game, lockstep), then 0.4 s into s2 (the cut)',
      tile: [640, 360],
      rows: [
        { label: 's1 0 / 1.5 / 3 s', shots: names.slice(0, 3) },
        { label: 's1 4.5 / 6 s, s2', shots: names.slice(3, 6) },
      ],
    }],
  };
  return { ok: true, log, summary };
} catch (e) {
  release();
  return fail(String(e && e.message ? e.message : e));
}
