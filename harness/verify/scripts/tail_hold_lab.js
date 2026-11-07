// P6-030 the tail hold on the Kurosawa roof (GAME.md "Chapter 5 systems", Boss: Shiro, phase 3). Page side, lockstep, night storm. Debug staging starts it (no brain here):
// D.input drives the buttons and sticks, a fake pad and plain key and mouse events go through the real devices. window.__tailLab.case:
//   lab     the letter falls and sends him over (the real hazard), the window, a press; a held band run on the bot's stick: every sample has the taut line from Haru's paws to the
//           tail tip and over the lip, the card off the rat and Shiro; Tetsu at 8 s, the band at 50, shiro_pulled_up at 12 s (events quoted). Then a run that leaves the band: stamina
//           runs out, let_go, toast Let go, Shiro lands on the frame, restart, a new window that still works. Then three missed windows and one that waits; a press 6 s on fires.
//   phone   a whole hold at the viewport the scenario set: the card never on Haru, on Shiro or on Tetsu; both on screen.
//   device  the glyphs per device: keys, a rebound key (a real key event fires and holds), a mouse button and the mouse's steer, an Xbox pad, a DualSense pad, the pad's stick.
//   toggle  the accessibility toggle: a press grips, no button down for 12 s, a press eases off.
// `window.__tailLab.dead` (device, the negative control): the pad's sticks read 0. It must fail on "the left stick did not steer".
// FAILS with a console error (verify), a wrong number, a glyph that is not the binding's, the line under the lip or away from the tail, or the card on a subject.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__tailLab || { case: 'lab' };
const log = [];
const note = (s) => log.push(s);
const T = (a) => D.region('tailHold', a);
const G = (a) => D.region('shiroBoss', a);
const H = (a) => D.region('kurosawa', a);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, tail: T({}), ...extra });
const now = () => S.clock().t;
const evsSince = (t) => D.events().filter((e) => e.t > t && e.type === 'tail_hold:event').map((e) => ({ t: +e.t.toFixed(2), type: e.data.type, held: e.data.held, stamina: e.data.stamina, misses: e.data.misses }));
const hud = () => D.ui('state').hud;
const card = () => hud().tailHold;
const SPOT = { edge: [20, 0, 1.65], shiro: [18.9, 0, 1.65], lip: 0.015, frameY: -1.3 };
const WEST = -Math.PI / 2;

D.input('move', [0, 0]);
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('aiCones', { on: false });
D.region('gusts', { debris: false });
G({ op: 'spawn', at: SPOT.shiro, yaw: WEST, fight: true });
D.region('cameraPlace', { feet: [17.0, 0, 2.15], yaw: Math.PI / 2, pitch: 0.3 });
await S.waitSim(0.25);
D.region('cameraPlace', {});
D.hud(true);

const wait = (what, fn, sec) => S.until(what, fn, sec);
const fresh = async () => {
  D.input('gadget', false);
  await S.waitSim(0.1);
};
/** A press of `gadget` through the debug input, left down. */
const pressGrip = async () => {
  D.input('gadget', true);
  await wait('the line caught', () => T({}).phase === 'hold', 2);
};
/**
 * P6-059: the wind off for a steer check: the clock at 0, 6.8 s from the first gust's warning. The steps before a script run on the wall clock, so the clock here starts at 1.3 to 1.57 s
 * under load, and the gust at 8 s landed in the pad's 0.3 s steer (0.5255 to 0.4701 with the stick read at -1 on every step): at 0.3 s a full stick only just beats a full gust.
 */
