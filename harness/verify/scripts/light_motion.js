// P2B-026 living world: motivated flicker, the alley TV and passing light sweeps. Page-side script (the body of an async
// function), Medium. Parts by `?lmpart=` (default `den,alley,shotengai,kitchen,calm`):
//   den        the darkest candle phase at play framing (`lm_den_dark`), then a car's headlights through the grate crossing
//              the vault: two shots 0.4 s apart (`lm_den_sweep_a`, `_b`) whose frame difference in the patch's screen box
//              must be over 2 (mean of the RGB channels, 0..255), and the gem: the light at two stations is the same with
//              the no flashing look on and off at one held visual clock (the candles' drawn flutter never feeds it).
//   alley      (heavy rain, M05) the TV at its darkest scene at play framing (`lm_alley_dark`) and at the TV window camera
//              of back_alley_look (`lm_alley_tv_dark`; that corner reads about 0.066 at any phase), the window across a scene
//              cut: two shots 0.4 s apart (`lm_alley_tv_a`, `_b`, difference over 2 in the window's box, and over a control
//              pair inside one scene, `lm_alley_tv_still_a`, `_b`, where only the rain moves), the light at the TV station
//              unchanged by the no flashing look, and the headlights sweeping into the mouth (`lm_alley_mouth`).
//   shotengai  (night rain, west half) the failing vending display at its darkest dip (`lm_sg_vending_dark`), the izakaya neon
//              at a drop out (`lm_sg_neon_dark`), then the distant train: its light through the roof glass peaks within
//              0.5 s of the audio probe's train event (the `ambience:peak` log event of its rumble swell), shot at the
//              peak (`lm_sg_train`).
//   kitchen    the failing tube in its dip at play framing (`lm_kitchen_tube_dark`).
//   calm       the Accessibility "Lightning flashes" setting off: every flicker holds one value over 1 s, a headlight pass
//              only fades (its patch does not move) (`lm_den_calm`); on again: they move.
//   reduced    (a reduced motion page) the same calm look with the setting on.
const D = window.__nezumi.debug;
const S = window.__sim;
const params = new URLSearchParams(location.search);
const parts = (params.get('lmpart') || 'den,alley,shotengai,kitchen,calm').split(',');
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const grounded = () => D.state().player && D.state().player.grounded;
const r3 = (n) => Math.round(n * 1000) / 1000;
const P = Math.PI;
const LM = (a) => D.region('lightMotion', a || {});
const summary = { diffs: {}, train: null, gem: {}, calm: null };

async function load(region, variant) {
  await D.loadRegion(region, variant);
  await S.until(`${region} loaded`, () => D.state().region === region && grounded(), 20);
  D.region('visualClock', { at: null });
  // Play framed stills keep the HUD; detail stills of an effect (`detail`) hide it.
  D.hud(true);
}

// A detail still of an effect from a fixed camera (the HUD hidden; the rat stays where it is).
function detail(cam) {
  D.hud(false);
  D.setCamera(cam);
}

function place(feet, yaw, pitch = 0.2) {
  if (!D.region('cameraPlace', { feet, yaw, pitch })) throw new Error(`cameraPlace ${feet} failed`);
}

// The union of screen boxes (x0, y0, x1, y1), a little padded.
function union(boxes) {
  const b = boxes.filter(Boolean);
  if (!b.length) return null;
  const pad = 0.01;
  return [Math.max(0, Math.min(...b.map((x) => x[0])) - pad), Math.max(0, Math.min(...b.map((x) => x[1])) - pad), Math.min(1, Math.max(...b.map((x) => x[2])) + pad), Math.min(1, Math.max(...b.map((x) => x[3])) + pad)];
}

function meanDiff(a, b) {
  if (!a || !b || a.rgb.length !== b.rgb.length) return null;
  let s = 0;
  for (let i = 0; i < a.rgb.length; i++) s += Math.abs(a.rgb[i] - b.rgb[i]);
  return s / a.rgb.length;
}

