// P7-336 (Anmol: the touch stick was too sensitive, every push and turn too fast next to the laptop): the rat's ground
// speed and turn rate for the touch stick at depths 0.2, 0.5, 0.8 and 1.0 (and a thumb past the rim), next to the
// keyboard's sneak, walk and run, printed as a table in the log. Real CDP touches and the keyboard's digital input, on move_course's open
// follow floor (anchor s_follow_right, as move_feel's turn rows). Speed: the push held forward 1.2 s of sim, the mean over
// the last 0.6 s. Turn: then the push swung 90 degrees right at
// the same depth: the body's mean yaw rate over the first 0.3 s and the time to turn 80 degrees.
// Checks: depth 0.2 and 0.5 no faster than keyboard sneak (+10%), depth 1.0 within 15% of keyboard walk, only the thumb past
// the rim near keyboard run, and no touch row turning faster than the keyboard row of its gait (+15%).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const R = (op, ...a) => window.__realInput(op, ...a);
const T = () => D.ui('state').touch;
const P = () => D.state().player;
const W = () => window.innerWidth;
const H = () => window.innerHeight;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const home = async () => {
  if (!D.respawn('s_follow_right')) throw new Error('no anchor s_follow_right');
  await S.frames(3);
  await S.waitSim(0.4);
};

/** Holds `start` (forward), then `turn` (90 degrees right); returns speed, turn rate and time to 80 degrees. */
const measure = async (label, start, turn, stop) => {
  await home();
  await start();
  await S.waitSim(0.6);
  const p0 = P().pos;
  const t0 = D.clock().t;
  await S.waitSim(0.6);
  const p1 = P().pos;
  const speed = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) / Math.max(1e-3, D.clock().t - t0);
  const sneaking = label.startsWith('keyboard sneak') || (label.startsWith('touch') && T().stick.creep === true);
  const y0 = P().yaw;
  const tt = D.clock().t;
  await turn();
  let rate = null;
  let t80 = null;
  let dy = 0;
  for (let n = 0; n < 300; n++) {
    await S.frames(1);
    const dt = D.clock().t - tt;
    dy = Math.abs(wrap(P().yaw - y0));
    if (dy >= (80 * Math.PI) / 180) {
      t80 = dt;
      rate = dy / dt;
      break;
    }
    if (dt > 4) {
      rate = dy / dt;
      break;
    }
  }
  const after = { stick: label.startsWith('touch') ? T().stick : null, mode: P().mode, pos: P().pos.map((v) => Math.round(v * 100) / 100), dy: Math.round((dy * 180) / Math.PI) };
  await stop();
  await S.waitSim(0.3);
  if (t80 === null) note(`${label}: no 80 degree turn in 4 s: ${JSON.stringify(after)}`);
  const row = { label, speed: Math.round(speed * 100) / 100, turn: rate === null ? null : Math.round(((rate * 180) / Math.PI) * 10) / 10, t80: t80 === null ? null : Math.round(t80 * 100) / 100, sneaking };
  note(`${label.padEnd(22)} speed ${row.speed.toFixed(2)} m/s  turn ${row.turn === null ? '-' : row.turn.toFixed(0)} deg/s  80 deg in ${row.t80 === null ? '-' : row.t80.toFixed(2)} s${sneaking ? '  (sneak gait)' : ''}`);
  return row;
};

/** The keyboard's digital input (W forward, then D right; C sneak, Shift run) through debug.input, the same actions the keys
 * press, swapped in one step: real key presses land a frame or more apart under load (W and D both down a while: a diagonal),
 * which made the keyboard row's turn time noisy. */
const key = (mods) => ({
  start: async () => {
    for (const m of mods) D.input(m, true);
    D.input('move', [0, 1]);
  },
  turn: async () => {
    D.input('move', [1, 0]);
  },
  stop: async () => {
    D.input('move', [0, 0]);
    for (const m of mods) D.input(m, false);
  },
});
/** The thumb at `reach` of the knob travel from where it landed (depth = (reach - 0.12) / 0.88 up to the rim). */
const touch = (reach) => {
  const o = [W() * 0.2, H() * 0.6];
  const r = () => T().stick.r || 50;
  return {
    start: async () => {
      await R('touchStart', 1, o[0], o[1]);
      await S.frames(1);
      await R('touchMove', 1, o[0], o[1] - r() * reach);
    },
    turn: async () => {
      await R('touchMove', 1, o[0] + r() * reach, o[1]);
    },
    stop: async () => {
      await R('touchEnd', 1);
    },
  };
};