const calm = () => D.region('gusts', { clock: 0 });
/** Runs `on` for `sec` of sim, then `off`. Returns the stick the run read on each frame: a lost input shows here, whatever the wind does to the needle. */
const steerFor = async (sec, on, off) => {
  on();
  const read = [];
  const end = now() + sec - 1e-9;
  while (now() < end) {
    await S.frames(1);
    read.push(T({}).steer);
  }
  off();
  return read;
};
/** One slice of the bot's stick: back to the middle, a dead zone, full over 0.1. */
const steerBack = (dead = 0.04) => {
  const off = T({}).needle - 0.5;
  const v = Math.abs(off) < dead ? 0 : Math.max(-1, Math.min(1, -off * 14));
  D.input('move', [v, 0]);
};

/** The checks of one frame of the hang. */
function frameCheck(where) {
  const t = T({});
  const l = t.line;
  if (!l) return `${where}: no line`;
  const pts = [l.from, ...l.via, l.to];
  const tip = G({ op: 'probe' }).tail;
  const off = Math.hypot(l.to[0] - tip[0], l.to[1] - tip[1], l.to[2] - tip[2]);
  if (off > 0.02) return `${where}: the line ends ${off.toFixed(3)} m off the tail tip`;
  const f = D.state().player.pos;
  const reach = Math.hypot(l.from[0] - f[0], l.from[2] - f[2]);
  if (reach > 0.16) return `${where}: the line starts ${reach.toFixed(3)} m from Haru`;
  // The line's height over the lip's whole depth, from the path itself.
  for (let x = 19.8; x <= 20.0001; x += 0.02) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (x < a[0] - 1e-6 || x > b[0] + 1e-6) continue;
      const y = a[1] + ((b[1] - a[1]) * (x - a[0])) / Math.max(1e-6, b[0] - a[0]);
      if (y < SPOT.lip) return `${where}: the line is ${(SPOT.lip - y).toFixed(4)} m under the lip at x ${x.toFixed(2)}`;
    }
  }
  const c = card();
  if (!c) return `${where}: no card`;
  const b = c.box;
  const rat = hud().ratBox ?? null;
  for (const r of [...c.keepOff, ...(rat ? [rat] : [])]) if (b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]) return `${where}: the card ${b} is on ${r}`;
  const W = window.innerWidth;
  const Hh = window.innerHeight;
  if (b[0] < 0 || b[2] > W || b[1] < 0 || b[3] > Hh) return `${where}: the card ${b} leaves the ${W}x${Hh} screen`;
  return null;
}

/** The subjects' screen boxes now, from the world: Haru's paws and feet, Shiro's bones through his probe. */
function subjects() {
  const t = T({});
  const p = D.state().player;
  const feet = p.pos;
  const prob = G({ op: 'probe' });
  const pts = [feet, t.line?.from ?? feet, prob.head, prob.tail, ...Object.values(prob.toes)];
  return D.region('screenOf', { points: pts }).pts;
}

/** A hold run to its end: `bot` each 1/30 s, `each` on every sample. Returns the first problem or null. */
async function holdRun(bot, each, cap = 14) {
  const t0 = now();
  while (now() - t0 < cap) {
    bot();
    await S.waitSim(1 / 30);
    const ph = T({}).phase;
    if (ph !== 'hold') return null;
    const bad = each ? await each() : null;
    if (bad) return bad;
  }
  return 'the run never ended';
}