// A pair of held frames `gap` s of sim apart from `t`: shots `a` and `b`, the frame difference in `rectOf()` (the boxes of
// both moments). Grabs the whole frame, crops after (the box is only known once both moments are seen).
async function pair(nameA, nameB, t, gap, rectOf) {
  await S.holdAt(t);
  await S.frames(2);
  const boxA = rectOf();
  const fa = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 320 });
  await S.shot(nameA);
  await S.holdAt(t + gap);
  await S.frames(2);
  const boxB = rectOf();
  const fb = await D.region('frameGrab', { rect: [0, 0, 1, 1], w: 320 });
  await S.shot(nameB);
  S.release();
  const box = union([boxA, boxB]);
  if (!box || !fa || !fb) throw new Error(`${nameA}: no screen box or frame (${JSON.stringify(boxA)} ${JSON.stringify(boxB)})`);
  const crop = (f) => {
    const x0 = Math.floor(box[0] * f.w);
    const x1 = Math.max(x0 + 1, Math.ceil(box[2] * f.w));
    const y0 = Math.floor(box[1] * f.h);
    const y1 = Math.max(y0 + 1, Math.ceil(box[3] * f.h));
    const rgb = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) rgb.push(f.rgb[(y * f.w + x) * 3 + c]);
    return { rgb };
  };
  const ca = crop(fa);
  const cb = crop(fb);
  const inBox = meanDiff(ca, cb);
  const whole = meanDiff(fa, fb);
  // The change of the box's mean colour (rain streaks that only move average out; a light that changes does not).
  const means = (c) => [0, 1, 2].map((k) => c.rgb.filter((_, i) => i % 3 === k).reduce((x, y) => x + y, 0) / (c.rgb.length / 3));
  const ma = means(ca);
  const mb = means(cb);
  const meanShift = (Math.abs(ma[0] - mb[0]) + Math.abs(ma[1] - mb[1]) + Math.abs(ma[2] - mb[2])) / 3;
  note(`${nameA}/${nameB}: box ${box.map(r3)} diff ${r3(inBox)} mean shift ${r3(meanShift)} (whole frame ${r3(whole)})`);
  return { box: box.map(r3), diff: r3(inBox), meanShift: r3(meanShift), whole: r3(whole) };
}

// A play framed still at the region's darkest flicker phase (the visual clock held there; the sim runs a few frames so
// the region update draws it), then the clock is given back.
async function darkShot(name, id, span = 30) {
  const t0 = S.clock().t;
  const d = LM({ darkest: { from: t0, to: t0 + span, ...(id ? { id } : {}) } }).darkest;
  D.region('visualClock', { at: d.t });
  await S.frames(3);
  const pr = LM();
  note(`${name}: darkest phase t ${d.t} mean level ${d.level} (${d.each.map((e) => `${e.id} ${e.level}`).join(', ')}); drawn ${pr.flickers.map((f) => `${f.id} ${f.level}`).join(', ')}`);
  await S.shot(name);
  D.region('visualClock', { at: null });
  await S.frames(2);
  return d;
}

// The light at `stations` with the no flashing look forced on and off at one held visual clock: must be identical.
async function gemSame(label, stations) {
  const t = S.clock().t + 0.37;
  D.region('visualClock', { at: t });
  LM({ calm: false });
  await S.frames(3);
  const off = stations.map((p) => D.region('lightAt', { pos: p }));
  const drawnOff = LM().flickers.map((f) => f.level);
  LM({ calm: true });
  await S.frames(3);
  const on = stations.map((p) => D.region('lightAt', { pos: p }));
  const drawnOn = LM().flickers.map((f) => f.level);
  LM({ calm: null });
  D.region('visualClock', { at: null });
  summary.gem[label] = { off, on, drawnOff, drawnOn };
  note(`gem ${label}: flicker drawn ${JSON.stringify(drawnOff)} vs calm ${JSON.stringify(drawnOn)}; light ${JSON.stringify(off)} vs ${JSON.stringify(on)}`);
  for (let i = 0; i < stations.length; i++) if (off[i] !== on[i]) throw new Error(`${label}: the light at ${stations[i]} changed with the drawn flicker (${off[i]} vs ${on[i]})`);
}

