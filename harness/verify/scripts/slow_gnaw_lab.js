// Slow gnaw lab (P4-004, GAME.md "Chapter 3 systems": Slow gnaw). Page-side: the body of an async function. Rules
// (VERIFY.md autopilot): the rat is driven ONLY through input: window.__nezumi.debug.input (keyboard part) and a fake Xbox pad
// (a getGamepads stub, so the real GamepadDevice -> bindings -> action path runs); the script reads state, events, the HUD
// state (ui('state')) and region('courseInfo').pages. Staging only: respawn at the gnaw plank's anchors.
// Region move_course: the gnaw plank, two delicate old pages (page_a at s_gnaw, page_b at s_gnaw_b).
//   A  the Gnaw prompt over page_a with the keyboard's F and the two bar meter; tapping the one gnaw button (0.3 s on, 0.4 s
//      off) finishes it whole: gnaw:done torn false, never gnaw:torn, the tear meter never near full; page_a lies free.
//   B  with the pad the prompt shows Y; holding Y tears page_b about 2 s in: gnaw:torn, then gnaw:done torn true on the same
//      step (it still completes); page_b lies torn.
//   Stills (the follow camera, HUD on): slow_gnaw_meter_tap (mid tap), slow_gnaw_meter_hot (the tear meter near full),
//   slow_gnaw_meter_pad (the Y prompt), slow_gnaw_whole, slow_gnaw_torn.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const hud = () => D.ui('state').hud || {};
const pages = () => (D.region('courseInfo') || {}).pages || {};
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type)).map((e) => ({ t: e.t, type: e.type, ...(e.data || {}) }));
const mark = () => D.events().at(-1)?.t ?? 0;
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `meter ${JSON.stringify(hud().gnawMeter)} mode ${player().mode} hud ${JSON.stringify({ prompt: hud().prompt, gnawMeter: hud().gnawMeter })}` });
const summary = {};
const shots = [];
const shot = async (name) => {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.frames(2);
  await S.shot(name);
  shots.push(name);
};
const pad = { connected: true, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
const realPads = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : null;
const padButton = (b, on) => {
  pad.buttons[b] = { pressed: on, value: on ? 1 : 0 };
};

try {
  if (D.state().region !== 'move_course') return fail(`region is ${D.state().region}`);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  D.region('aiCones', { on: false });

  // ---- A. Keyboard: taps.
  D.respawn('s_gnaw');
  await until('the Gnaw prompt over page_a', () => hud().prompt && /Ease the page out/.test(hud().prompt) && player().focus === 'gnaw:page_a', 5);
  const glyphA = hud().promptGlyph;
  const meter0 = hud().gnawMeter;
  note(`prompt ${hud().prompt} glyph ${JSON.stringify(glyphA)} meter ${JSON.stringify(meter0)}`);
  const tA = mark();
  let maxTear = 0;
  let taps = 0;
  let midShot = false;
  for (let k = 0; k < 60 && since(tA, 'gnaw:done').length === 0; k++) {
    D.input('gnaw', true);
    taps++;
    for (let i = 0; i < 18; i++) {
      await S.frames(1);
      const m = hud().gnawMeter;
      if (m) maxTear = Math.max(maxTear, m.tear);
      if (!midShot && m && m.progress >= 0.45) {
        midShot = true;
        summary.tapMeterAtShot = hud().gnawMeter;
        await shot('slow_gnaw_meter_tap');
      }
    }
    D.input('gnaw', false);
    for (let i = 0; i < 24; i++) await S.frames(1);
  }
  const doneA = since(tA, 'gnaw:done');
  const tornA = since(tA, 'gnaw:torn');
  const progA = since(tA, 'gnaw:progress');
  summary.tap = { taps, maxTear: r3(maxTear), done: doneA.map((e) => ({ t: r3(e.t - tA), id: e.id, torn: e.torn })), torn: tornA.length, progressEvents: progA.length, lastProgress: progA.length ? progA[progA.length - 1].progress : null, page: pages().page_a, glyph: glyphA, meter0 };
  note(`tap: ${JSON.stringify(summary.tap)}`);
  await S.frames(20);
  await shot('slow_gnaw_whole');

  // ---- B. The pad: hold Y.
  navigator.getGamepads = () => [pad];
  try {
    D.respawn('s_gnaw_b');
    // A pad press makes it the prompt device: tap the left stick a hair (no move), then wait for the Y prompt.
    pad.axes[0] = 0.0;
    padButton(3, false);
    await S.frames(2);
    padButton(12, true);
    await S.frames(2);
    padButton(12, false);
    await until('the Gnaw prompt with the pad glyph over page_b', () => player().focus === 'gnaw:page_b' && hud().promptGlyph && hud().promptGlyph.device !== 'keyboard', 5);
    const glyphB = hud().promptGlyph;
    await shot('slow_gnaw_meter_pad');
    const tB = mark();
    padButton(3, true);
    let hotShot = false;
    await until('page_b done', () => {
      const m = hud().gnawMeter;
      if (!hotShot && m && m.tear >= 0.75) {
        hotShot = true;
        summary.hotMeterAtShot = hud().gnawMeter;
      }
      return since(tB, 'gnaw:done').length > 0 || (hotShot && !summary.hotShotTaken);
    }, 6);
    if (hotShot && !summary.hotShotTaken) {
      summary.hotShotTaken = true;
      await shot('slow_gnaw_meter_hot');
      await until('page_b done', () => since(tB, 'gnaw:done').length > 0, 6);
    }
    padButton(3, false);
    const doneB = since(tB, 'gnaw:done');
    const tornB = since(tB, 'gnaw:torn');
    const firstProg = since(tB, 'gnaw:progress')[0];
    summary.hold = { glyph: glyphB, done: doneB.map((e) => ({ t: r3(e.t - tB), id: e.id, torn: e.torn })), torn: tornB.map((e) => ({ t: r3(e.t - tB), id: e.id, progress: e.progress })), firstProgress: firstProg ? r3(firstProg.t - tB) : null, page: pages().page_b };
    note(`hold: ${JSON.stringify(summary.hold)}`);
  } finally {
    padButton(3, false);
    if (realPads) navigator.getGamepads = realPads;
  }
  await S.frames(20);
  await shot('slow_gnaw_torn');
  D.region('aiCones', { on: true });

  const problems = [];
  if (!glyphA || glyphA.device !== 'keyboard' || glyphA.label !== 'F') problems.push(`keyboard prompt glyph ${JSON.stringify(glyphA)}`);
  if (!meter0 || meter0.progress !== 0 || meter0.tear !== 0) problems.push(`no empty two bar meter at the prompt: ${JSON.stringify(meter0)}`);
  if (!summary.tapMeterAtShot) problems.push('the meter was not on the HUD mid tap');
  const dA = summary.tap.done;
  if (dA.length !== 1 || dA[0].id !== 'page_a' || dA[0].torn !== false) problems.push(`taps: gnaw:done ${JSON.stringify(dA)}`);
  if (summary.tap.torn !== 0) problems.push('taps tore the page');
  if (summary.tap.maxTear >= 0.5) problems.push(`taps took the tear meter to ${summary.tap.maxTear}`);
  if (summary.tap.page !== 'free') problems.push(`page_a is ${summary.tap.page}, not free`);
  const h = summary.hold || {};
  if (!h.glyph || h.glyph.device === 'keyboard' || h.glyph.label !== 'Y') problems.push(`pad prompt glyph ${JSON.stringify(h.glyph)}`);
  if (!h.torn || h.torn.length !== 1 || h.torn[0].id !== 'page_b') problems.push(`hold: gnaw:torn ${JSON.stringify(h.torn)}`);
  if (!h.done || h.done.length !== 1 || h.done[0].torn !== true) problems.push(`hold: gnaw:done ${JSON.stringify(h.done)}`);
  if (h.torn && h.done && h.torn[0] && h.done[0] && Math.abs(h.torn[0].t - h.done[0].t) > 1e-6) problems.push('the torn page did not complete on the same step');
  if (h.torn && h.torn[0] && (h.torn[0].t < 1.8 || h.torn[0].t > 2.3)) problems.push(`the hold tore it at ${h.torn[0].t} s, not about 2 s`);
  if (h.page !== 'torn') problems.push(`page_b is ${h.page}, not torn`);
  if (!summary.hotShotTaken) problems.push('no shot of the hot tear meter');
  if (problems.length > 0) return fail(problems.join('; '), { summary, shots });
  return { ok: true, log, summary, shots };
} catch (e) {
  if (realPads) navigator.getGamepads = realPads;
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e), { summary });
}