if (C.case === 'lab') {
  // The real way in: the letter lands, the roof shakes, he goes over.
  const t00 = now();
  H({ op: 'fall' });
  await wait('the slide', () => G({}).act === 'slip', 6);
  T({ op: 'start' });
  await wait('the window', () => T({}).phase === 'window', 3);
  const w0 = evsSince(t00);
  note(`in: ${JSON.stringify(w0)}, the edge ${JSON.stringify(G({}).pos)}`);
  const ui0 = card();
  note(`window card: ${JSON.stringify({ keys: ui0.keys, glyphs: ui0.glyphs, chip: hud().gadgetChip })}`);
  if (ui0.glyphs.gadget !== 'G') return fail(`the window's glyph is ${ui0.glyphs.gadget}`);
  if (hud().gadgetChip?.id !== 'thread_line') return fail('the Thread-Line is not in the slot', { chip: hud().gadgetChip });
  await S.shot('tail_hold_window');
  const tPress = now();
  D.input('gadget', true);
  await S.waitSim(0.12);
  await S.shot('tail_hold_fire');
  await wait('the line caught', () => T({}).phase === 'hold', 2);
  await S.waitSim(0.5);
  await S.shot('tail_hold_first');
  // The hold, on the bot's stick. One gust is staged to come in the run, its warning at 2 s of it, so the shots have one.
  D.region('gusts', { seek: 'warning', offset: -2 });
  const shots = [
    [2.3, 'tail_hold_warn'],
    [3.9, 'tail_hold_gust'],
    [6.0, 'tail_hold_6'],
    [7.2, 'tail_hold_tetsu_run'],
    [8.6, 'tail_hold_helped'],
    [11.5, 'tail_hold_11'],
  ];
  let shotAt = 0;
  let band8 = null;
  let samples = 0;
  let maxOut = 0;
  let gustSeen = 0;
  let needleMax = 0;
  const bad = await holdRun(
    () => steerBack(),
    async () => {
      samples++;
      const t = T({});
      const sh = shots[shotAt];
      if (sh && t.held >= sh[0]) {
        shotAt++;
        await S.shot(sh[1]);
      }
      gustSeen = Math.max(gustSeen, t.gust.level);
      needleMax = Math.max(needleMax, Math.abs(t.needle - 0.5));
      if (!t.inside) maxOut++;
      if (t.held > 8.6 && band8 === null) band8 = t.band;
      return frameCheck(`hold ${t.held}`);
    },
  );
  if (bad) return fail(bad);
  const ev1 = evsSince(tPress);
  note(`held run: ${JSON.stringify(ev1)}; ${samples} samples, needle at most ${needleMax.toFixed(3)} off the middle, ${maxOut} samples out, peak gust ${gustSeen}, band after 8 s ${band8}`);
  const caught = ev1.find((e) => e.type === 'caught');
  const tetsu = ev1.find((e) => e.type === 'tetsu');
  const up = ev1.find((e) => e.type === 'shiro_pulled_up');
  if (!caught || !tetsu || !up) return fail('the held run is missing events', { ev1 });
  if (Math.abs(up.t - caught.t - 12) > 0.15) return fail(`pulled up ${(up.t - caught.t).toFixed(2)} s after the catch`);
  if (Math.abs(tetsu.t - caught.t - 8) > 0.15) return fail(`Tetsu ${(tetsu.t - caught.t).toFixed(2)} s after the catch`);
  if (Math.abs(band8 - 0.5) > 0.001) return fail(`the band after 8 s is ${band8}`);
  if (up.stamina < 0.5) return fail(`a held run ended at stamina ${up.stamina}`);
  if (gustSeen < 0.9) return fail('no gust came in the run');
  D.input('move', [0, 0]);
  await S.waitSim(0.5);
  await S.shot('tail_hold_pull_1');
  await S.waitSim(0.7);
  await S.shot('tail_hold_pull_2');
  await wait('done', () => T({}).phase === 'done', 4);
  D.input('gadget', false);
  await S.waitSim(0.3);
  await S.shot('tail_hold_done');
  const dn = T({});
  if (dn.slot || dn.camera) return fail('the slot or the camera was not handed back');
  if (D.region('cameraInfo').manual) return fail('the camera is still the hold\'s');
  if (hud().tailHold) return fail('the card outlived the hold');

  // ---- A run that leaves the band: the stick held hard over.
  G({ op: 'pose', pose: 'idle', at: SPOT.shiro, yaw: WEST, t: 0 });
  G({ op: 'thaw' });
  D.region('cameraPlace', { feet: [17.0, 0, 2.15], yaw: Math.PI / 2, pitch: 0.3 });
  await S.waitSim(0.2);
  D.region('cameraPlace', {});
  await fresh();
  const tl = now();
  T({ op: 'start' });
  await wait('the window', () => T({}).phase === 'window', 3);
  await pressGrip();
  const bad2 = await holdRun(() => D.input('move', [1, 0]), () => frameCheck('leaving'));
  if (bad2) return fail(bad2);
  D.input('move', [0, 0]);
  const ev2 = evsSince(tl);
  note(`left the band: ${JSON.stringify(ev2)}`);
  const lg = ev2.find((e) => e.type === 'let_go');
  if (!lg) return fail('no let_go', { ev2 });
  if (lg.held > 10) return fail(`let go at ${lg.held} s: a run outside lets go about 8 s in`);
  if (ev2.some((e) => e.type === 'shiro_pulled_up')) return fail('pulled up and let go in one run');
  const toast = D.events().filter((e) => e.t >= lg.t - 0.05 && e.type === 'hud:toast').map((e) => e.data.text);
  note(`toast: ${JSON.stringify(toast)}, shown ${hud().toast}`);
  if (!(toast.includes('Let go') || hud().toast === 'Let go')) return fail('no Let go toast', { toast });
  await S.waitSim(0.3);
  await S.shot('tail_hold_drop');
  await wait('he lands', () => (G({}).log || []).some((l) => l.kind === 'landed'), 2);
  await S.waitSim(0.2);
  const landed = G({}).pos;
  note(`on the frame at ${JSON.stringify(landed)}`);
  if (Math.abs(landed[1] - SPOT.frameY) > 0.02) return fail(`he landed at ${landed}`);
  await S.shot('tail_hold_on_frame');
  await wait('the restart', () => T({}).phase === 'slip', 4);
  D.input('gadget', false);
  const atStart = D.state().player.pos;
  if (Math.hypot(atStart[0] - 17, atStart[2] - 2.15) > 0.2) return fail(`Haru is at ${atStart}, not the phase start`);
  await wait('a new window', () => T({}).phase === 'window', 3);
  const r0 = T({});
  note(`restarted: ${JSON.stringify({ phase: r0.phase, stamina: r0.stamina, needle: r0.needle, letGoes: r0.letGoes })}`);
  if (r0.stamina !== 1 || r0.letGoes !== 1) return fail('the restart did not clear the run');
  // P6-031: the window's staged shot is back at once: the follow camera only returns at the end.
  if (!T({}).camera || !D.region('cameraInfo').manual) return fail('the window shot did not come back at the restart');
  await S.shot('tail_hold_restart');

  // ---- Missed windows: this one and two more replay, the fourth waits.
  const tm = now();
  const tmGusts = () => D.events().filter((e) => e.t > tm && e.type === 'gust:phase' && e.data.to === 'gust').length;
  for (let i = 1; i <= 3; i++) {
    await wait(`miss ${i}`, () => T({}).phase === 'replay', 4);
    if (i === 1) {
      await S.waitSim(0.3);
      await S.shot('tail_hold_climb_back');
    }
    await wait(`slip ${i}`, () => T({}).phase === 'slip', 3);
    if (i === 1) {
      await S.waitSim(0.25);
      await S.shot('tail_hold_slip_again');
    }
    await wait(`window ${i + 1}`, () => T({}).phase === 'window', 3);
  }
  const mi = T({});
  note(`after three misses: ${JSON.stringify({ misses: mi.misses, patient: mi.patient, left: mi.windowLeft })}; ${JSON.stringify(evsSince(tm).map((e) => e.type))}`);
  if (mi.misses !== 3 || !mi.patient || mi.windowLeft !== null) return fail('the fourth window does not wait');
  await S.waitSim(6);
  if (T({}).phase !== 'window') return fail('the patient window closed');
  // P6-059: two gusts came in these windows. Held in the shot, Haru has not moved (he used to be blown off the roof: blown_off at 43 s, on the sign frame at y -1.3).
  const stillAt = D.state().player.pos;
  note(`Haru through the windows: ${JSON.stringify(stillAt)}, gusts ${tmGusts()}, blown off ${D.events().filter((e) => e.t > tm && e.type === 'player:blown_off').length}`);
  if (Math.hypot(atStart[0] - stillAt[0], atStart[1] - stillAt[1], atStart[2] - stillAt[2]) > 0.02) return fail(`the gusts moved a held Haru from ${atStart} to ${stillAt}`);
  if (tmGusts() < 1) return fail('no gust came in the windows: Haru held still proves nothing');
  await S.shot('tail_hold_patient');
  await fresh();
  await pressGrip();
  note(`a press 6 s into the patient window fired: ${T({}).phase}`);
  T({ op: 'stop' });
  D.input('gadget', false);
  await S.waitSim(0.2);
  if (D.region('cameraInfo').manual) return fail('stop left the camera');
  return { ok: true, log, shots: true };
}