try {

  if (parts.includes('den')) {
    await load('den', { time: 'night', weather: 'clear' });
    // Play framing in the east room by Tetsu's mat, looking west over the candles.
    place([3.0, 0, 0.9], -P / 2, 0.25);
    await S.waitSim(0.6);
    await darkShot('lm_den_dark');
    await gemSame('den', [[-0.48, 0, -1.17], [-1.25, 0, 1.3], [3.0, 0, 0.9]]);
    const p0 = LM();
    note(`den probe: ${p0.flickers.length} flickers (${p0.flickers.map((f) => f.kind).join(', ')}), sweeps ${p0.sweeps.map((s) => `${s.id} next ${s.next}`).join(', ')}`);
    if (p0.flickers.filter((f) => f.kind === 'candle').length < 3) return fail('the den lists no candle flickers');
    const sw = p0.sweeps.find((s) => s.id === 'den_vault_headlights');
    if (!sw) return fail('no den_vault_headlights sweep');
    if (!(sw.next >= 0)) return fail(`the den sweep has no next pass (${sw.next})`);
    // The vault over the mat from below (the rat stays in its place); a pass starts now.
    detail({ pos: [3.3, 0.35, 1.3], target: [3.3, 2.0, -1.8] });
    await S.frames(2);
    const tStart = S.clock().t + 0.2;
    LM({ trigger: 'den_vault_headlights', at: tStart });
    const sweepBox = () => LM().sweeps.find((s) => s.id === 'den_vault_headlights').screen;
    const d = await pair('lm_den_sweep_a', 'lm_den_sweep_b', tStart + 0.38 * 3.2, 0.4, sweepBox);
    summary.diffs.den_sweep = d;
    if (!(d.diff > 2)) return fail(`den ceiling sweep: frame difference ${d.diff} in its box (needs over 2)`);
    await S.waitSim(3.2);
    if (LM().sweeps[0].visible) return fail('the den sweep card still drawn after its pass');
  }

  if (parts.includes('alley')) {
    await load('back_alley', { time: 'night', weather: 'heavy_rain' });
    // Play framing down the alley toward the stairs (the TV's spill reaches the floor there) at the TV's darkest scene.
    place([9.0, 0, -0.3], P / 2, 0.05);
    await S.waitSim(0.6);
    await darkShot('lm_alley_dark', 'alley_tv', 40);
    await gemSame('alley', [[17.0, 0, 0.9], [18.6, 0, 0.3]]);
    // The TV window over the stairs from below (the alley's darkest corner by design, STYLE_BIBLE about 0.065: back_alley_look's
    // ba_look_tv reads 0.066; this view keeps the window and its spill larger in the frame, about 0.067 at the darkest scene).
    place([18.4, 0, 0.1], -P / 2, 0.2);
    await S.waitSim(0.5);
    detail({ pos: [19.0, 0.3, -1.2], target: [16.0, 3.2, 1.5] });
    await S.frames(2);
    await darkShot('lm_alley_tv_dark', 'alley_tv', 40);
    const tv = () => LM().flickers.find((f) => f.id === 'alley_tv');
    let cut = tv().nextChange;
    if (cut - S.clock().t < 1.2) {
      await S.waitSim(cut - S.clock().t + 0.3);
      cut = tv().nextChange;
    }
    note(`alley tv: level ${tv().level} colour ${tv().color} next cut ${r3(cut)} at sim ${r3(S.clock().t)}`);
    // A control pair inside one scene (the rain alone moves the box), then the pair across the cut.
    const c = await pair('lm_alley_tv_still_a', 'lm_alley_tv_still_b', cut - 0.85, 0.4, () => tv().screen);
    const d = await pair('lm_alley_tv_a', 'lm_alley_tv_b', cut - 0.2, 0.4, () => tv().screen);
    summary.diffs.alley_tv = d;
    summary.diffs.alley_tv_still = c;
    if (!(d.diff > 2)) return fail(`alley TV window: frame difference ${d.diff} across a cut (needs over 2)`);
    if (!(d.meanShift > 2 && d.meanShift > c.meanShift + 2)) return fail(`alley TV window: the cut shifts the window's mean colour by ${d.meanShift} (needs over 2, and 2 more than inside one scene with the rain: ${c.meanShift})`);
    // The headlights sweep into the alley mouth.
    detail({ pos: [19.6, 0.3, 0.1], target: [26, 0.9, 0.3] });
    const tm = S.clock().t + 0.2;
    LM({ trigger: 'alley_mouth_headlights', at: tm });
    await S.holdAt(tm + 0.3 * 3.6);
    await S.frames(2);
    const ms = LM().sweeps.find((s) => s.id === 'alley_mouth_headlights');
    note(`alley mouth sweep: level ${ms.level} u ${ms.u} box ${ms.screen}`);
    if (!ms.visible) return fail('the alley mouth sweep is not drawn mid pass');
    await S.shot('lm_alley_mouth');
    S.release();
  }

  if (parts.includes('shotengai')) {
    await load('shotengai', { time: 'night', weather: 'rain' });
    const p0 = LM();
    note(`shotengai probe: ${p0.flickers.map((f) => `${f.id} (${f.kind})`).join(', ')}; sweeps ${p0.sweeps.map((s) => s.id).join(', ')}`);
    for (const id of ['neon_izakaya_neon', 'neon_pachinko_neon', 'vending_failing']) if (!p0.flickers.some((f) => f.id === id)) return fail(`shotengai lists no ${id}`);
    // The vending row at play framing, its failing display at its darkest dip.
    place([6.5, 0, 1.4], 0, 0.15);
    await S.waitSim(0.6);
    await darkShot('lm_sg_vending_dark', 'vending_failing', 30);
    // The izakaya neon from across the lane at a drop out.
    place([17.6, 0, 0.6], P, 0.05);
    await S.waitSim(0.4);
    detail({ pos: [17.6, 0.3, 1.2], target: [18, 2.6, -3.9] });
    await darkShot('lm_sg_neon_dark', 'neon_izakaya_neon', 30);
    // The train: the roof glass and the upper walls from rat height, looking up the arcade.
    place([6.0, 0, 0.4], P / 2, 0.15);
    await S.waitSim(0.3);
    detail({ pos: [5.6, 0.3, 0.2], target: [14, 6.2, 0.6] });
    D.audio('log');
    const events = [];
    const t0 = S.clock().t;
    let swell = null;
    // Faster until the train's one-shot starts its swell (its peak is 3.2 to 5.6 s later), then real time.
    D.timeScale(3);
    try {
      while (S.clock().t - t0 < 75) {
        const sw = (D.audio('state').ambience.swells || []).find((s) => s.env === 'train');
        if (sw) {
          swell = sw;
          break;
        }
        await S.frames(1);
      }
    } finally {
      D.timeScale(1);
    }
    if (!swell) return fail('no train in 75 s of sim in the arcade');
    note(`train swell: start ${swell.start} length ${swell.sec} peak ${swell.peak}`);
    await S.holdAt(swell.peak);
    await S.frames(2);
    const atPeak = LM().sweeps.find((s) => s.id === 'train_roof');
    note(`train light at the swell peak: level ${atPeak.level} u ${atPeak.u}`);
    await S.shot('lm_sg_train');
    S.release();
    await S.waitSim(3.5);
    for (const e of D.audio('log').events) events.push(e);
    const play = events.find((e) => e.type === 'sfx:play' && e.id === 'sfx_amb_train_distant');
    const peakEv = events.find((e) => e.type === 'ambience:peak' && e.env === 'train');
    const light = LM().sweeps.find((s) => s.id === 'train_roof').lastPeak;
    if (!peakEv || !light) return fail(`train: audio peak event ${JSON.stringify(peakEv)} light peak ${JSON.stringify(light)}`);
    const dt = Math.abs(light.t - peakEv.t);
    summary.train = { play: play ? r3(play.t) : null, audioPeak: peakEv.t, audioPeakExact: peakEv.peak, lightPeak: light.t, lightLevel: light.level, dt: r3(dt) };
    note(`train: one-shot played at ${play ? r3(play.t) : '?'}, audio peak event at ${r3(peakEv.t)} (exact ${peakEv.peak}), light peak at ${light.t} (level ${light.level}): ${r3(dt)} s apart`);
    if (!(dt <= 0.5)) return fail(`the train light peaked ${r3(dt)} s from the audio train event (cap 0.5)`);
    if (!(light.level > 0.95)) return fail(`the train light pass never reached full (${light.level})`);
  }

  if (parts.includes('kitchen')) {
    await load('ramen_kitchen', { time: 'night', weather: 'rain' });
    // Play framing across the room under both tubes.
    place([1.2, 0, 0.3], -P / 2, 0.2);
    await S.waitSim(0.6);
    const d = await darkShot('lm_kitchen_tube_dark', 'kitchen_tube', 7);
    if (!(d.level < 0.35)) return fail(`the kitchen tube's darkest phase is ${d.level} (its dip is 0.28)`);
  }

  if (parts.includes('calm') || parts.includes('reduced')) {
    const reduced = parts.includes('reduced');
    await load('den', { time: 'night', weather: 'clear' });
    place([3.0, 0, 0.9], -P / 2, 0.25);
    await S.waitSim(0.4);
    if (!reduced) D.ui('setting', { path: 'access.lightning', value: false });
    await S.frames(3);
    const levels = [];
    for (let i = 0; i < 20; i++) {
      await S.waitSim(0.05);
      levels.push(LM().flickers.map((f) => f.level).join(','));
    }
    const calm = LM().calm;
    detail({ pos: [3.3, 0.35, 1.3], target: [3.3, 2.0, -1.8] });
    const tc = S.clock().t + 0.1;
    LM({ trigger: 'den_vault_headlights', at: tc });
    const foci = new Set();
    const lv = [];
    let shot = false;
    while (S.clock().t < tc + 3.3) {
      await S.frames(1);
      const s = LM().sweeps[0];
      if (s.level > 0) {
        foci.add(s.focus.join(','));
        lv.push(s.level);
      }
      if (!shot && s.level > 0.9) {
        await S.shot(reduced ? 'lm_den_reduced' : 'lm_den_calm');
        shot = true;
      }
    }
    if (!reduced) D.ui('setting', { path: 'access.lightning', value: true });
    await S.frames(3);
    const moving = [];
    for (let i = 0; i < 20; i++) {
      await S.waitSim(0.05);
      moving.push(LM().flickers.map((f) => f.level).join(','));
    }
    summary.calm = { calm, steadyValues: new Set(levels).size, sweepFoci: foci.size, sweepPeak: r3(Math.max(0, ...lv)), afterValues: new Set(moving).size, calmAfter: LM().calm };
    note(`${reduced ? 'reduced motion' : 'no flashing setting'}: calm ${calm}, flicker values over 1 s ${new Set(levels).size}, sweep patch places ${foci.size} (peak ${summary.calm.sweepPeak}); ${reduced ? '' : `setting on again: calm ${LM().calm}, ${new Set(moving).size} values`}`);
    if (!calm) return fail('the calm look is not on');
    if (new Set(levels).size !== 1) return fail(`flickers moved while calm (${new Set(levels).size} values)`);
    if (foci.size !== 1) return fail(`the sweep's patch moved while calm (${foci.size} places)`);
    if (!(summary.calm.sweepPeak > 0.9)) return fail('the calm sweep did not fade up');
    if (!reduced && (LM().calm || new Set(moving).size < 5)) return fail('the flicker did not come back with the setting on');
  }
  return { ok: true, log, summary };
} catch (e) {
  try {
    LM({ calm: null });
    D.region('visualClock', { at: null });
    D.ui('setting', { path: 'access.lightning', value: true });
  } catch {
    /* page gone */
  }
  return fail(String(e && e.message ? e.message : e));
}