try {
  await D.loadRegion('move_course', { time: 'night', weather: 'clear' });
  await S.until('Haru on the ground', () => P() && P().grounded && D.ui('state').screen === 'play', 40, { wallMs: 90000 });
  await S.waitSim(0.6);
  const rows = [];
  // Keyboard rows first (digital input), then a tap makes sure touch is the device.
  rows.push(await measure('keyboard sneak (C+W)', ...Object.values(key(['sneak']))));
  rows.push(await measure('keyboard walk (W)', ...Object.values(key([]))));
  rows.push(await measure('keyboard run (Shift+W)', ...Object.values(key(['sprint']))));
  await R('touchStart', 9, W() * 0.7, H() * 0.3);
  await S.frames(2);
  await R('touchEnd', 9);
  await S.until('the touch overlay', () => T().visible && D.ui('state').promptDevice === 'touch', 3);
  if (T().offer && T().offer.visible) {
    const no = document.querySelector('.fs-offer-no');
    if (no) {
      const b = no.getBoundingClientRect();
      await R('touchStart', 9, (b.left + b.right) / 2, (b.top + b.bottom) / 2);
      await S.frames(2);
      await R('touchEnd', 9);
    }
  }
  for (const d of [0.2, 0.5, 0.8, 1.0]) {
    const reach = 0.12 + d * 0.88;
    rows.push(await measure(`touch depth ${d.toFixed(1)}`, ...Object.values(touch(reach))));
  }
  rows.push(await measure('touch past the rim', ...Object.values(touch(1.4))));
  note(`knob travel ${T().stick.r} px`);
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  const kb = { sneak: by['keyboard sneak (C+W)'], walk: by['keyboard walk (W)'], run: by['keyboard run (Shift+W)'] };
  const problems = [];
  for (const d of ['0.2', '0.5']) if (by[`touch depth ${d}`].speed > kb.sneak.speed * 1.1) problems.push(`depth ${d} at ${by[`touch depth ${d}`].speed} m/s is faster than keyboard sneak (${kb.sneak.speed})`);
  const full = by['touch depth 1.0'];
  if (Math.abs(full.speed - kb.walk.speed) > kb.walk.speed * 0.15) problems.push(`depth 1.0 at ${full.speed} m/s is not keyboard walk (${kb.walk.speed})`);
  for (const d of ['0.2', '0.5', '0.8', '1.0']) if (by[`touch depth ${d}`].speed > kb.walk.speed * 1.15) problems.push(`depth ${d} runs (${by[`touch depth ${d}`].speed} m/s)`);
  const rim = by['touch past the rim'];
  if (Math.abs(rim.speed - kb.run.speed) > kb.run.speed * 0.2) problems.push(`past the rim at ${rim.speed} m/s is not keyboard run (${kb.run.speed})`);
  // Turns: no touch row turns faster (mean rate to 80 degrees) than the keyboard row of its gait.
  const gaitOf = (r) => (r.sneaking ? kb.sneak : r.label === 'touch past the rim' ? kb.run : kb.walk);
  for (const r of rows.filter((x) => x.label.startsWith('touch'))) {
    const k = gaitOf(r);
    if (r.turn !== null && k.turn !== null && r.turn > k.turn * 1.15 + 5) problems.push(`${r.label} turns at ${r.turn} deg/s, keyboard ${k.turn}`);
  }
  note('turn = the body mean yaw rate until it has turned 80 degrees toward a push swung 90 degrees right');
  if (problems.length) return fail(problems.join('; '));
  return { ok: true, log, rows };
} catch (e) {
  for (const id of [1, 9]) await R('touchEnd', id).catch(() => {});
  return fail(String((e && e.message) || e));
}