if (C.case === 'phone') {
  await fresh();
  // As it comes in the fight: the letter down and dark, so the roof has the light it will have.
  H({ op: 'fall' });
  await wait('the slide', () => G({}).act === 'slip', 6);
  T({ op: 'start' });
  await wait('the window', () => T({}).phase === 'window', 3);
  // P6-059: Haru is drawn in the window's shot and no chip stays on him (the shot's own HUD check), at any place on the roof.
  if (!hud().ratBox) return fail('Haru is not drawn in the window shot');
  await S.shot(`tail_hold_${C.name}_window`);
  await pressGrip();
  await S.waitSim(0.5);
  D.region('gusts', { seek: 'warning', offset: 0 });
  let samples = 0;
  const seq = [
    [1.5, 'first'],
    [3.0, 'gust'],
    [8.5, 'helped'],
  ];
  const W = window.innerWidth;
  const Hh = window.innerHeight;
  const bad = await holdRun(
    () => steerBack(),
    async () => {
      const t = T({});
      if (seq[0] && t.held >= seq[0][0]) await S.shot(`tail_hold_${C.name}_${seq.shift()[1]}`);
      const e = frameCheck(`hold ${t.held}`);
      if (e) return e;
      const q = subjects();
      const b = card().box;
      for (const p of q) {
        if (p.x < 0 || p.x > W || p.y < 0 || p.y > Hh) return `a subject point left the screen at ${JSON.stringify(p)}, held ${t.held}`;
        if (p.x > b[0] && p.x < b[2] && p.y > b[1] && p.y < b[3]) return `the card ${b} is on a subject ${JSON.stringify(p)}`;
      }
      samples++;
      return null;
    },
  );
  if (bad) return fail(bad);
  note(`${samples} samples, a ${W}x${Hh} screen`);
  return { ok: true, log };
}

if (C.case === 'device') {
  const keyEv = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  const mouseEv = (type, button) => document.dispatchEvent(new MouseEvent(type, { button, bubbles: true }));
  await fresh();
  // Keys, the defaults.
  T({ op: 'start' });
  await wait('the window', () => T({}).phase === 'window', 3);
  const a = card();
  note(`keyboard: ${JSON.stringify(a.glyphs)}`);
  if (a.glyphs.gadget !== 'G') return fail(`keyboard ${a.glyphs.gadget}`);
  // A rebind: gadget to J. The card redraws, the old key is dead, the new one fires, holds and lets go.
  const rb = D.ui('rebind', { action: 'gadget', source: 'key:KeyJ' });
  if (!rb.ok) return fail(`rebind refused: ${rb.reason}`);
  await S.waitSim(0.1);
  const b = card();
  note(`rebound: ${JSON.stringify(b.glyphs)} ${b.keys}`);
  if (b.glyphs.gadget !== 'J') return fail(`after the rebind the card shows ${b.glyphs.gadget}`);
  keyEv('keydown', 'KeyG');
  await S.waitSim(0.1);
  keyEv('keyup', 'KeyG');
  if (T({}).phase !== 'window') return fail('the old key fired the line');
  await S.waitSim(0.1);
  await S.shot('tail_hold_rebound_window');
  keyEv('keydown', 'KeyJ');
  await wait('the line caught', () => T({}).phase === 'hold', 2);
  await S.waitSim(0.5);
  const c = T({});
  if (!c.gripped) return fail('the rebound key does not grip');
  await S.shot('tail_hold_rebound_hold');
  keyEv('keyup', 'KeyJ');
  await S.waitSim(0.1);
  if (T({}).gripped) return fail('the rebound key did not let the grip go');
  note(`rebound key fired and held: ${JSON.stringify({ gripped: c.gripped, held: c.held, loose: T({}).held })}`);
  keyEv('keydown', 'KeyJ');
  await S.waitSim(0.1);
  // The mouse steers: look moves the needle (a rate, as a mouse's movement arrives), and no camera moves.
  calm();
  const n0 = T({}).needle;
  D.input('look', [-0.72, 0]);
  await S.waitSim(0.4);
  D.input('look', [0, 0]);
  await S.waitSim(0.05);
  const n1 = T({}).needle;
  note(`look steers the needle: ${n0} to ${n1}`);
  if (!(n1 < n0 - 0.15)) return fail(`the look did not steer: ${n0} to ${n1}`);
  // The keys steer.
  D.input('move', [1, 0]);
  await S.waitSim(0.3);
  D.input('move', [0, 0]);
  const n2 = T({}).needle;
  note(`the stick steers it: ${n1} to ${n2}`);
  if (!(n2 > n1 + 0.1)) return fail(`the stick did not steer: ${n1} to ${n2}`);
  keyEv('keyup', 'KeyJ');
  T({ op: 'stop' });
  await S.waitSim(0.1);
  D.ui('rebind', { reset: true });
  // A mouse button: gadget on mouse button 4 (forward) fires and grips.
  G({ op: 'pose', pose: 'idle', at: SPOT.shiro, yaw: WEST, t: 0 });
  G({ op: 'thaw' });
  await S.waitSim(0.1);
  T({ op: 'start' });
  await wait('the window', () => T({}).phase === 'window', 3);
  const rm = D.ui('rebind', { action: 'gadget', source: 'mouse:4' });
  if (!rm.ok) return fail(`mouse rebind refused: ${rm.reason}`);
  mouseEv('mousedown', 4);
  await wait('the line caught on the mouse', () => T({}).phase === 'hold', 2);
  await S.waitSim(0.3);
  note(`mouse button 4 fired and grips: ${T({}).gripped}`);
  if (!T({}).gripped) return fail('the mouse button does not grip');
  mouseEv('mouseup', 4);
  T({ op: 'stop' });
  await S.waitSim(0.1);
  D.ui('rebind', { reset: true });
  // Pads, the fake pad through the real device. D-pad right is gadget by default (button 15).
  const button = () => ({ pressed: false, value: 0, touched: false });
  const mk = (id) => ({ connected: true, id, index: 0, mapping: 'standard', timestamp: 1, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) });
  const real = navigator.getGamepads ? navigator.getGamepads.bind(navigator) : null;
  for (const [name, id, want] of [
    ['xbox', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox'],
    ['dualsense', 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'playstation'],
  ]) {
    const pad = mk(id);
    // `dead` is the negative control: the buttons work, the sticks read 0.
    navigator.getGamepads = () => [C.dead ? { ...pad, axes: [0, 0, 0, 0] } : pad];
    G({ op: 'pose', pose: 'idle', at: SPOT.shiro, yaw: WEST, t: 0 });
    G({ op: 'thaw' });
    T({ op: 'start' });
    await wait('the window', () => T({}).phase === 'window', 3);
    // A press of a button with nothing to do here makes the pad the device in use.
    pad.buttons[14] = { pressed: true, value: 1, touched: true };
    await S.frames(5);
    pad.buttons[14] = button();
    await S.frames(3);
    const g = card();
    note(`${name}: ${g.device} ${JSON.stringify(g.glyphs)}`);
    if (g.device !== want) return fail(`${name}: the prompt device is ${g.device}`);
    await S.shot(`tail_hold_${name}_window`);
    pad.buttons[15] = { pressed: true, value: 1, touched: true };
    await wait('the pad fires', () => T({}).phase === 'hold', 2);
    await S.waitSim(0.4);
    if (!T({}).gripped) return fail(`${name}: the pad button does not grip`);
    calm();
    const n3 = T({}).needle;
    const left = await steerFor(0.3, () => { pad.axes[0] = -1; }, () => { pad.axes[0] = 0; });
    const n4 = T({}).needle;
    note(`${name} left stick: ${n3} to ${n4}, read ${JSON.stringify([...new Set(left)])} on ${left.length} frames`);
    if (!(n4 < n3 - 0.1)) return fail(`${name}: the left stick did not steer: ${n3} to ${n4}`);
    if (left.some((v) => v !== -1)) return fail(`${name}: the left stick was lost on a frame: ${left}`);
    // The right stick steers too: gadget's D-pad right is under the left thumb.
    const right = await steerFor(0.3, () => { pad.axes[2] = 1; }, () => { pad.axes[2] = 0; });
    const n5 = T({}).needle;
    note(`${name} right stick: ${n4} to ${n5}, read ${JSON.stringify([...new Set(right)])} on ${right.length} frames`);
    if (!(n5 > n4 + 0.1)) return fail(`${name}: the right stick did not steer: ${n4} to ${n5}`);
    if (right.some((v) => v !== 1)) return fail(`${name}: the right stick was lost on a frame: ${right}`);
    await S.waitSim(0.1);
    await S.shot(`tail_hold_${name}_hold`);
    const h = card();
    note(`${name} in the hold: ${JSON.stringify(h.glyphs)}, ${h.keys}`);
    pad.buttons[15] = button();
    T({ op: 'stop' });
    await S.waitSim(0.15);
  }
  navigator.getGamepads = real ?? (() => []);
  return { ok: true, log };
}

if (C.case === 'toggle') {
  D.ui('setting', { path: 'access.lineHoldToggle', value: true });
  await fresh();
  const t0 = now();
  T({ op: 'start' });
  await wait('the window', () => T({}).phase === 'window', 3);
  // One press, let go at once: the grip stays.
  D.input('gadget', true);
  await S.waitSim(0.05);
  D.input('gadget', false);
  await wait('the line caught', () => T({}).phase === 'hold', 2);
  await S.waitSim(0.3);
  if (!T({}).gripped) return fail('the toggle did not hold the grip');
  note(`toggle: gripped with no button: ${card().keys}`);
  await S.shot('tail_hold_toggle');
  // A press eases off, a press grips.
  D.input('gadget', true);
  await S.waitSim(0.05);
  D.input('gadget', false);
  await S.waitSim(0.1);
  if (T({}).gripped) return fail('a press did not ease off');
  note(`eased off: ${card().keys}`);
  D.input('gadget', true);
  await S.waitSim(0.05);
  D.input('gadget', false);
  await S.waitSim(0.1);
  if (!T({}).gripped) return fail('a press did not grip again');
  const bad = await holdRun(() => steerBack(), null);
  if (bad) return fail(bad);
  const ev = evsSince(t0);
  note(`no button down: ${JSON.stringify(ev)}`);
  D.input('move', [0, 0]);
  if (!ev.some((e) => e.type === 'shiro_pulled_up')) return fail('the toggled run did not pull him up', { ev });
  D.ui('setting', { path: 'access.lineHoldToggle', value: false });
  T({ op: 'stop' });
  return { ok: true, log };
}
return fail(`no case ${C.case}`);
